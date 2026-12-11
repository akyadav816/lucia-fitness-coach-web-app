/**
 * One chat turn with Lucia. Order of operations (each step is deliberate):
 * 1. Red-flag check on the user's message. On a match: store both messages and
 *    return the fixed safety reply. The model is not called.
 * 2. Load the coach record and the last 7 days; refuse if onboarding isn't done.
 * 3. Call the model with the record as context and recent chat as history.
 * 4. Validate the proposed note/fasting changes and apply them to the stored
 *    plan, bumping the plan version so the app picks up the change.
 * 5. Store the user message and Lucia's reply.
 */
import { and, asc, desc, eq, gte } from 'drizzle-orm';

import { settings } from '../config';
import type { Db } from '../db/client';
import { chatMessages, coachRecords, dayLogs, workoutLogs, type User } from '../db/schema';
import { addDays, istStart, todayIst } from '../time';
import { applyFastingChanges } from './fasting';
import type { ChatHistory, CoachLLM, CoachTurn } from './llm';
import { buildContext, type ActivityDay, type ActivityWorkout } from './prompt';
import { RED_FLAG_MESSAGE, containsRedFlag } from './safety';

export const MAX_NOTES = 30;
export const MAX_NOTE_CHARS = 120;

export class OnboardingRequired extends Error {}

export type TurnResult = {
  reply: string;
  redFlag: boolean;
  planChanged: boolean;
  plan: Record<string, unknown> | null;
};

export async function recentActivity(
  db: Db,
  userId: string,
  today: string,
): Promise<{ workouts: ActivityWorkout[]; days: ActivityDay[] }> {
  const sinceDay = addDays(today, -6);
  const days = await db
    .select()
    .from(dayLogs)
    .where(and(eq(dayLogs.userId, userId), gte(dayLogs.day, sinceDay)))
    .orderBy(asc(dayLogs.day));
  const workouts = await db
    .select()
    .from(workoutLogs)
    .where(and(eq(workoutLogs.userId, userId), gte(workoutLogs.completedAt, istStart(sinceDay))))
    .orderBy(asc(workoutLogs.completedAt));
  return {
    workouts: workouts.map((w) => ({
      completedAt: w.completedAt.toISOString(),
      title: w.title,
      minutes: w.minutes,
      setsDone: w.setsDone,
      setsPlanned: w.setsPlanned,
      rpe: w.rpe,
    })),
    days: days.map((d) => ({ day: d.day, steps: d.steps, mealsDone: d.mealsDone, waterGlasses: d.waterGlasses })),
  };
}

async function history(db: Db, userId: string, limit: number): Promise<ChatHistory> {
  const rows = await db
    .select()
    .from(chatMessages)
    .where(eq(chatMessages.userId, userId))
    .orderBy(desc(chatMessages.createdAt))
    .limit(limit);
  const msgs: ChatHistory = rows
    .reverse()
    .map((m) => ({ role: m.role === 'user' ? ('user' as const) : ('assistant' as const), content: m.content }));
  // The API requires the conversation to start with a user message.
  while (msgs.length && msgs[0].role !== 'user') msgs.shift();
  return msgs;
}

/** Apply validated note edits in place. Returns true if anything changed. */
export function applyNoteChanges(
  plan: Record<string, unknown>,
  turn: Pick<CoachTurn, 'add_notes' | 'remove_notes'>,
): boolean {
  const before = [...((plan.notes as string[] | undefined) ?? [])];
  const remove = new Set(turn.remove_notes.map((n) => n.trim()));
  const notes = before.filter((n) => !remove.has(n.trim()));
  for (const raw of turn.add_notes) {
    const note = raw.split(/\s+/).filter(Boolean).join(' ').slice(0, MAX_NOTE_CHARS);
    if (note && !notes.some((n) => n.toLowerCase() === note.toLowerCase()) && notes.length < MAX_NOTES) {
      notes.push(note);
    }
  }
  if (JSON.stringify(notes) === JSON.stringify(before)) return false;
  plan.notes = notes;
  return true;
}

/**
 * Apply note and fasting changes to the user's stored plan and bump its version.
 * Returns the new plan, or null when nothing changed. Used by chat and calls.
 */
export async function applyPlanChanges(
  db: Db,
  userId: string,
  changes: Pick<CoachTurn, 'add_notes' | 'remove_notes' | 'set_fasting' | 'clear_fasting'>,
): Promise<Record<string, unknown> | null> {
  return db.transaction(async (tx) => {
    const [rec] = await tx.select().from(coachRecords).where(eq(coachRecords.userId, userId)).for('update');
    if (!rec?.plan) return null;
    const plan = structuredClone(rec.plan);
    const notesChanged = applyNoteChanges(plan, changes);
    const fastingChanged = applyFastingChanges(plan, changes.set_fasting, changes.clear_fasting);
    if (!notesChanged && !fastingChanged) return null;
    const version = rec.planVersion + 1;
    plan.version = version;
    await tx.update(coachRecords).set({ plan, planVersion: version }).where(eq(coachRecords.userId, userId));
    return plan;
  });
}

export async function chatTurn(db: Db, user: User, message: string, llm: CoachLLM): Promise<TurnResult> {
  const s = settings();
  const text = message.trim().slice(0, s.COACH_MAX_MESSAGE_CHARS);
  const [record] = await db.select().from(coachRecords).where(eq(coachRecords.userId, user.id)).limit(1);

  if (containsRedFlag(text)) {
    const now = Date.now();
    await db.insert(chatMessages).values([
      { userId: user.id, role: 'user', content: text, redFlag: true, createdAt: new Date(now) },
      { userId: user.id, role: 'coach', content: RED_FLAG_MESSAGE, redFlag: true, createdAt: new Date(now + 1) },
    ]);
    return { reply: RED_FLAG_MESSAGE, redFlag: true, planChanged: false, plan: record?.plan ?? null };
  }
  if (!record?.profile) throw new OnboardingRequired();

  const today = todayIst();
  const { workouts, days } = await recentActivity(db, user.id, today);
  const context = buildContext({ today, profile: record.profile, plan: record.plan, workouts, days });
  const msgs = await history(db, user.id, s.COACH_HISTORY_MESSAGES);
  msgs.push({ role: 'user', content: text });

  const turn = await llm.respond(context, msgs); // may throw CoachUnavailable

  const changed = await applyPlanChanges(db, user.id, turn);
  const now = Date.now();
  await db.insert(chatMessages).values([
    { userId: user.id, role: 'user', content: text, createdAt: new Date(now) },
    { userId: user.id, role: 'coach', content: turn.reply, createdAt: new Date(now + 1) },
  ]);
  return { reply: turn.reply, redFlag: false, planChanged: changed !== null, plan: changed ?? record.plan ?? null };
}
