import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { callSessions, chatMessages } from '../src/db/schema';
import { cleanDraft, draftToProfile, finishCall } from '../src/voice/postcall';
import { SAMPLE_DRAFT } from '../src/testmode';
import { onboard, setup, signIn, type Harness } from './helpers';

let h: Harness;
const token = async () => 'lk-token';
beforeEach(async () => {
  h = await setup({ LIVEKIT_URL: 'wss://lk.example' }, { callToken: token });
});
afterEach(() => h.close());

const start = (auth: Record<string, string>, kind: string) =>
  h.app.inject({ method: 'POST', url: '/calls', headers: auth, payload: { kind } });
const log = { error: () => {} };

describe('starting calls', () => {
  it('daily call returns a LiveKit token; one call at a time', async () => {
    const u = await onboard(h);
    const r = await start(u.auth, 'daily');
    expect(r.statusCode).toBe(201);
    expect(r.json()).toMatchObject({ url: 'wss://lk.example', token: 'lk-token', maxSeconds: 420, simulated: false });
    expect((await start(u.auth, 'daily')).statusCode).toBe(409);
  });

  it('checks consent, onboarding state and the daily limit', async () => {
    const u = await signIn(h);
    expect((await start(u.auth, 'onboarding')).statusCode).toBe(403);
    await h.app.inject({ method: 'PUT', url: '/me/consent', headers: u.auth, payload: { version: '1.0' } });
    expect((await start(u.auth, 'daily')).statusCode).toBe(409);
    expect((await start(u.auth, 'onboarding')).statusCode).toBe(201);

    const o = await onboard(h);
    expect((await start(o.auth, 'onboarding')).statusCode).toBe(409);
    for (let i = 0; i < 3; i++) {
      const r = await start(o.auth, 'daily');
      expect(r.statusCode).toBe(201);
      await h.db.update(callSessions).set({ status: 'ended' }).where(eq(callSessions.id, r.json().callId));
    }
    expect((await start(o.auth, 'daily')).statusCode).toBe(429);
  });

  it('503 without LiveKit outside test mode', async () => {
    await h.close();
    h = await setup();
    const u = await onboard(h);
    expect((await start(u.auth, 'daily')).statusCode).toBe(503);
  });
});

describe('after the call', () => {
  it('saves the summary, applies fasting and keeps no transcript without consent', async () => {
    const u = await onboard(h);
    const id = (await start(u.auth, 'daily')).json().callId;
    const [call] = await h.db
      .update(callSessions)
      .set({ status: 'active', startedAt: new Date(Date.now() - 300_000) })
      .where(eq(callSessions.id, id))
      .returning();
    h.analyzer.outcome = { set_fasting: [{ day: 'Tuesday', type: 'vrat', break_at: null }] };
    await finishCall(h.db, call, [{ role: 'user', text: 'Main Tuesday ko vrat rakhungi' }], h.analyzer, log);

    const r = (await h.app.inject({ method: 'GET', url: `/calls/${id}`, headers: u.auth })).json();
    expect(r).toMatchObject({ status: 'ended', summary: 'You walked well.', planChanged: true });
    expect(r.durationSeconds).toBeGreaterThanOrEqual(299);
    const [row] = await h.db.select().from(callSessions).where(eq(callSessions.id, id));
    expect(row.transcript).toBeNull();
    const rec = (await h.app.inject({ method: 'GET', url: '/me/record', headers: u.auth })).json();
    expect(rec.plan.fasting).toEqual([{ weekday: 1, type: 'vrat', breakAt: null }]);
    const chats = await h.db.select().from(chatMessages);
    expect(chats[0].content).toBe('Call summary: You walked well.');
  });

  it('keeps the transcript only with recording consent', async () => {
    const u = await onboard(h);
    await h.app.inject({ method: 'PUT', url: '/me/call-settings', headers: u.auth, payload: { recordConsent: true } });
    const id = (await start(u.auth, 'daily')).json().callId;
    const [call] = await h.db.select().from(callSessions).where(eq(callSessions.id, id));
    const t = [{ role: 'user' as const, text: 'hello' }];
    const done = await finishCall(h.db, call, t, h.analyzer, log);
    expect(done.transcript).toEqual(t);
  });

  it('a call where the user said nothing gets a short summary and no analysis', async () => {
    const u = await onboard(h);
    const id = (await start(u.auth, 'daily')).json().callId;
    const [call] = await h.db.select().from(callSessions).where(eq(callSessions.id, id));
    const done = await finishCall(h.db, call, [{ role: 'assistant', text: 'Hello?' }], h.analyzer, log);
    expect(done.summary).toBe('The call ended before you said anything.');
  });

  it('cleans onboarding drafts', () => {
    const d = cleanDraft({ ...SAMPLE_DRAFT, age: 200, minutesPerDay: 40, pregnant: true });
    expect(d).not.toHaveProperty('age');
    expect(d!.minutesPerDay).toBe(45);
    expect(d).not.toHaveProperty('pregnant'); // male
    expect(draftToProfile(cleanDraft(SAMPLE_DRAFT)!)?.name).toBe('Rahul');
  });
});

describe('call settings', () => {
  it('defaults, saves and validates the time', async () => {
    const u = await signIn(h);
    const d = (await h.app.inject({ method: 'GET', url: '/me/call-settings', headers: u.auth })).json();
    expect(d).toEqual({ enabled: true, dailyTime: '19:00', recordConsent: false });
    const bad = await h.app.inject({ method: 'PUT', url: '/me/call-settings', headers: u.auth, payload: { dailyTime: '7pm' } });
    expect(bad.statusCode).toBe(422);
    const ok = await h.app.inject({
      method: 'PUT',
      url: '/me/call-settings',
      headers: u.auth,
      payload: { enabled: false, dailyTime: '07:30' },
    });
    expect(ok.json()).toEqual({ enabled: false, dailyTime: '07:30', recordConsent: false });
  });
});
