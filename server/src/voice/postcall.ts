/**
 * After a call: turn the transcript into a summary, plan changes and (for
 * onboarding) a draft profile.
 *
 * One Claude call with structured output, the same pattern as chat: the model
 * only PROPOSES changes, and this module validates and applies them. The
 * transcript itself is stored only if the user consented to recording.
 */
import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { eq } from 'drizzle-orm';
import { z } from 'zod';

import { applyPlanChanges } from '../coach/brain';
import { Day, FastingSet, describeFasting, type FastingRule } from '../coach/fasting';
import { FALLBACK_BETA, anthropicClient } from '../coach/llm';
import { settings } from '../config';
import type { Db } from '../db/client';
import { callSessions, callSettings, chatMessages, coachRecords, type CallSession, type TranscriptLine } from '../db/schema';
import { Profile } from '../schemas';

const opt = <T extends z.ZodType>(t: T) => t.nullable();

/** Whatever Lucia heard on the onboarding call. Every field is optional: the
 * app shows the draft in the onboarding screens for the user to confirm. */
export const ProfileDraft = z.object({
  name: opt(z.string()),
  age: opt(z.number().int()),
  sex: opt(z.enum(['male', 'female'])),
  heightCm: opt(z.number()),
  weightKg: opt(z.number()),
  targetWeightKg: opt(z.number()),
  goal: opt(z.enum(['fatLoss', 'stamina', 'strength', 'stayFit'])),
  activity: opt(z.enum(['sedentary', 'light', 'moderate', 'active'])),
  diet: opt(z.enum(['veg', 'eggetarian', 'nonVeg', 'vegan'])),
  region: opt(z.enum(['north', 'south', 'west', 'east'])),
  equipment: opt(z.enum(['none', 'dumbbells', 'gym'])),
  minutesPerDay: opt(z.number().int()).describe('Minutes per day for workouts: 15, 30 or 45.'),
  pushUpsInOneMinute: opt(z.number().int()),
  chestPain: opt(z.boolean()),
  dizziness: opt(z.boolean()),
  heartCondition: opt(z.boolean()),
  pregnant: opt(z.boolean()),
  recentSurgery: opt(z.boolean()),
  jointInjury: opt(z.boolean()),
  language: opt(z.enum(['en', 'hi', 'hinglish'])),
});
export type ProfileDraft = z.infer<typeof ProfileDraft>;

export const CallOutcome = z.object({
  summary: z.string().describe("2-4 sentence summary of the call for the user's history."),
  add_notes: z.array(z.string()).describe('Lasting plan notes the user asked for.'),
  remove_notes: z.array(z.string()).describe('Existing plan notes that no longer apply, copied exactly.'),
  set_fasting: z.array(FastingSet).describe('Weekly fasting days the user stated.'),
  clear_fasting: z.array(Day).describe('Weekdays the user no longer fasts on.'),
  profile: ProfileDraft.nullable().describe('Onboarding calls only: what the user said about themselves.'),
});
export type CallOutcome = z.infer<typeof CallOutcome>;

export const ANALYST_PROMPT = `You review a finished voice call between Lucia (an AI health and fitness coach) and a user, and \
extract what the app must remember. Be accurate and conservative: only record what the user actually \
said; never guess. Write the summary in simple English, 2-4 sentences, addressed to the user ("You \
said..."). Plan notes are short lasting instructions (under 120 characters), e.g. "Travelling until \
Sunday: hotel food"; add them only for lasting changes the user stated, and remove existing notes only \
when the user said they no longer apply. Weekly fasting goes in \`set_fasting\` (not in notes): "vrat" when \
the user eats fasting-friendly food that day, "untilEvening" with \`break_at\` when they eat nothing until \
a time; use \`clear_fasting\` when they stopped fasting on a day. For onboarding calls, fill \`profile\` with \
the fields the user stated (convert units to cm and kg; map goal, activity, diet, region, equipment and \
language to the allowed values; safety answers true only if the user said yes, false only if they said \
no; null for anything not said). For daily calls set \`profile\` to null.`;

export class AnalysisFailed extends Error {}

export interface CallAnalyzer {
  analyze(kind: string, transcript: TranscriptLine[], planNotes: string[], fasting: string[]): Promise<CallOutcome>;
}

export class ClaudeCallAnalyzer implements CallAnalyzer {
  constructor(private readonly client: Anthropic | null = anthropicClient(120_000)) {}

  async analyze(kind: string, transcript: TranscriptLine[], planNotes: string[], fasting: string[]): Promise<CallOutcome> {
    if (!this.client) throw new AnalysisFailed('not_configured');
    const lines = transcript.map((t) => `${t.role === 'assistant' ? 'Lucia' : 'User'}: ${t.text}`).join('\n');
    const notes = planNotes.map((n) => `"${n}"`).join('; ') || 'none';
    let r;
    try {
      r = await this.client.beta.messages.parse({
        model: settings().COACH_MODEL,
        max_tokens: 8000,
        betas: [FALLBACK_BETA],
        fallbacks: 'default',
        system: ANALYST_PROMPT,
        messages: [
          {
            role: 'user',
            content:
              `Call type: ${kind}\nCurrent plan notes: ${notes}\n` +
              `Current fasting days: ${fasting.join('; ') || 'none'}\n\nTRANSCRIPT\n${lines}`,
          },
        ],
        output_config: { effort: 'medium', format: betaZodOutputFormat(CallOutcome) },
      });
    } catch (e) {
      throw new AnalysisFailed(String(e));
    }
    if (r.stop_reason === 'refusal' || !r.parsed_output) throw new AnalysisFailed(`stop_reason=${r.stop_reason}`);
    return r.parsed_output;
  }
}

const BOUNDS: Record<string, [number, number]> = {
  age: [16, 80],
  heightCm: [120, 230],
  weightKg: [30, 250],
  targetWeightKg: [30, 250],
  pushUpsInOneMinute: [0, 150],
};

/** Keep only plausible values; the app re-validates before saving. */
export function cleanDraft(draft: ProfileDraft | null): Record<string, unknown> | null {
  if (!draft) return null;
  const d: Record<string, unknown> = Object.fromEntries(Object.entries(draft).filter(([, v]) => v !== null && v !== undefined));
  for (const [k, [lo, hi]] of Object.entries(BOUNDS)) {
    if (k in d && !(typeof d[k] === 'number' && (d[k] as number) >= lo && (d[k] as number) <= hi)) delete d[k];
  }
  if (typeof d.minutesPerDay === 'number') {
    const m = d.minutesPerDay;
    d.minutesPerDay = [15, 30, 45].reduce((best, x) => (Math.abs(x - m) < Math.abs(best - m) ? x : best), 15);
  }
  if (d.sex === 'male') delete d.pregnant;
  return Object.keys(d).length ? d : null;
}

const SAFETY_KEYS = ['chestPain', 'dizziness', 'heartCondition', 'pregnant', 'recentSurgery', 'jointInjury'];

/** A complete draft becomes a valid Profile (tests and future auto-onboarding). */
export function draftToProfile(draft: Record<string, unknown>): Profile | null {
  const body: Record<string, unknown> = {};
  const safety: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(draft)) (SAFETY_KEYS.includes(k) ? safety : body)[k] = v;
  const r = Profile.safeParse({ ...body, safety });
  return r.success ? r.data : null;
}

type Log = { error: (o: object, m: string) => void };

/** Close the call: duration, summary, plan changes, draft and transcript (with consent). */
export async function finishCall(
  db: Db,
  call: CallSession,
  transcript: TranscriptLine[],
  analyzer: CallAnalyzer,
  log: Log,
  endedAt: Date = new Date(),
): Promise<CallSession> {
  const update: Partial<CallSession> = { endedAt, status: 'ended' };
  if (call.startedAt) update.durationSeconds = Math.max(0, Math.floor((endedAt.getTime() - call.startedAt.getTime()) / 1000));
  const [cs] = await db.select().from(callSettings).where(eq(callSettings.userId, call.userId)).limit(1);
  if (cs?.recordConsent) update.transcript = transcript;

  const save = async () => {
    const [row] = await db.update(callSessions).set(update).where(eq(callSessions.id, call.id)).returning();
    return row;
  };

  const spoken = transcript.filter((t) => t.text?.trim());
  if (!spoken.some((t) => t.role === 'user')) {
    update.summary = 'The call ended before you said anything.';
    return save();
  }

  const [record] = await db.select().from(coachRecords).where(eq(coachRecords.userId, call.userId)).limit(1);
  const plan = record?.plan as { notes?: string[]; fasting?: FastingRule[] } | null | undefined;
  let outcome: CallOutcome;
  try {
    outcome = await analyzer.analyze(call.kind, spoken, plan?.notes ?? [], (plan?.fasting ?? []).map(describeFasting));
  } catch (e) {
    log.error({ callId: call.id, err: String(e) }, 'post-call analysis failed');
    update.summary = "Thanks for the call! The summary couldn't be created this time.";
    return save();
  }

  update.summary = outcome.summary.trim().slice(0, 1000);
  if (call.kind === 'onboarding') {
    update.profileDraft = cleanDraft(outcome.profile);
  } else if (await applyPlanChanges(db, call.userId, outcome)) {
    update.planChanged = true;
  }
  // Put the summary in the chat thread so Lucia's text chat remembers the call.
  await db
    .insert(chatMessages)
    .values({ userId: call.userId, role: 'coach', content: `Call summary: ${update.summary}`, createdAt: endedAt });
  return save();
}
