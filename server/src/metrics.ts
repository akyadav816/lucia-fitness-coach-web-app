/**
 * Closed-test metrics, computed from the database: sign-up funnel, the
 * onboarding-call gate, retention, weekly engagement, trial conversion and
 * app errors. Run from the terminal with `npm run metrics [-- --days 7]`, or
 * GET /admin/metrics with the X-Admin-Token header.
 *
 * The gate numbers come from the real records (users, calls, workouts,
 * subscriptions), not from app events, so they are right even if a phone never
 * sends events. App events add the pre-sign-in funnel and crashes.
 */
import { and, eq, gte } from 'drizzle-orm';

import { settings } from './config';
import type { Db } from './db/client';
import { callSessions, chatMessages, coachRecords, events, subscriptions, users, workoutLogs } from './db/schema';

export const ONBOARDING_CALL_DONE_SECONDS = 180; // a call this long that ended normally counts as "finished"
export const GATE_ONBOARDING_CALL = 0.6; // gate: 60% of consented users finish the onboarding call

const DAY = 86_400_000;
const pct = (part: number, whole: number) => (whole ? Math.round((1000 * part) / whole) / 10 : null);

export async function computeMetrics(db: Db, days = 30, now: Date = new Date()) {
  const since = new Date(now.getTime() - days * DAY);
  const weekAgo = new Date(now.getTime() - 7 * DAY);

  const newUsers = await db.select().from(users).where(gte(users.createdAt, since));
  const ids = new Set(newUsers.map((u) => u.id));
  const created = new Map(newUsers.map((u) => [u.id, u.createdAt.getTime()]));

  // Activity by user, for retention and "active this week".
  const activity = new Map<string, number[]>();
  const mark = (uid: string | null, at: Date) => {
    if (!uid) return;
    if (!activity.has(uid)) activity.set(uid, []);
    activity.get(uid)!.push(at.getTime());
  };
  for (const m of await db
    .select({ u: chatMessages.userId, at: chatMessages.createdAt })
    .from(chatMessages)
    .where(and(eq(chatMessages.role, 'user'), gte(chatMessages.createdAt, since))))
    mark(m.u, m.at);
  const calls = await db.select().from(callSessions).where(gte(callSessions.createdAt, since));
  for (const c of calls) mark(c.userId, c.createdAt);
  for (const w of await db.select().from(workoutLogs).where(gte(workoutLogs.completedAt, since))) mark(w.userId, w.completedAt);
  const evs = await db.select().from(events).where(gte(events.occurredAt, since));
  for (const e of evs) if (e.name === 'app_open') mark(e.userId, e.occurredAt);

  const activeBetween = (uid: string, from: number, to: number) => {
    const base = created.get(uid)!;
    return (activity.get(uid) ?? []).some((t) => t >= base + from * DAY && t < base + (to + 1) * DAY);
  };
  const retention = (day: number, span: number) => {
    const eligible = [...ids].filter((u) => created.get(u)! + (day + span) * DAY <= now.getTime());
    const kept = eligible.filter((u) => activeBetween(u, day, day + span - 1));
    return { eligible: eligible.length, retained: kept.length, pct: pct(kept.length, eligible.length) };
  };

  // Onboarding call: the closed-test gate.
  const onb = calls.filter((c) => c.kind === 'onboarding' && ids.has(c.userId));
  const startedUsers = new Set(onb.map((c) => c.userId));
  const finishedUsers = new Set(
    onb.filter((c) => c.status === 'ended' && (c.durationSeconds ?? 0) >= ONBOARDING_CALL_DONE_SECONDS).map((c) => c.userId),
  );
  const consented = newUsers.filter((u) => u.consentAt);
  const records = await db.select({ u: coachRecords.userId, p: coachRecords.profile }).from(coachRecords);
  const onboarded = records.filter((r) => ids.has(r.u) && r.p).length;
  const finishRate = pct(finishedUsers.size, consented.length);

  // Weekly engagement.
  const activeWeek = [...activity.entries()].filter(([, ts]) => ts.some((t) => t >= weekAgo.getTime())).length;
  const dailyCallsWeek = calls.filter(
    (c) => c.kind === 'daily' && c.status === 'ended' && (c.durationSeconds ?? 0) >= 30 && c.createdAt >= weekAgo,
  ).length;
  const workoutsWeek = (await db.select({ id: workoutLogs.id }).from(workoutLogs).where(gte(workoutLogs.completedAt, weekAgo)))
    .length;

  // Subscription: trial -> paid, cancellations.
  const trialDays = settings().TRIAL_DAYS;
  const subs = await db.select().from(subscriptions).where(gte(subscriptions.createdAt, since));
  const trials = subs.filter((s) => s.offerId);
  const converted = trials.filter(
    (s) => s.startedAt && s.expiresAt && s.expiresAt.getTime() - s.startedAt.getTime() > (trialDays + 1) * DAY,
  );
  const ended = trials.filter((s) => (s.expiresAt && s.expiresAt <= now) || converted.includes(s));
  const cancelled = subs.filter((s) => ['CANCELED', 'EXPIRED'].includes(s.state) && !s.autoRenewing);

  // Safety and quality.
  const redFlags = (
    await db
      .select({ id: chatMessages.id })
      .from(chatMessages)
      .where(and(eq(chatMessages.role, 'user'), eq(chatMessages.redFlag, true), gte(chatMessages.createdAt, since)))
  ).length;
  const counts = new Map<string, number>();
  for (const e of evs) counts.set(e.name, (counts.get(e.name) ?? 0) + 1);
  const errors = new Map<string, number>();
  for (const e of evs.filter((x) => x.name === 'app_error')) {
    const m = String(e.props.message ?? '?').slice(0, 100);
    errors.set(m, (errors.get(m) ?? 0) + 1);
  }
  const installsOf = (name: string) => new Set(evs.filter((e) => e.name === name).map((e) => e.installId)).size;
  const sortDesc = (m: Map<string, number>) => [...m.entries()].sort((a, b) => b[1] - a[1]);

  return {
    window: { days, from: since.toISOString(), to: now.toISOString() },
    gate: {
      onboardingCallFinishRatePct: finishRate,
      target: GATE_ONBOARDING_CALL * 100,
      passing: finishRate !== null && finishRate >= GATE_ONBOARDING_CALL * 100,
      safetyRedFlags: redFlags,
    },
    funnel: {
      installs: installsOf('app_open'),
      otpRequested: installsOf('otp_requested'),
      signups: newUsers.length,
      consented: consented.length,
      onboardingCallStarted: startedUsers.size,
      onboardingCallFinished: finishedUsers.size,
      onboarded,
    },
    retention: { day1: retention(1, 1), day7: retention(7, 7), day30: retention(30, 7) },
    lastWeek: {
      activeUsers: activeWeek,
      dailyCallsAnswered: dailyCallsWeek,
      callsPerActiveUser: activeWeek ? Math.round((100 * dailyCallsWeek) / activeWeek) / 100 : null,
      workoutsCompleted: workoutsWeek,
      workoutsPerActiveUser: activeWeek ? Math.round((100 * workoutsWeek) / activeWeek) / 100 : null,
    },
    subscription: {
      trialsStarted: trials.length,
      trialsEnded: ended.length,
      convertedToPaid: converted.length,
      trialToPaidPct: pct(converted.length, ended.length),
      cancelled: cancelled.length,
    },
    quality: { appErrors: counts.get('app_error') ?? 0, topErrors: sortDesc(errors).slice(0, 5) },
    events: Object.fromEntries(sortDesc(counts)),
  };
}
