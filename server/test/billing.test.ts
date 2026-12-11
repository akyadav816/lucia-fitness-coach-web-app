import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { accountTag } from '../src/billing/service';
import { onboard, setup, signIn, type Harness } from './helpers';

let h: Harness;
beforeEach(async () => {
  h = await setup({ PAYWALL_ENABLED: 'true' });
});
afterEach(() => h.close());

const DAY = 86_400_000;
function purchase(userId: string, opts: { trial?: boolean; state?: string; tag?: string } = {}) {
  const start = new Date();
  return {
    startTime: start.toISOString(),
    subscriptionState: `SUBSCRIPTION_STATE_${opts.state ?? 'ACTIVE'}`,
    acknowledgementState: 'ACKNOWLEDGEMENT_STATE_PENDING',
    externalAccountIdentifiers: { obfuscatedExternalAccountId: opts.tag ?? accountTag(userId) },
    lineItems: [
      {
        productId: 'lucia_coach',
        expiryTime: new Date(start.getTime() + (opts.trial ? 7 : 30) * DAY).toISOString().replace('Z', '123456Z'),
        autoRenewingPlan: { autoRenewEnabled: true },
        offerDetails: { basePlanId: 'monthly', offerId: opts.trial ? 'free-trial-7d' : undefined },
        ...(opts.trial ? { offerPhase: { freeTrial: {} } } : {}),
      },
    ],
  };
}

const sub = (auth: Record<string, string>) => h.app.inject({ method: 'GET', url: '/me/subscription', headers: auth });
const submit = (auth: Record<string, string>, purchaseToken: string) =>
  h.app.inject({ method: 'POST', url: '/me/subscription/play', headers: auth, payload: { purchaseToken } });

describe('plans and status', () => {
  it('lists prices publicly', async () => {
    const r = (await h.app.inject({ method: 'GET', url: '/billing/plans' })).json();
    expect(r.plans.map((p: { basePlanId: string }) => p.basePlanId)).toEqual(['monthly', 'quarterly', 'yearly']);
    expect(r.plans[0]).toMatchObject({ priceInr: 499, freeTrialDays: 7 });
  });

  it('a new user is on the free tier', async () => {
    const u = await signIn(h);
    expect((await sub(u.auth)).json()).toMatchObject({ tier: 'free', status: 'none', paywallEnabled: true });
  });
});

describe('Play purchases', () => {
  it('verifies, acknowledges and unlocks the coach, with the trial reminder time', async () => {
    const u = await onboard(h);
    h.play.purchases.set('tok-trial-0001', purchase(u.user_id, { trial: true }));
    const r = await submit(u.auth, 'tok-trial-0001');
    expect(r.statusCode).toBe(200);
    const s = r.json();
    expect(s).toMatchObject({ tier: 'coach', status: 'trial', inTrial: true, nextChargeInr: 499, canCancel: true });
    expect(new Date(s.nextChargeAt).getTime() - new Date(s.trialReminderAt).getTime()).toBe(DAY);
    expect(h.play.acknowledged).toEqual(['tok-trial-0001']);
    expect((await h.app.inject({ method: 'POST', url: '/coach/chat', headers: u.auth, payload: { message: 'hi' } })).statusCode).toBe(200);
  });

  it("rejects another account's purchase", async () => {
    const a = await signIn(h);
    const b = await signIn(h);
    h.play.purchases.set('tok-a-000001', purchase(a.user_id));
    expect((await submit(b.auth, 'tok-a-000001')).statusCode).toBe(409);
    expect((await submit(a.auth, 'tok-a-000001')).statusCode).toBe(200);
    h.play.purchases.get('tok-a-000001')!.externalAccountIdentifiers = undefined;
    expect((await submit(b.auth, 'tok-a-000001')).statusCode).toBe(409); // already bound to A
  });

  it('maps Play errors', async () => {
    const u = await signIn(h);
    expect((await submit(u.auth, 'tok-unknown-01')).statusCode).toBe(422);
    h.play.failWith = 500;
    expect((await submit(u.auth, 'tok-unknown-01')).statusCode).toBe(502);
  });

  it('one-tap cancel keeps access until the period ends', async () => {
    const u = await signIn(h);
    h.play.purchases.set('tok-cancel-01', purchase(u.user_id));
    await submit(u.auth, 'tok-cancel-01');
    const r = (await h.app.inject({ method: 'POST', url: '/me/subscription/cancel', headers: u.auth })).json();
    expect(h.play.cancelled).toEqual(['tok-cancel-01']);
    expect(r).toMatchObject({ status: 'canceled', tier: 'coach', autoRenewing: false, canCancel: false, nextChargeAt: null });
    expect(r.accessUntil).not.toBeNull();
  });

  it('account deletion cancels renewal first, and keeps everything if Play is down', async () => {
    const u = await signIn(h);
    h.play.purchases.set('tok-delete-01', purchase(u.user_id));
    await submit(u.auth, 'tok-delete-01');
    h.play.failWith = 503;
    expect((await h.app.inject({ method: 'DELETE', url: '/me', headers: u.auth })).statusCode).toBe(503);
    h.play.failWith = null;
    expect((await h.app.inject({ method: 'DELETE', url: '/me', headers: u.auth })).statusCode).toBe(204);
    expect(h.play.cancelled).toEqual(['tok-delete-01']);
  });
});

describe('real-time notifications', () => {
  const push = (payload: unknown, token = 'good') =>
    h.app.inject({
      method: 'POST',
      url: '/billing/play/rtdn',
      headers: { authorization: `Bearer ${token}` },
      payload: { message: { data: Buffer.from(JSON.stringify(payload)).toString('base64') } },
    });

  beforeEach(async () => {
    await h.close();
    h = await setup(
      {
        PAYWALL_ENABLED: 'true',
        PLAY_RTDN_AUDIENCE: 'https://api.example/billing/play/rtdn',
        PLAY_RTDN_SERVICE_ACCOUNT: 'push@example.iam.gserviceaccount.com',
      },
      {
        verifyPushToken: async (t) => {
          if (t !== 'good') throw new Error('bad');
          return { email: 'push@example.iam.gserviceaccount.com', email_verified: true };
        },
      },
    );
  });

  it('re-reads the purchase from Play and ignores the body', async () => {
    const u = await signIn(h);
    h.play.purchases.set('tok-rtdn-0001', purchase(u.user_id));
    await submit(u.auth, 'tok-rtdn-0001');
    h.play.purchases.get('tok-rtdn-0001')!.subscriptionState = 'SUBSCRIPTION_STATE_ON_HOLD';
    const r = await push({ packageName: 'com.akyadavlabs.lucia', subscriptionNotification: { purchaseToken: 'tok-rtdn-0001', notificationType: 5 } });
    expect(r.statusCode).toBe(204);
    expect((await sub(u.auth)).json()).toMatchObject({ status: 'on_hold', tier: 'free' });
  });

  it('rejects unsigned pushes and ignores other packages', async () => {
    expect((await push({}, 'bad')).statusCode).toBe(401);
    expect((await push({ packageName: 'com.other', subscriptionNotification: { purchaseToken: 'x' } })).statusCode).toBe(204);
  });
});
