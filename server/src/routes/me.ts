/**
 * The signed-in user's coach record, logs, export and deletion.
 *
 * Plan versioning (optimistic concurrency):
 * - The server owns `planVersion`. Every accepted plan write (from the app) or
 *   plan change by Lucia (chat or call) increments it.
 * - PUT /me/plan must send `If-Match: <version the client built on>` (0 when
 *   there is no plan yet). If the server has moved on (e.g. Lucia set "fasting
 *   on Tuesdays" while the phone was offline) the write is rejected with 409
 *   and the current plan, so the app adopts it instead of silently
 *   overwriting the coach's change.
 */
import { and, asc, eq, gte, inArray, or } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';

import { currentUser } from '../auth/security';
import { PlayError, PlayNotConfigured } from '../billing/play';
import type { AppContext } from '../context';
import {
  callSessions,
  callSettings,
  chatMessages,
  coachRecords,
  dayLogs,
  events,
  otpChallenges,
  refreshTokens,
  subscriptions,
  users,
  weeklyReports,
  workoutLogs,
} from '../db/schema';
import { HttpError, parse } from '../http/errors';
import { isTestToken } from '../testmode';
import { ConsentIn, CurrentPlan, DayLogIn, Profile, WorkoutLogIn } from '../schemas';
import { addDays, isValidDay, todayIst } from '../time';

type WorkoutRow = typeof workoutLogs.$inferSelect;
type DayRow = typeof dayLogs.$inferSelect;

const workoutOut = (w: WorkoutRow) => ({
  completedAt: w.completedAt.toISOString(),
  title: w.title,
  minutes: w.minutes,
  setsDone: w.setsDone,
  setsPlanned: w.setsPlanned,
  rpe: w.rpe,
});
const dayOut = (d: DayRow) => ({ day: d.day, steps: d.steps, mealsDone: d.mealsDone, waterGlasses: d.waterGlasses });

export function meRoutes(app: FastifyInstance, { db, services }: AppContext): void {
  const ensureRecord = async (userId: string) => {
    await db.insert(coachRecords).values({ userId, planVersion: 0 }).onConflictDoNothing();
    const [rec] = await db.select().from(coachRecords).where(eq(coachRecords.userId, userId)).limit(1);
    return rec;
  };

  app.get('/me/record', async (req) => {
    const user = await currentUser(db, req);
    const [rec] = await db.select().from(coachRecords).where(eq(coachRecords.userId, user.id)).limit(1);
    const since = new Date(Date.now() - 90 * 86_400_000);
    const workouts = await db
      .select()
      .from(workoutLogs)
      .where(and(eq(workoutLogs.userId, user.id), gte(workoutLogs.completedAt, since)))
      .orderBy(asc(workoutLogs.completedAt));
    const days = await db
      .select()
      .from(dayLogs)
      .where(and(eq(dayLogs.userId, user.id), gte(dayLogs.day, addDays(todayIst(), -90))))
      .orderBy(asc(dayLogs.day));
    return {
      userId: user.id,
      phone: user.phone,
      consentAt: user.consentAt?.toISOString() ?? null,
      profile: rec?.profile ?? null,
      plan: rec?.plan ?? null,
      planVersion: rec?.planVersion ?? 0,
      workouts: workouts.map(workoutOut),
      days: days.map(dayOut),
    };
  });

  app.put('/me/consent', async (req, reply) => {
    const user = await currentUser(db, req);
    const body = parse(ConsentIn, req.body);
    await db.update(users).set({ consentAt: new Date(), consentVersion: body.version }).where(eq(users.id, user.id));
    return reply.status(204).send();
  });

  app.put('/me/profile', async (req) => {
    const user = await currentUser(db, req);
    const profile = parse(Profile, req.body);
    if (!user.consentAt) throw new HttpError(403, 'Consent required before storing health data');
    await ensureRecord(user.id);
    await db.update(coachRecords).set({ profile }).where(eq(coachRecords.userId, user.id));
    return profile;
  });

  app.put('/me/plan', async (req, reply) => {
    const user = await currentUser(db, req);
    const plan = parse(CurrentPlan, req.body);
    const ifMatch = Number(req.headers['if-match']);
    if (!Number.isInteger(ifMatch) || ifMatch < 0) throw new HttpError(428, 'If-Match header with the plan version is required');
    const rec = await ensureRecord(user.id);
    if (!rec.profile) throw new HttpError(409, 'Save the profile before the plan');
    const version = ifMatch + 1;
    const stored = { ...plan, version };
    // Atomic compare-and-set: only succeeds if nobody changed the plan meanwhile.
    const updated = await db
      .update(coachRecords)
      .set({ plan: stored, planVersion: version })
      .where(and(eq(coachRecords.userId, user.id), eq(coachRecords.planVersion, ifMatch)))
      .returning({ v: coachRecords.planVersion });
    if (updated.length === 0) {
      const [cur] = await db.select().from(coachRecords).where(eq(coachRecords.userId, user.id)).limit(1);
      throw new HttpError(409, { message: 'Plan changed on the server', plan: cur.plan, planVersion: cur.planVersion });
    }
    reply.header('ETag', String(version));
    return stored;
  });

  app.post('/me/workouts', async (req, reply) => {
    const user = await currentUser(db, req);
    const body = parse(WorkoutLogIn, req.body);
    const completedAt = new Date(body.completedAt);
    if (completedAt.getTime() > Date.now() + 5 * 60_000) throw new HttpError(422, 'completedAt is in the future');
    const inserted = await db
      .insert(workoutLogs)
      .values({ userId: user.id, ...body, completedAt })
      .onConflictDoNothing() // the same workout sent twice (app retry) is fine
      .returning({ id: workoutLogs.id });
    return reply.status(inserted.length ? 201 : 200).send(body);
  });

  app.put<{ Params: { day: string } }>('/me/days/:day', async (req) => {
    const user = await currentUser(db, req);
    const { day } = req.params;
    const body = parse(DayLogIn, req.body);
    const today = todayIst();
    if (!isValidDay(day) || day > addDays(today, 1) || day < addDays(today, -365)) {
      throw new HttpError(422, 'day out of range');
    }
    const values = {
      steps: body.steps,
      mealsDone: [...new Set(body.mealsDone)].sort((a, b) => a - b),
      waterGlasses: body.waterGlasses,
    };
    const [row] = await db
      .insert(dayLogs)
      .values({ userId: user.id, day, ...values })
      .onConflictDoUpdate({ target: [dayLogs.userId, dayLogs.day], set: values })
      .returning();
    return dayOut(row);
  });

  /** DPDP right to access: everything we hold about the user, as JSON. */
  app.get('/me/export', async (req) => {
    const user = await currentUser(db, req);
    const mine = <T extends { userId: unknown }>(t: T) => eq(t.userId as never, user.id);
    const [rec] = await db.select().from(coachRecords).where(mine(coachRecords)).limit(1);
    const [cs] = await db.select().from(callSettings).where(mine(callSettings)).limit(1);
    return {
      exportedAt: new Date().toISOString(),
      account: {
        userId: user.id,
        phone: user.phone,
        createdAt: user.createdAt.toISOString(),
        consentAt: user.consentAt?.toISOString() ?? null,
        consentVersion: user.consentVersion,
      },
      profile: rec?.profile ?? null,
      plan: rec?.plan ?? null,
      workouts: (await db.select().from(workoutLogs).where(mine(workoutLogs)).orderBy(asc(workoutLogs.completedAt))).map(workoutOut),
      days: (await db.select().from(dayLogs).where(mine(dayLogs)).orderBy(asc(dayLogs.day))).map(dayOut),
      chat: (await db.select().from(chatMessages).where(mine(chatMessages)).orderBy(asc(chatMessages.createdAt))).map((c) => ({
        role: c.role,
        content: c.content,
        redFlag: c.redFlag,
        createdAt: c.createdAt.toISOString(),
      })),
      callSettings: cs ? { enabled: cs.enabled, dailyTime: cs.dailyTime, recordConsent: cs.recordConsent } : null,
      calls: (await db.select().from(callSessions).where(mine(callSessions)).orderBy(asc(callSessions.createdAt))).map((c) => ({
        kind: c.kind,
        status: c.status,
        createdAt: c.createdAt.toISOString(),
        durationSeconds: c.durationSeconds,
        summary: c.summary,
        transcript: c.transcript,
        profileDraft: c.profileDraft,
      })),
      subscriptions: (await db.select().from(subscriptions).where(mine(subscriptions)).orderBy(asc(subscriptions.createdAt))).map(
        (s) => ({
          product: s.productId,
          plan: s.basePlanId,
          state: s.state,
          inTrial: s.inTrial,
          autoRenewing: s.autoRenewing,
          startedAt: s.startedAt?.toISOString() ?? null,
          expiresAt: s.expiresAt?.toISOString() ?? null,
        }),
      ),
      weeklyReports: (await db.select().from(weeklyReports).where(mine(weeklyReports)).orderBy(asc(weeklyReports.weekStart))).map(
        (r) => ({ weekStart: r.weekStart, note: r.note }),
      ),
      usageEvents: (await db.select().from(events).where(eq(events.userId, user.id)).orderBy(asc(events.occurredAt))).map((e) => ({
        name: e.name,
        at: e.occurredAt.toISOString(),
        props: e.props,
      })),
    };
  });

  /**
   * DPDP right to erasure: permanently delete the account and all its data,
   * including OTP records for the phone number and anonymous usage events
   * from the same installs (before sign-in).
   *
   * An auto-renewing Play subscription is cancelled first, so a deleted
   * account is never charged again. If Play can't be reached, nothing is
   * deleted and the app asks the user to retry.
   */
  app.delete('/me', async (req, reply) => {
    const user = await currentUser(db, req);
    const renewing = await db
      .select()
      .from(subscriptions)
      .where(and(eq(subscriptions.userId, user.id), eq(subscriptions.autoRenewing, true)));
    for (const sub of renewing) {
      if (isTestToken(sub.purchaseToken)) continue; // fake billing: nothing on Google Play
      try {
        await services.play().cancel(sub.productId, sub.purchaseToken);
      } catch (e) {
        if (e instanceof PlayError || e instanceof PlayNotConfigured) {
          throw new HttpError(503, "Couldn't cancel your subscription on Google Play, so nothing was deleted. Please try again.");
        }
        throw e;
      }
    }
    await db.transaction(async (tx) => {
      const installs = (
        await tx.selectDistinct({ id: events.installId }).from(events).where(eq(events.userId, user.id))
      ).map((r) => r.id);
      await tx
        .delete(events)
        .where(installs.length ? or(eq(events.userId, user.id), inArray(events.installId, installs)) : eq(events.userId, user.id));
      for (const t of [
        subscriptions,
        weeklyReports,
        callSessions,
        callSettings,
        chatMessages,
        dayLogs,
        workoutLogs,
        refreshTokens,
        coachRecords,
      ]) {
        await tx.delete(t).where(eq(t.userId, user.id));
      }
      await tx.delete(otpChallenges).where(eq(otpChallenges.phone, user.phone));
      await tx.delete(users).where(eq(users.id, user.id));
    });
    return reply.status(204).send();
  });
}
