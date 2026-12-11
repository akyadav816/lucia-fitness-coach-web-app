/**
 * Weekly progress report: the week's numbers plus a short note from Lucia.
 *
 * The numbers are computed from the logs on every request (so late-synced steps
 * still count). Lucia's note is written once per finished week with one small
 * Claude call and stored; if Claude is unavailable a plain rule-based note is
 * shown instead and generation is retried on the next request. Partial weeks,
 * empty weeks and weeks before sign-up never call the model.
 *
 * Weeks run Monday to Sunday in India time, like the plan.
 */
import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { and, eq, gte, lt } from 'drizzle-orm';
import { z } from 'zod';

import { FALLBACK_BETA, anthropicClient } from '../coach/llm';
import { PERSONA } from '../coach/prompt';
import { settings } from '../config';
import type { Db } from '../db/client';
import { callSessions, coachRecords, dayLogs, weeklyReports, workoutLogs, type User } from '../db/schema';
import { addDays, daysBetween, istDay, istStart, todayIst } from '../time';

export type DayStat = { day: string; steps: number; workout: boolean };

export type WeekStats = {
  weekStart: string;
  weekEnd: string;
  partial: boolean;
  daysCounted: number;
  planLevel: string | null;
  planWeek: number | null;
  stepTarget: number;
  workoutsDone: number;
  workoutsPlanned: number;
  activeMinutes: number;
  avgEffort: number | null;
  setsCompletionPct: number | null;
  stepsTotal: number;
  stepsAvg: number;
  daysStepGoalMet: number;
  bestDay: DayStat | null;
  mealsTickedPct: number | null;
  waterAvgGlasses: number;
  callsCompleted: number;
  callMinutes: number;
  prevStepsAvg: number | null;
  prevWorkoutsDone: number | null;
  days: DayStat[];
  /** The whole week ended before the account existed (new users looking back). */
  beforeSignup: boolean;
};

const round1 = (n: number) => Math.round(n * 10) / 10;

async function weekCore(db: Db, userId: string, start: string, daysCounted: number) {
  const end = addDays(start, 7);
  const workouts = await db
    .select()
    .from(workoutLogs)
    .where(
      and(eq(workoutLogs.userId, userId), gte(workoutLogs.completedAt, istStart(start)), lt(workoutLogs.completedAt, istStart(end))),
    );
  const rows = await db
    .select()
    .from(dayLogs)
    .where(and(eq(dayLogs.userId, userId), gte(dayLogs.day, start), lt(dayLogs.day, end)));
  const dayRows = new Map(rows.map((d) => [d.day, d]));
  const stepsTotal = rows.reduce((a, d) => a + d.steps, 0);
  return { workouts, dayRows, stepsTotal, stepsAvg: Math.floor(stepsTotal / Math.max(daysCounted, 1)) };
}

/* eslint-disable @typescript-eslint/no-explicit-any */
export async function computeWeek(db: Db, user: User, start: string, today: string): Promise<WeekStats> {
  const [rec] = await db.select().from(coachRecords).where(eq(coachRecords.userId, user.id)).limit(1);
  const plan = rec?.plan as Record<string, any> | null | undefined;
  const end = addDays(start, 7);
  const partial = today < end;
  const daysCounted = partial ? Math.max(0, Math.min(7, daysBetween(start, today) + 1)) : 7;

  const { workouts, dayRows, stepsTotal, stepsAvg } = await weekCore(db, user.id, start, daysCounted);
  const stepTarget: number = plan?.stepTarget ?? 0;
  const mealsPerDay: number = plan?.weekMeals?.[0]?.length ?? 0;
  const workoutDays = new Set(workouts.map((w) => istDay(w.completedAt)));

  const days: DayStat[] = Array.from({ length: daysCounted }, (_, i) => {
    const k = addDays(start, i);
    return { day: k, steps: dayRows.get(k)?.steps ?? 0, workout: workoutDays.has(k) };
  });
  const best = days.reduce<DayStat | null>((b, d) => (!b || d.steps > b.steps ? d : b), null);
  const setsPlanned = workouts.reduce((a, w) => a + w.setsPlanned, 0);

  const calls = await db
    .select()
    .from(callSessions)
    .where(
      and(
        eq(callSessions.userId, user.id),
        eq(callSessions.status, 'ended'),
        eq(callSessions.kind, 'daily'), // check-in calls; the onboarding call isn't one
        gte(callSessions.createdAt, istStart(start)),
        lt(callSessions.createdAt, istStart(end)),
      ),
    );

  const prev = await weekCore(db, user.id, addDays(start, -7), 7);
  const hasPrev = prev.workouts.length > 0 || prev.dayRows.size > 0;
  const rows = [...dayRows.values()];

  return {
    weekStart: start,
    weekEnd: addDays(end, -1),
    partial,
    daysCounted,
    planLevel: plan?.level ?? null,
    planWeek: plan?.week ?? null,
    stepTarget,
    workoutsDone: workouts.length,
    workoutsPlanned: plan ? plan.weekWorkouts.filter((d: any) => !d.isRest).length : 0,
    activeMinutes: workouts.reduce((a, w) => a + w.minutes, 0),
    avgEffort: workouts.length ? round1(workouts.reduce((a, w) => a + w.rpe, 0) / workouts.length) : null,
    setsCompletionPct: setsPlanned ? Math.round((100 * workouts.reduce((a, w) => a + w.setsDone, 0)) / setsPlanned) : null,
    stepsTotal,
    stepsAvg,
    daysStepGoalMet: days.filter((d) => stepTarget && d.steps >= stepTarget).length,
    bestDay: best && best.steps > 0 ? best : null,
    mealsTickedPct:
      mealsPerDay && daysCounted
        ? Math.round((100 * rows.reduce((a, d) => a + d.mealsDone.length, 0)) / (mealsPerDay * daysCounted))
        : null,
    waterAvgGlasses: round1(rows.reduce((a, d) => a + d.waterGlasses, 0) / Math.max(daysCounted, 1)),
    callsCompleted: calls.length,
    callMinutes: Math.round(calls.reduce((a, c) => a + (c.durationSeconds ?? 0), 0) / 60),
    prevStepsAvg: hasPrev ? prev.stepsAvg : null,
    prevWorkoutsDone: hasPrev ? prev.workouts.length : null,
    days,
    beforeSignup: istDay(user.createdAt) > addDays(end, -1),
  };
}

export const isEmptyWeek = (s: WeekStats) =>
  s.workoutsDone === 0 && s.stepsTotal === 0 && !s.mealsTickedPct && s.callsCompleted === 0;

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const inr = (n: number) => n.toLocaleString('en-IN');

/** Plain note used when Lucia's note can't (or needn't) be generated. */
export function fallbackNote(s: WeekStats, name: string, today: string = todayIst()): string {
  if (s.beforeSignup) {
    let first = addDays(s.weekEnd, 1);
    while (first <= today) first = addDays(first, 7);
    const [, m, d] = first.split('-').map(Number);
    return `You joined after this week, ${name}. Your first weekly report arrives on Monday ${d} ${MONTHS[m - 1]}.`;
  }
  if (isEmptyWeek(s)) {
    return (
      `Nothing was tracked this week, ${name}, and that's okay. Start small: a 10-minute walk today ` +
      'and tick your meals as you eat them.'
    );
  }
  const parts = [`${name}, you did ${s.workoutsDone} of ${s.workoutsPlanned} workouts and averaged ${inr(s.stepsAvg)} steps a day.`];
  if (s.prevStepsAvg !== null && s.stepsAvg > s.prevStepsAvg) parts.push(`That's up from ${inr(s.prevStepsAvg)} last week. Great progress!`);
  else if (s.workoutsPlanned && s.workoutsDone >= s.workoutsPlanned) parts.push('Every planned workout done. Excellent consistency!');
  else parts.push('Pick one small thing to improve this week, like a 10-minute walk after dinner.');
  return parts.join(' ');
}

// ----------------------------------------------------------------------------- Lucia's note

export const NOTE_TASK =
  "Write the user's weekly report note. 3 to 5 short sentences, plain text, in the user's language setting. " +
  'Start with one specific win from the numbers (be honest; if the week was weak, praise showing up). Then ' +
  'one pattern you notice (for example weekends dip, effort felt high, water was low). End with one small, ' +
  'concrete goal for next week that fits their plan. Use only numbers from the WEEK REPORT; never invent ' +
  'data, and never mention weight unless it is in the record. No medical advice.';

const ReportNote = z.object({ note: z.string().describe("Lucia's weekly note to the user.") });

export class NoteUnavailable extends Error {}

export interface ReportWriter {
  write(context: string): Promise<string>;
}

export class ClaudeReportWriter implements ReportWriter {
  constructor(private readonly client: Anthropic | null = anthropicClient()) {}

  async write(context: string): Promise<string> {
    if (!this.client) throw new NoteUnavailable('not_configured');
    const s = settings();
    let r;
    try {
      r = await this.client.beta.messages.parse({
        model: s.COACH_MODEL,
        max_tokens: 4000,
        betas: [FALLBACK_BETA],
        fallbacks: 'default',
        system: [
          { type: 'text', text: PERSONA, cache_control: { type: 'ephemeral' } },
          { type: 'text', text: context },
        ],
        messages: [{ role: 'user', content: NOTE_TASK }],
        output_config: { effort: s.REPORT_NOTE_EFFORT, format: betaZodOutputFormat(ReportNote) },
      });
    } catch (e) {
      throw new NoteUnavailable(String(e));
    }
    if (r.stop_reason === 'refusal' || r.stop_reason === 'max_tokens' || !r.parsed_output) {
      throw new NoteUnavailable(`stop_reason=${r.stop_reason}`);
    }
    return r.parsed_output.note.trim().slice(0, 1200);
  }
}

export function noteContext(stats: WeekStats, profile: Record<string, any>, planNotes: string[]): string {
  const days = stats.days.map((d) => `${d.day.slice(5)}: ${d.steps} steps${d.workout ? ' + workout' : ''}`).join(', ');
  const na = (v: unknown) => (v === null || v === undefined ? 'n/a' : String(v));
  return [
    'WEEK REPORT',
    `User: ${profile.name}, goal ${profile.goal}, language ${profile.language}`,
    `Week ${stats.weekStart} to ${stats.weekEnd}; plan level ${stats.planLevel}, plan week ${stats.planWeek}`,
    `Workouts: ${stats.workoutsDone} of ${stats.workoutsPlanned} planned, ${stats.activeMinutes} min, ` +
      `average effort ${na(stats.avgEffort)}/10, sets completed ${na(stats.setsCompletionPct)}%`,
    `Steps: average ${stats.stepsAvg}/day (goal ${stats.stepTarget}), goal met on ${stats.daysStepGoalMet} days` +
      (stats.prevStepsAvg !== null ? `; last week average ${stats.prevStepsAvg}` : ''),
    `Daily: ${days}`,
    `Meals ticked: ${na(stats.mealsTickedPct)}%; water ${stats.waterAvgGlasses} glasses/day; check-in calls ${stats.callsCompleted}`,
    'Plan notes: ' + (planNotes.length ? planNotes.join('; ') : 'none'),
  ].join('\n');
}

/** Returns [note, source] where source is "lucia" or "auto". */
export async function luciaNote(db: Db, user: User, stats: WeekStats, writer: ReportWriter): Promise<[string, 'lucia' | 'auto']> {
  const [rec] = await db.select().from(coachRecords).where(eq(coachRecords.userId, user.id)).limit(1);
  const profile = rec?.profile as Record<string, any> | null | undefined;
  if (!profile) return ['Finish onboarding to get your weekly report from Lucia.', 'auto'];
  if (stats.partial || stats.beforeSignup || isEmptyWeek(stats)) return [fallbackNote(stats, profile.name), 'auto'];

  const key = and(eq(weeklyReports.userId, user.id), eq(weeklyReports.weekStart, stats.weekStart));
  const [saved] = await db.select().from(weeklyReports).where(key).limit(1);
  if (saved) return [saved.note, 'lucia'];
  let note: string;
  try {
    note = await writer.write(noteContext(stats, profile, ((rec?.plan as any)?.notes as string[]) ?? []));
  } catch {
    return [fallbackNote(stats, profile.name), 'auto'];
  }
  // A parallel request may have saved one first; keep that one.
  await db.insert(weeklyReports).values({ userId: user.id, weekStart: stats.weekStart, note }).onConflictDoNothing();
  const [stored] = await db.select().from(weeklyReports).where(key).limit(1);
  return [stored?.note ?? note, 'lucia'];
}
