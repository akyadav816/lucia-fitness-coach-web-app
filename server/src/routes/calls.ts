/**
 * Voice calls with Lucia: settings, starting a call, and call results.
 *
 * Flow:
 * 1. App: POST /calls {kind} -> {callId, url, token, room, maxSeconds}
 * 2. App joins the LiveKit room with the token; LiveKit dispatches the Lucia
 *    voice agent (src/voice-agent/worker.ts) into the same room.
 * 3. When the call ends the agent writes the summary, plan changes and
 *    (onboarding) a profile draft. The app polls GET /calls/:id until done.
 *
 * Cost guards: one live call at a time, at most N calls a day (default 3),
 * and the agent enforces a hard time limit per call type.
 *
 * Test mode without LiveKit: the call is simulated from a script on the spot
 * (`simulated: true`) and the app shows the result.
 */
import { and, count, desc, eq, gte, inArray } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';

import { currentUser } from '../auth/security';
import { hasCoach } from '../billing/service';
import { settings } from '../config';
import type { AppContext } from '../context';
import { callSessions, callSettings, coachRecords, type CallSession } from '../db/schema';
import { HttpError, notFound, parse } from '../http/errors';
import { CallSettingsIO, StartCallIn } from '../schemas';
import { simulateCall } from '../testmode';
import { VoiceNotConfigured } from '../voice/tokens';

const STALE_AFTER_MS = 30 * 60_000; // a "live" call older than this is treated as dead

const callOut = (c: CallSession) => ({
  callId: c.id,
  kind: c.kind,
  status: c.status,
  createdAt: c.createdAt.toISOString(),
  durationSeconds: c.durationSeconds,
  summary: c.summary,
  planChanged: c.planChanged,
  profileDraft: c.profileDraft,
});

export function callRoutes(app: FastifyInstance, { db, services, log }: AppContext): void {
  app.get('/me/call-settings', async (req) => {
    const user = await currentUser(db, req);
    const [cs] = await db.select().from(callSettings).where(eq(callSettings.userId, user.id)).limit(1);
    return cs
      ? { enabled: cs.enabled, dailyTime: cs.dailyTime, recordConsent: cs.recordConsent }
      : parse(CallSettingsIO, {});
  });

  app.put('/me/call-settings', async (req) => {
    const user = await currentUser(db, req);
    const body = parse(CallSettingsIO, req.body);
    await db
      .insert(callSettings)
      .values({ userId: user.id, ...body })
      .onConflictDoUpdate({ target: callSettings.userId, set: body });
    return body;
  });

  app.post('/calls', async (req, reply) => {
    const user = await currentUser(db, req);
    const { kind } = parse(StartCallIn, req.body);
    const s = settings();
    if (!user.consentAt) throw new HttpError(403, 'Consent required before calls');
    const [record] = await db.select().from(coachRecords).where(eq(coachRecords.userId, user.id)).limit(1);
    const onboarded = !!record?.profile;
    if (kind === 'daily' && !onboarded) throw new HttpError(409, 'Finish onboarding before daily calls');
    if (kind === 'onboarding' && onboarded) throw new HttpError(409, "You're already onboarded");
    // The onboarding call is free for everyone; daily calls are part of Lucia Coach.
    if (kind === 'daily' && !(await hasCoach(db, user))) {
      throw new HttpError(402, `Daily calls are part of Lucia Coach. Start your free ${s.TRIAL_DAYS}-day trial to get them.`);
    }

    const now = Date.now();
    // Calls stuck in created/active (app crashed, agent died) don't block forever.
    const live = await db
      .select()
      .from(callSessions)
      .where(and(eq(callSessions.userId, user.id), inArray(callSessions.status, ['created', 'active'])));
    for (const c of live) {
      if (now - c.createdAt.getTime() <= STALE_AFTER_MS) throw new HttpError(409, 'You already have a call in progress');
      await db.update(callSessions).set({ status: 'failed' }).where(eq(callSessions.id, c.id));
    }
    const [{ n }] = await db
      .select({ n: count() })
      .from(callSessions)
      .where(and(eq(callSessions.userId, user.id), gte(callSessions.createdAt, new Date(now - 86_400_000))));
    if (n >= s.CALLS_PER_DAY_LIMIT) throw new HttpError(429, "That's enough calls for today. Lucia is still here in chat!");

    const id = crypto.randomUUID();
    const room = `lucia-${id}`;
    let token: string;
    try {
      token = await services.callToken({ userId: user.id, room, callId: id, kind });
    } catch (e) {
      if (!(e instanceof VoiceNotConfigured)) throw e;
      if (!s.TEST_MODE) throw new HttpError(503, "Calls aren't available right now. Please chat with Lucia instead.");
      const [call] = await db.insert(callSessions).values({ id, userId: user.id, kind, room }).returning();
      await simulateCall(db, call, services.callAnalyzer(), log);
      return reply.status(201).send({ callId: id, url: '', token: '', room, maxSeconds: 0, simulated: true });
    }
    await db.insert(callSessions).values({ id, userId: user.id, kind, room });
    return reply.status(201).send({
      callId: id,
      url: s.LIVEKIT_URL,
      token,
      room,
      maxSeconds: kind === 'onboarding' ? s.CALL_MAX_SECONDS_ONBOARDING : s.CALL_MAX_SECONDS_DAILY,
      simulated: false,
    });
  });

  app.get('/calls', async (req) => {
    const user = await currentUser(db, req);
    const rows = await db
      .select()
      .from(callSessions)
      .where(eq(callSessions.userId, user.id))
      .orderBy(desc(callSessions.createdAt))
      .limit(30);
    return rows.map(callOut);
  });

  app.get<{ Params: { id: string } }>('/calls/:id', async (req) => {
    const user = await currentUser(db, req);
    const [c] = await db.select().from(callSessions).where(eq(callSessions.id, req.params.id)).limit(1);
    if (!c || c.userId !== user.id) throw notFound('Call not found');
    return callOut(c);
  });
}
