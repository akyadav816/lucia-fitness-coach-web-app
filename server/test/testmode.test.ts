/**
 * Test mode end to end: mock Lucia, simulated calls and fake billing, with the
 * default (mock) services rather than the test fakes.
 */
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { subscriptions } from '../src/db/schema';
import { defaultServices } from '../src/context';
import { configure } from '../src/config';
import { BASE_SETTINGS, onboard, setup, signIn, type Harness } from './helpers';

let h: Harness;
beforeEach(async () => {
  h = await setup({ TEST_MODE: 'true', PAYWALL_ENABLED: 'true' });
  // Use the real test-mode services (mock coach, mock analyzer, mock writer).
  const mocks = defaultServices(h.app.log);
  h.llm.respond = (c, hist) => mocks.coachLlm().respond(c, hist);
  h.analyzer.analyze = (kind, t, notes, fasting) => mocks.callAnalyzer().analyze(kind, t, notes, fasting);
});
afterEach(() => h.close());

const testBuy = (auth: Record<string, string>, basePlanId: string) =>
  h.app.inject({ method: 'POST', url: '/me/subscription/test', headers: auth, payload: { basePlanId } });

describe('mock Lucia', () => {
  it('reads the record and sets fasting days from chat', async () => {
    const u = await onboard(h);
    await testBuy(u.auth, 'monthly');
    const hi = (await h.app.inject({ method: 'POST', url: '/coach/chat', headers: u.auth, payload: { message: 'hello' } })).json();
    expect(hi.reply).toMatch(/^🧪 Shabash, Asha!/);
    const fast = (
      await h.app.inject({ method: 'POST', url: '/coach/chat', headers: u.auth, payload: { message: 'I fast on Thursday, no food until evening' } })
    ).json();
    expect(fast.planChanged).toBe(true);
    expect(fast.plan.fasting).toEqual([{ weekday: 3, type: 'untilEvening', breakAt: '18:00' }]);
    const stop = (await h.app.inject({ method: 'POST', url: '/coach/chat', headers: u.auth, payload: { message: 'I stopped fasting' } })).json();
    expect(stop.plan.fasting).toEqual([]);
  });

  it('uses mock Lucia only without an API key, unless forced', () => {
    expect(configure({ ...BASE_SETTINGS, TEST_MODE: 'true' }, {}).COACH_LLM).toBe('');
    configure({ ...BASE_SETTINGS, TEST_MODE: 'true', ANTHROPIC_API_KEY: 'sk-x' }, {});
    expect(defaultServices(h.app.log).coachLlm().constructor.name).toBe('ClaudeCoachLLM');
    configure({ ...BASE_SETTINGS, TEST_MODE: 'true', ANTHROPIC_API_KEY: 'sk-x', COACH_LLM: 'mock' }, {});
    expect(defaultServices(h.app.log).coachLlm().constructor.name).toBe('MockCoachLLM');
    // A blank key in .env means "not set".
    expect(configure({ ...BASE_SETTINGS, ANTHROPIC_API_KEY: '  ' }, {}).ANTHROPIC_API_KEY).toBeUndefined();
  });

  it('refuses test mode in prod', () => {
    expect(() => configure({ ...BASE_SETTINGS, ENV: 'prod', TEST_MODE: 'true' }, {})).toThrow(/TEST_MODE/);
    configure({ ...BASE_SETTINGS, TEST_MODE: 'true', PAYWALL_ENABLED: 'true' }, {});
  });
});

describe('simulated calls', () => {
  it('onboarding call returns a profile draft at once', async () => {
    const u = await signIn(h);
    await h.app.inject({ method: 'PUT', url: '/me/consent', headers: u.auth, payload: { version: '1.0' } });
    const r = (await h.app.inject({ method: 'POST', url: '/calls', headers: u.auth, payload: { kind: 'onboarding' } })).json();
    expect(r).toMatchObject({ simulated: true, token: '' });
    const c = (await h.app.inject({ method: 'GET', url: `/calls/${r.callId}`, headers: u.auth })).json();
    expect(c).toMatchObject({ status: 'ended', durationSeconds: 900 });
    expect(c.profileDraft).toMatchObject({ name: 'Rahul', weightKg: 82, minutesPerDay: 30 });
  });

  it('daily call needs Lucia Coach, then sets Tuesday fasting', async () => {
    const u = await onboard(h);
    expect((await h.app.inject({ method: 'POST', url: '/calls', headers: u.auth, payload: { kind: 'daily' } })).statusCode).toBe(402);
    await testBuy(u.auth, 'monthly');
    const r = (await h.app.inject({ method: 'POST', url: '/calls', headers: u.auth, payload: { kind: 'daily' } })).json();
    const c = (await h.app.inject({ method: 'GET', url: `/calls/${r.callId}`, headers: u.auth })).json();
    expect(c.planChanged).toBe(true);
    const rec = (await h.app.inject({ method: 'GET', url: '/me/record', headers: u.auth })).json();
    expect(rec.plan.fasting).toEqual([{ weekday: 1, type: 'vrat', breakAt: null }]);
  });
});

describe('fake billing', () => {
  it('short trial, renewal, cancel and expiry; one trial per account', async () => {
    const u = await signIn(h);
    const t = (await testBuy(u.auth, 'monthly')).json();
    expect(t).toMatchObject({ status: 'trial', testBilling: true, nextChargeInr: 499 });
    expect(new Date(t.nextChargeAt).getTime() - Date.now()).toBeLessThanOrEqual(10 * 60_000);
    expect((await testBuy(u.auth, 'yearly')).statusCode).toBe(409);

    // The trial runs out: it "charges" and renews.
    await h.db.update(subscriptions).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(subscriptions.userId, u.user_id));
    const renewed = (await h.app.inject({ method: 'GET', url: '/me/subscription', headers: u.auth })).json();
    expect(renewed).toMatchObject({ status: 'active', inTrial: false, tier: 'coach' });

    const cancelled = (await h.app.inject({ method: 'POST', url: '/me/subscription/cancel', headers: u.auth })).json();
    expect(cancelled).toMatchObject({ status: 'canceled', tier: 'coach' });
    await h.db.update(subscriptions).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(subscriptions.userId, u.user_id));
    const expired = (await h.app.inject({ method: 'GET', url: '/me/subscription', headers: u.auth })).json();
    expect(expired).toMatchObject({ status: 'expired', tier: 'free' });

    // Monthly again: no second free trial.
    expect((await testBuy(u.auth, 'monthly')).json()).toMatchObject({ status: 'active', inTrial: false });
  });

  it('is hidden outside test mode', async () => {
    await h.close();
    h = await setup();
    const u = await signIn(h);
    expect((await testBuy(u.auth, 'monthly')).statusCode).toBe(404);
  });
});
