/**
 * Subscription: plans, status, purchase verification, one-tap cancel, and
 * Google Play real-time developer notifications (RTDN).
 *
 * Purchase flow:
 * 1. App: GET /me/subscription -> accountTag; opens Play's purchase sheet for
 *    product `lucia_coach` with obfuscatedAccountId = accountTag.
 * 2. Play charges (or starts the free trial) and gives the app a purchase token.
 * 3. App: POST /me/subscription/play {purchaseToken}. The server asks Play for
 *    the purchase, checks product + account tag, stores it and acknowledges it.
 * 4. From then on Play pushes every change (renewal, cancel, payment failure,
 *    refund, expiry) to POST /billing/play/rtdn, and the server re-reads the
 *    purchase from Play. The notification body itself is never trusted.
 *
 * Test mode: POST /me/subscription/test subscribes without Google Play.
 */
import { eq } from 'drizzle-orm';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';

import { currentUser } from '../auth/security';
import { PlayError, PlayNotConfigured, type PlayClient } from '../billing/play';
import { RazorpayError, RazorpayNotConfigured } from '../billing/razorpay';
import {
  PLANS,
  PurchaseRejected,
  accountTag,
  currentSubscription,
  hadFreeTrial,
  hasCoach,
  isEntitled,
  isRazorpayToken,
  planById,
  razorpayIdOf,
  syncFromPlay,
  syncFromRazorpay,
} from '../billing/service';
import { razorpayEnabled, settings } from '../config';
import type { AppContext } from '../context';
import type { Db } from '../db/client';
import { subscriptions, type User } from '../db/schema';
import { HttpError, notFound, parse } from '../http/errors';
import { isTestToken, startTestSubscription } from '../testmode';

const TRIAL_REMINDER_BEFORE_MS = 24 * 3_600_000;

const PurchaseIn = z.strictObject({ purchaseToken: z.string().min(10).max(1024) });
const TestPurchaseIn = z.strictObject({ basePlanId: z.enum(['monthly', 'quarterly', 'yearly']) });

const STATUS: Record<string, string> = {
  IN_GRACE_PERIOD: 'grace',
  ON_HOLD: 'on_hold',
  PAUSED: 'paused',
  PENDING: 'pending',
};

function manageUrl(): string {
  const s = settings();
  return `https://play.google.com/store/account/subscriptions?sku=${s.PLAY_SUBSCRIPTION_ID}&package=${s.PLAY_PACKAGE_NAME}`;
}

export async function statusOut(db: Db, user: User) {
  const s = settings();
  const out = {
    tier: (await hasCoach(db, user)) ? 'coach' : 'free',
    paywallEnabled: s.PAYWALL_ENABLED,
    accountTag: accountTag(user.id),
    productId: s.PLAY_SUBSCRIPTION_ID,
    status: 'none',
    plan: null as string | null,
    inTrial: false,
    autoRenewing: false,
    accessUntil: null as string | null,
    nextChargeAt: null as string | null,
    nextChargeInr: null as number | null,
    trialReminderAt: null as string | null,
    canCancel: false,
    manageUrl: manageUrl(),
    testBilling: s.TEST_MODE,
    /** Where the current subscription was bought: Google Play, Razorpay (web) or test mode. */
    provider: null as 'play' | 'razorpay' | 'test' | null,
    /** Web checkout (Razorpay) is available. */
    webBilling: razorpayEnabled(),
  };
  const sub = await currentSubscription(db, user);
  if (!sub) return out;
  const entitled = isEntitled(sub);
  const expires = sub.expiresAt;
  out.plan = sub.basePlanId;
  out.provider = isTestToken(sub.purchaseToken) ? 'test' : isRazorpayToken(sub.purchaseToken) ? 'razorpay' : 'play';
  out.inTrial = sub.inTrial && entitled;
  out.autoRenewing = sub.autoRenewing;
  out.accessUntil = entitled && expires ? expires.toISOString() : null;
  out.status =
    sub.state === 'ACTIVE' ? (sub.inTrial ? 'trial' : 'active') : sub.state === 'CANCELED' ? (entitled ? 'canceled' : 'expired') : (STATUS[sub.state] ?? 'expired');
  if (entitled && sub.autoRenewing && sub.state === 'ACTIVE' && expires) {
    out.nextChargeAt = expires.toISOString();
    out.nextChargeInr = planById(sub.basePlanId)?.priceInr ?? null;
    if (sub.inTrial) out.trialReminderAt = new Date(expires.getTime() - TRIAL_REMINDER_BEFORE_MS).toISOString();
  }
  out.canCancel = sub.autoRenewing && ['ACTIVE', 'IN_GRACE_PERIOD', 'ON_HOLD', 'PAUSED', 'PENDING'].includes(sub.state);
  return out;
}

export function billingRoutes(app: FastifyInstance, { db, services, log }: AppContext): void {
  const play = (): PlayClient => {
    try {
      return services.play();
    } catch (e) {
      if (e instanceof PlayNotConfigured) throw new HttpError(503, "Subscriptions aren't available right now. Please try later.");
      throw e;
    }
  };

  /** Public price list: shown before sign-up and before any purchase. */
  app.get('/billing/plans', async () => {
    const s = settings();
    return {
      productId: s.PLAY_SUBSCRIPTION_ID,
      plans: PLANS.map((p) => ({
        basePlanId: p.basePlanId,
        label: p.label,
        months: p.months,
        priceInr: p.priceInr,
        perMonthInr: Math.round(p.priceInr / p.months),
        freeTrialDays: p.trial ? s.TRIAL_DAYS : 0,
      })),
      included: [
        'Daily check-in call with Lucia',
        '24/7 chat with Lucia',
        'Full meal and workout plan that adapts every week',
        'Guided workouts with demo videos',
        'Weekly progress report',
      ],
      free: [
        'Step and workout tracking',
        'Guided workouts and the exercise library',
        'Onboarding call and your first meal plan',
        'Weekly progress report',
      ],
      terms: [
        `The ${s.TRIAL_DAYS}-day free trial costs nothing. We remind you 24 hours before the first charge.`,
        'Cancel in one tap in the app. You keep access until the end of the period you paid for.',
        'Payments are handled by Google Play in the app, or Razorpay on the web. Prices include GST.',
      ],
      webBilling: razorpayEnabled(),
    };
  });

  app.get('/me/subscription', async (req) => statusOut(db, await currentUser(db, req)));

  /** Called right after a Play purchase (and on app start for unconfirmed ones). Safe to repeat. */
  app.post('/me/subscription/play', async (req) => {
    const user = await currentUser(db, req);
    const { purchaseToken } = parse(PurchaseIn, req.body);
    try {
      await syncFromPlay(db, play(), purchaseToken, user);
    } catch (e) {
      if (e instanceof PurchaseRejected) throw new HttpError(e.status, e.detail);
      if (e instanceof PlayError) {
        if ([400, 404, 410].includes(e.status)) throw new HttpError(422, "Google Play didn't recognise this purchase");
        throw new HttpError(502, "Couldn't reach Google Play. Your purchase is safe; we'll retry.");
      }
      throw e;
    }
    return statusOut(db, user);
  });

  /** One-tap cancel: stops auto-renewal. No further charges; access continues to the period end. */
  app.post('/me/subscription/cancel', async (req) => {
    const user = await currentUser(db, req);
    const sub = await currentSubscription(db, user);
    if (!sub || !sub.autoRenewing) return statusOut(db, user); // nothing to cancel; idempotent
    if (isTestToken(sub.purchaseToken)) {
      await db.update(subscriptions).set({ state: 'CANCELED', autoRenewing: false }).where(eq(subscriptions.id, sub.id));
      return statusOut(db, user);
    }
    if (isRazorpayToken(sub.purchaseToken)) {
      let rp;
      try {
        rp = services.razorpay();
      } catch (e) {
        if (e instanceof RazorpayNotConfigured) throw new HttpError(503, "Couldn't reach the payment provider. Please try again later.");
        throw e;
      }
      try {
        // In the free trial nothing has been charged yet: cancel now (access still runs to
        // the trial's end). Otherwise cancel at the end of the paid cycle.
        const entity = await rp.cancel(razorpayIdOf(sub.purchaseToken), !sub.inTrial);
        await db.update(subscriptions).set({ state: 'CANCELED', autoRenewing: false }).where(eq(subscriptions.id, sub.id));
        await syncFromRazorpay(db, entity);
      } catch (e) {
        if (e instanceof RazorpayError) throw new HttpError(502, "Couldn't reach Razorpay to cancel. Please try again.");
        throw e;
      }
      log.info('web subscription cancelled by user');
      return statusOut(db, user);
    }
    const client = play();
    try {
      await client.cancel(sub.productId, sub.purchaseToken);
      await syncFromPlay(db, client, sub.purchaseToken);
    } catch (e) {
      if (e instanceof PlayError) {
        throw new HttpError(502, "Couldn't reach Google Play to cancel. Please try again, or cancel in the Play Store.");
      }
      throw e;
    }
    log.info('subscription cancelled by user');
    return statusOut(db, user);
  });

  /** Test mode only: subscribe without Google Play. Monthly starts a short free
   * trial (TEST_TRIAL_MINUTES), then "renews" every TEST_RENEW_MINUTES. */
  app.post('/me/subscription/test', async (req) => {
    if (!settings().TEST_MODE) throw notFound();
    const user = await currentUser(db, req);
    const { basePlanId } = parse(TestPurchaseIn, req.body);
    const current = await currentSubscription(db, user);
    if (current && isEntitled(current)) throw new HttpError(409, 'You already have Lucia Coach');
    const plan = planById(basePlanId)!;
    // One free trial per account, like Google Play.
    await startTestSubscription(db, user, basePlanId, plan.trial && !(await hadFreeTrial(db, user)));
    return statusOut(db, user);
  });

  // ----------------------------------------------------------------------------- RTDN

  /** Pub/Sub push requests carry a Google-signed OIDC token. Accept only tokens
   * for our audience, issued to our push service account. */
  const verifyPush = async (req: FastifyRequest) => {
    const s = settings();
    if (!(s.PLAY_RTDN_AUDIENCE && s.PLAY_RTDN_SERVICE_ACCOUNT)) throw new HttpError(503, 'RTDN not configured');
    const h = req.headers.authorization;
    if (!h?.startsWith('Bearer ')) throw new HttpError(401, 'Missing token');
    let claims;
    try {
      claims = await services.verifyPushToken(h.slice(7), s.PLAY_RTDN_AUDIENCE);
    } catch {
      throw new HttpError(401, 'Invalid token');
    }
    if (claims.email !== s.PLAY_RTDN_SERVICE_ACCOUNT || !claims.email_verified) throw new HttpError(403, 'Unexpected sender');
  };

  app.post('/billing/play/rtdn', async (req, reply) => {
    await verifyPush(req);
    let data: any; // eslint-disable-line @typescript-eslint/no-explicit-any
    try {
      const envelope = req.body as { message: { data: string } };
      data = JSON.parse(Buffer.from(envelope.message.data, 'base64').toString('utf8'));
    } catch {
      log.warn('RTDN: malformed push body');
      return reply.status(204).send(); // will never parse; don't make Pub/Sub retry it
    }
    if (data?.packageName !== settings().PLAY_PACKAGE_NAME) {
      log.warn('RTDN: notification for another package ignored');
      return reply.status(204).send();
    }
    const note = data.subscriptionNotification;
    if (!note?.purchaseToken) return reply.status(204).send(); // test notification, one-time product…
    let row;
    try {
      row = await syncFromPlay(db, play(), note.purchaseToken);
    } catch (e) {
      // 5xx makes Pub/Sub redeliver later.
      if (e instanceof PlayError) throw new HttpError(503, `Play unavailable (${e.status})`);
      throw e;
    }
    log.info({ type: note.notificationType, known: !!row }, 'RTDN');
    return reply.status(204).send();
  });
}
