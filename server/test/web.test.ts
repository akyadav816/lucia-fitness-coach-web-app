/**
 * Web app support: the HttpOnly refresh cookie, CORS, and Razorpay checkout
 * (start, signature check, webhooks, cancel, one free trial per account).
 */
import { afterEach, describe, expect, it } from 'vitest';

import { RazorpayNotConfigured, signForTest } from '../src/billing/razorpay';
import { configure } from '../src/config';
import { BASE_SETTINGS, newPhone, setup, signIn, type Harness } from './helpers';

const WEB = { 'x-lucia-client': 'web' };
let h: Harness;
afterEach(async () => {
  await h?.close();
  h = undefined as unknown as Harness;
});

async function webSignIn(phone = newPhone()) {
  await h.app.inject({ method: 'POST', url: '/auth/otp/request', payload: { phone } });
  const r = await h.app.inject({ method: 'POST', url: '/auth/otp/verify', headers: WEB, payload: { phone, code: h.sms.last(phone) } });
  return r;
}
const cookieOf = (r: { cookies: { name: string; value: string }[] }) => r.cookies.find((c) => c.name === 'lucia_rt');

describe('web sign-in cookie', () => {
  it('keeps the refresh token out of the body and in an HttpOnly, SameSite=Strict cookie', async () => {
    h = await setup();
    const r = await webSignIn();
    expect(r.statusCode).toBe(200);
    const body = r.json();
    expect(body.access_token).toBeTruthy();
    expect(body.refresh_token).toBeUndefined();
    const c = cookieOf(r)!;
    expect(c.value.length).toBeGreaterThan(20);
    const raw = String(r.headers['set-cookie']);
    expect(raw).toMatch(/HttpOnly/);
    expect(raw).toMatch(/SameSite=Strict/);
    expect(raw).toMatch(/Path=\//);
  });

  it('refreshes from the cookie, rotates it, and treats reuse of the old one as theft', async () => {
    h = await setup();
    const first = cookieOf(await webSignIn())!.value;
    const r1 = await h.app.inject({ method: 'POST', url: '/auth/refresh', headers: WEB, cookies: { lucia_rt: first }, payload: {} });
    expect(r1.statusCode).toBe(200);
    expect(r1.json().refresh_token).toBeUndefined();
    const second = cookieOf(r1)!.value;
    expect(second).not.toBe(first);
    // The rotated (old) cookie again: every session of the user ends, the cookie is cleared.
    const reuse = await h.app.inject({ method: 'POST', url: '/auth/refresh', headers: WEB, cookies: { lucia_rt: first }, payload: {} });
    expect(reuse.statusCode).toBe(401);
    expect(cookieOf(reuse)?.value).toBe('');
    const after = await h.app.inject({ method: 'POST', url: '/auth/refresh', headers: WEB, cookies: { lucia_rt: second }, payload: {} });
    expect(after.statusCode).toBe(401);
  });

  it('ignores the cookie without the web header (CSRF guard) and needs the body token instead', async () => {
    h = await setup();
    const c = cookieOf(await webSignIn())!.value;
    const r = await h.app.inject({ method: 'POST', url: '/auth/refresh', cookies: { lucia_rt: c }, payload: {} });
    expect(r.statusCode).toBe(422);
  });

  it('401 without a cookie', async () => {
    h = await setup();
    const r = await h.app.inject({ method: 'POST', url: '/auth/refresh', headers: WEB, payload: {} });
    expect(r.statusCode).toBe(401);
  });

  it('logout revokes the token and clears the cookie', async () => {
    h = await setup();
    const c = cookieOf(await webSignIn())!.value;
    const out = await h.app.inject({ method: 'POST', url: '/auth/logout', headers: WEB, cookies: { lucia_rt: c }, payload: {} });
    expect(out.statusCode).toBe(204);
    expect(cookieOf(out)?.value).toBe('');
    const r = await h.app.inject({ method: 'POST', url: '/auth/refresh', headers: WEB, cookies: { lucia_rt: c }, payload: {} });
    expect(r.statusCode).toBe(401);
  });

  it('the Android app keeps getting the refresh token in the body', async () => {
    h = await setup();
    const s = await signIn(h);
    expect(s.refresh_token).toBeTruthy();
  });
});

describe('CORS', () => {
  const preflight = (origin: string) =>
    h.app.inject({
      method: 'OPTIONS',
      url: '/me/record',
      headers: { origin, 'access-control-request-method': 'GET', 'access-control-request-headers': 'authorization,x-lucia-client' },
    });

  it('allows only the listed origins, with credentials', async () => {
    h = await setup({ CORS_ORIGINS: 'https://app.example.com' });
    const ok = await preflight('https://app.example.com');
    expect(ok.headers['access-control-allow-origin']).toBe('https://app.example.com');
    expect(ok.headers['access-control-allow-credentials']).toBe('true');
    expect(String(ok.headers['access-control-allow-headers'])).toMatch(/X-Lucia-Client/i);
    const bad = await preflight('https://evil.example.net');
    expect(bad.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('is off when no origin is configured', async () => {
    h = await setup();
    const r = await preflight('https://app.example.com');
    expect(r.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('rejects wildcards and http origins in prod', () => {
    expect(() => configure({ ...BASE_SETTINGS, CORS_ORIGINS: '*' }, {})).toThrow(/CORS_ORIGINS/);
    expect(() => configure({ ...BASE_SETTINGS, CORS_ORIGINS: 'https://a.com/path' }, {})).toThrow(/CORS_ORIGINS/);
    expect(() => configure({ ...BASE_SETTINGS, ENV: 'prod', CORS_ORIGINS: 'http://a.com' }, {})).toThrow(/https/);
  });
});

// ------------------------------------------------------------------------------- Razorpay

const RZP = {
  PAYWALL_ENABLED: 'true',
  RAZORPAY_KEY_ID: 'rzp_test_key',
  RAZORPAY_KEY_SECRET: 'rzp-key-secret',
  RAZORPAY_WEBHOOK_SECRET: 'rzp-webhook-secret',
  RAZORPAY_PLAN_MONTHLY: 'plan_monthly',
  RAZORPAY_PLAN_QUARTERLY: 'plan_quarterly',
};

describe('Razorpay web checkout', () => {
  const now = () => Math.floor(Date.now() / 1000);

  async function start(auth: Record<string, string>, basePlanId = 'monthly') {
    return h.app.inject({ method: 'POST', url: '/me/subscription/razorpay', headers: auth, payload: { basePlanId } });
  }
  const status = async (auth: Record<string, string>) =>
    (await h.app.inject({ method: 'GET', url: '/me/subscription', headers: auth })).json();
  const verify = (auth: Record<string, string>, subId: string, signature?: string) =>
    h.app.inject({
      method: 'POST',
      url: '/me/subscription/razorpay/verify',
      headers: auth,
      payload: {
        razorpay_payment_id: 'pay_123',
        razorpay_subscription_id: subId,
        razorpay_signature: signature ?? signForTest(`pay_123|${subId}`, RZP.RAZORPAY_KEY_SECRET),
      },
    });
  const webhook = (body: unknown, secret = RZP.RAZORPAY_WEBHOOK_SECRET) => {
    const raw = JSON.stringify(body);
    return h.app.inject({
      method: 'POST',
      url: '/billing/razorpay/webhook',
      headers: { 'content-type': 'application/json', 'x-razorpay-signature': signForTest(raw, secret) },
      payload: raw,
    });
  };
  const event = (id: string, name = 'subscription.charged') => ({ event: name, payload: { subscription: { entity: { id } } } });

  it('is unavailable without keys', async () => {
    h = await setup({ PAYWALL_ENABLED: 'true' }, { razorpay: () => { throw new RazorpayNotConfigured(); } });
    const s = await signIn(h);
    expect((await start(s.auth)).statusCode).toBe(503);
    expect((await status(s.auth)).webBilling).toBe(false);
  });

  it('monthly with the free trial: first charge only at the trial end; access after verification', async () => {
    h = await setup(RZP);
    const s = await signIn(h);
    const r = await start(s.auth);
    expect(r.statusCode).toBe(200);
    const out = r.json();
    expect(out).toMatchObject({ keyId: 'rzp_test_key', basePlanId: 'monthly', trialDays: 7, priceInr: 499 });
    const created = h.razorpay.created[0];
    expect(created.planId).toBe('plan_monthly');
    expect(created.startAt! - now()).toBeGreaterThan(6.9 * 86_400);
    expect(created.notes.user_id).toBeTruthy();

    // Checkout opened but not finished: no access, nothing shown.
    expect(await status(s.auth)).toMatchObject({ tier: 'free', status: 'none', webBilling: true });

    // A forged signature is refused.
    expect((await verify(s.auth, out.subscriptionId, '0'.repeat(64))).statusCode).toBe(400);

    h.razorpay.subs.get(out.subscriptionId)!.status = 'authenticated';
    const v = await verify(s.auth, out.subscriptionId);
    expect(v.statusCode).toBe(200);
    expect(v.json()).toMatchObject({ tier: 'coach', status: 'trial', inTrial: true, autoRenewing: true, provider: 'razorpay', nextChargeInr: 499, canCancel: true });
  });

  it('another account cannot verify my subscription', async () => {
    h = await setup(RZP);
    const a = await signIn(h);
    const b = await signIn(h);
    const id = (await start(a.auth)).json().subscriptionId;
    h.razorpay.subs.get(id)!.status = 'authenticated';
    expect((await verify(b.auth, id)).statusCode).toBe(404);
  });

  it('webhooks: signature checked over the raw body; the subscription is re-read, not trusted', async () => {
    h = await setup(RZP);
    const s = await signIn(h);
    const id = (await start(s.auth)).json().subscriptionId;
    const sub = h.razorpay.subs.get(id)!;
    sub.status = 'active';
    sub.current_end = now() + 30 * 86_400;
    expect((await webhook(event(id), 'wrong-secret')).statusCode).toBe(401);
    // The browser closed before verify: the webhook still activates the subscription.
    expect((await webhook(event(id))).statusCode).toBe(200);
    expect(await status(s.auth)).toMatchObject({ tier: 'coach', status: 'active', inTrial: false });

    sub.status = 'pending'; // a renewal failed, Razorpay retries
    await webhook(event(id, 'subscription.pending'));
    expect(await status(s.auth)).toMatchObject({ tier: 'coach', status: 'grace' });
    sub.status = 'halted';
    await webhook(event(id, 'subscription.halted'));
    expect(await status(s.auth)).toMatchObject({ tier: 'free', status: 'on_hold' });

    // Unknown subscriptions and other events are acknowledged and ignored.
    expect((await webhook(event('sub_unknown'))).statusCode).toBe(200);
    expect((await webhook({ event: 'payment.captured', payload: {} })).statusCode).toBe(200);
  });

  it('a webhook is retried (5xx) when Razorpay cannot be reached', async () => {
    h = await setup(RZP);
    const s = await signIn(h);
    const id = (await start(s.auth)).json().subscriptionId;
    h.razorpay.failWith = 500;
    expect((await webhook(event(id))).statusCode).toBe(503);
  });

  it('cancel in the trial: cancelled at once, no charge, access until the trial ends', async () => {
    h = await setup(RZP);
    const s = await signIn(h);
    const id = (await start(s.auth)).json().subscriptionId;
    h.razorpay.subs.get(id)!.status = 'authenticated';
    await verify(s.auth, id);
    const c = await h.app.inject({ method: 'POST', url: '/me/subscription/cancel', headers: s.auth });
    expect(c.statusCode).toBe(200);
    expect(h.razorpay.cancelled).toEqual([{ id, atCycleEnd: false }]);
    const st = c.json();
    expect(st).toMatchObject({ tier: 'coach', status: 'canceled', autoRenewing: false, canCancel: false, nextChargeAt: null });
    expect(new Date(st.accessUntil).getTime() / 1000 - now()).toBeGreaterThan(6.9 * 86_400);
  });

  it('cancel a paid subscription: at the end of the cycle, and it stays cancelled', async () => {
    h = await setup(RZP);
    const s = await signIn(h);
    const id = (await start(s.auth, 'quarterly')).json().subscriptionId;
    const sub = h.razorpay.subs.get(id)!;
    sub.status = 'active';
    sub.current_end = now() + 90 * 86_400;
    await verify(s.auth, id);
    await h.app.inject({ method: 'POST', url: '/me/subscription/cancel', headers: s.auth });
    expect(h.razorpay.cancelled).toEqual([{ id, atCycleEnd: true }]);
    // Razorpay still reports "active" until the cycle ends.
    await webhook(event(id, 'subscription.charged'));
    expect(await status(s.auth)).toMatchObject({ tier: 'coach', status: 'canceled', autoRenewing: false });
  });

  it('one free trial per account; no second subscription while one is active', async () => {
    h = await setup(RZP);
    const s = await signIn(h);
    const id = (await start(s.auth)).json().subscriptionId;
    h.razorpay.subs.get(id)!.status = 'authenticated';
    await verify(s.auth, id);
    expect((await start(s.auth)).statusCode).toBe(409);
    h.razorpay.subs.get(id)!.status = 'expired';
    await webhook(event(id, 'subscription.completed'));
    const again = await start(s.auth);
    expect(again.statusCode).toBe(200);
    expect(again.json().trialDays).toBe(0);
    expect(h.razorpay.created[1].startAt).toBeUndefined();
  });

  it('plans without a Razorpay plan ID are refused', async () => {
    h = await setup(RZP);
    const s = await signIn(h);
    expect((await start(s.auth, 'yearly')).statusCode).toBe(422);
  });

  it('settings: a key ID without the secrets is refused', () => {
    expect(() => configure({ ...BASE_SETTINGS, RAZORPAY_KEY_ID: 'rzp_x' }, {})).toThrow(/RAZORPAY/);
  });
});
