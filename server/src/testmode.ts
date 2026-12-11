/**
 * Test mode: free stand-ins for every paid service, so the whole app can be
 * tried on an emulator or a test phone. Turned on with TEST_MODE=true (refused
 * in prod). See docs/testing.md.
 *
 * - Mock Lucia: canned replies that still read the coach record (name, today's
 *   workout, step goal) and still exercise the plan-change flow ("I fast on
 *   Tuesdays" sets a fasting day, "I stopped fasting" clears it).
 * - Mock weekly note and mock call analysis (summary, fasting, onboarding draft).
 * - Simulated calls: without LiveKit, a call "happens" instantly from a script
 *   and is finished through the real post-call code path.
 * - Fake billing: a subscription without Google Play. The free trial lasts
 *   minutes instead of days, so the reminder, the "charge" and cancel can all
 *   be seen in one sitting.
 *
 * Mock replies start with "🧪" so nobody mistakes them for the real coach.
 */
import { randomUUID } from 'node:crypto';

import { eq } from 'drizzle-orm';

import type { FastingSet } from './coach/fasting';
import { emptyTurn, type ChatHistory, type CoachLLM, type CoachTurn } from './coach/llm';
import { settings } from './config';
import type { Db } from './db/client';
import { callSessions, subscriptions, type CallSession, type Subscription, type TranscriptLine, type User } from './db/schema';
import type { ReportWriter } from './reports/weekly';
import { DAY_NAMES, type DayName } from './time';
import { finishCall, type CallAnalyzer, type CallOutcome } from './voice/postcall';

export const MOCK = '🧪 ';

const find = (re: RegExp, text: string, fallback = '') => re.exec(text)?.[1]?.trim() ?? fallback;

export class MockCoachLLM implements CoachLLM {
  async respond(context: string, history: ChatHistory): Promise<CoachTurn> {
    const msg = [...history].reverse().find((m) => m.role === 'user')?.content ?? '';
    const low = msg.toLowerCase();
    const words = low.split(/\s+/);
    const name = find(/- Name: ([^,]+),/, context, 'there');
    const workout = find(/- Today's workout: (.+)/, context, 'your plan');
    const steps = find(/(\d+) steps, \d+ ml water/, context, 'your step goal');
    const meal = find(/- Today's meals: ([^;\n]+)/, context);
    const day = DAY_NAMES.find((d) => low.includes(d.toLowerCase()) || words.includes(d.slice(0, 3).toLowerCase()));
    const fastDays = [...find(/- Fasting days: (.+)/, context).matchAll(/(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday): /g)].map(
      (m) => m[1] as DayName,
    );
    const aboutFasting = low.includes('fast') || low.includes('vrat');

    if (aboutFasting && ['stop', 'no longer', 'not fasting', 'band'].some((w) => low.includes(w))) {
      return {
        ...emptyTurn(`${MOCK}Done, ${name}! Your meals are back to normal on those days.`),
        clear_fasting: fastDays.filter((d) => !day || d === day),
      };
    }
    if (aboutFasting && day) {
      const until = ['until', 'till', 'before', 'no food', 'nothing', 'tak'].some((w) => low.includes(w));
      const rule: FastingSet = { day, type: until ? 'untilEvening' : 'vrat', break_at: until ? '18:00' : null };
      const what = until ? 'nothing until 6 pm, then a gentle break-fast' : 'vrat food (sabudana, kuttu, fruit)';
      return { ...emptyTurn(`${MOCK}Noted, ${name}! On ${day}s your plan now shows ${what}.`), set_fasting: [rule] };
    }
    let reply: string;
    if (['workout', 'exercise', 'kasrat', 'gym'].some((w) => low.includes(w))) {
      reply = workout.startsWith('rest day')
        ? 'Today is a rest day: an easy walk to your step goal is enough.'
        : `Today's workout: ${workout}. Start with the warm-up and go at your own pace.`;
    } else if (['eat', 'food', 'khana', 'meal', 'diet', 'breakfast', 'lunch', 'dinner'].some((w) => low.includes(w))) {
      reply = meal ? `From your plan: ${meal}.` : 'Your meals for today are on the Today tab.';
    } else if (['tired', 'thak', 'sad', 'low', 'lazy'].some((w) => low.includes(w))) {
      reply = `That's okay, ${name}. A 10-minute walk still counts. Shall we try that today?`;
    } else {
      reply = `Shabash, ${name}! Today's goal is ${steps} steps. You've got this.`;
    }
    return emptyTurn(MOCK + reply);
  }
}

export class MockReportWriter implements ReportWriter {
  async write(context: string): Promise<string> {
    const name = find(/User: ([^,]+),/, context, 'there');
    const done = find(/Workouts: (\d+ of \d+)/, context, 'some');
    const avg = find(/Steps: average (\d+)/, context, '0');
    return (
      `${MOCK}Nice work this week, ${name}! You did ${done} planned workouts and averaged ${avg} steps a day. ` +
      'Next week, try a 10-minute walk after dinner on your two lowest days.'
    );
  }
}

export const SAMPLE_DRAFT = {
  name: 'Rahul',
  age: 31,
  sex: 'male' as const,
  heightCm: 175,
  weightKg: 82,
  targetWeightKg: 75,
  goal: 'fatLoss' as const,
  activity: 'light' as const,
  diet: 'veg' as const,
  region: 'north' as const,
  equipment: 'none' as const,
  minutesPerDay: 30,
  pushUpsInOneMinute: 10,
  chestPain: false,
  dizziness: false,
  heartCondition: false,
  pregnant: null,
  recentSurgery: false,
  jointInjury: false,
  language: 'hinglish' as const,
};

export class MockCallAnalyzer implements CallAnalyzer {
  async analyze(kind: string, transcript: TranscriptLine[], _notes: string[], fasting: string[]): Promise<CallOutcome> {
    const said = transcript
      .filter((t) => t.role === 'user')
      .map((t) => t.text)
      .join(' ')
      .toLowerCase();
    const base = { add_notes: [], remove_notes: [], set_fasting: [], clear_fasting: [], profile: null };
    if (kind === 'onboarding') {
      return {
        ...base,
        summary:
          `${MOCK}Nice to meet you, Rahul! You want to lose fat at home, eat veg North Indian food and have ` +
          '30 minutes a day. Please check your details before we build your plan.',
        profile: SAMPLE_DRAFT,
      };
    }
    const fasts: FastingSet[] =
      said.includes('tuesday') && said.includes('fast') && !fasting.some((f) => f.startsWith('Tuesday'))
        ? [{ day: 'Tuesday', type: 'vrat', break_at: null }]
        : [];
    return {
      ...base,
      summary:
        `${MOCK}You walked well yesterday and plan to do today's workout in the evening.` +
        (fasts.length ? ' You now fast on Tuesdays, so your Tuesday meals are vrat food.' : ''),
      set_fasting: fasts,
    };
  }
}

export const SCRIPTS: Record<'daily' | 'onboarding', TranscriptLine[]> = {
  daily: [
    { role: 'assistant', text: 'Hi! Kal aapne kitna walk kiya?' },
    { role: 'user', text: 'Kal maine 7000 steps kiye. Aur ab se main Tuesday ko fast karunga.' },
    { role: 'assistant', text: 'Bahut badhiya! Aaj ka workout kab karoge?' },
    { role: 'user', text: 'Shaam ko karunga.' },
  ],
  onboarding: [
    { role: 'assistant', text: 'Hi, main Lucia hoon. Aapka naam kya hai?' },
    { role: 'user', text: 'Mera naam Rahul hai, 31 saal, 175 cm, 82 kilo. Mujhe 75 tak aana hai.' },
    { role: 'assistant', text: 'Khaana kaisa khaate ho, aur workout ke liye kitna time hai?' },
    { role: 'user', text: 'Veg, North Indian. Ghar pe 30 minute. Koi injury nahi.' },
  ],
};

/** Finish a call instantly from a script, through the real post-call code. */
export async function simulateCall(
  db: Db,
  call: CallSession,
  analyzer: CallAnalyzer,
  log: { error: (o: object, m: string) => void },
): Promise<CallSession> {
  const now = new Date();
  const startedAt = new Date(now.getTime() - (call.kind === 'daily' ? 5 : 15) * 60_000);
  const [active] = await db
    .update(callSessions)
    .set({ status: 'active', startedAt })
    .where(eq(callSessions.id, call.id))
    .returning();
  return finishCall(db, active, SCRIPTS[call.kind], analyzer, log, now);
}

// ----------------------------------------------------------------------------- fake billing

export const TEST_TOKEN_PREFIX = 'test-';
export const isTestToken = (token: string) => token.startsWith(TEST_TOKEN_PREFIX);

export async function startTestSubscription(db: Db, user: User, basePlanId: string, trial: boolean): Promise<Subscription> {
  const s = settings();
  const now = new Date();
  const minutes = trial ? s.TEST_TRIAL_MINUTES : s.TEST_RENEW_MINUTES;
  const [sub] = await db
    .insert(subscriptions)
    .values({
      userId: user.id,
      purchaseToken: `${TEST_TOKEN_PREFIX}${randomUUID()}`,
      productId: s.PLAY_SUBSCRIPTION_ID,
      basePlanId,
      offerId: trial ? s.PLAY_TRIAL_OFFER_IDS[0] : null,
      state: 'ACTIVE',
      inTrial: trial,
      autoRenewing: true,
      startedAt: now,
      expiresAt: new Date(now.getTime() + minutes * 60_000),
      acknowledged: true,
      testPurchase: true,
    })
    .returning();
  return sub;
}

/**
 * Play's renewal cycle, simulated: an auto-renewing test subscription past its
 * expiry "charges" and renews (a trial becomes paid); a cancelled one expires.
 * Returns the (possibly updated) row.
 */
export async function advanceTestSubscription(db: Db, sub: Subscription, now: Date = new Date()): Promise<Subscription> {
  if (!isTestToken(sub.purchaseToken) || !sub.expiresAt || sub.expiresAt > now) return sub;
  let next: Partial<Subscription> | null = null;
  if (sub.state === 'ACTIVE' && sub.autoRenewing) {
    const period = settings().TEST_RENEW_MINUTES * 60_000;
    let expires = sub.expiresAt.getTime();
    while (expires <= now.getTime()) expires += period;
    next = { expiresAt: new Date(expires), inTrial: false };
  } else if (sub.state === 'CANCELED') {
    next = { state: 'EXPIRED' };
  }
  if (!next) return sub;
  const [row] = await db.update(subscriptions).set(next).where(eq(subscriptions.id, sub.id)).returning();
  return row;
}
