/**
 * Lucia Coach on the web: Razorpay Subscriptions.
 *
 * Checkout flow:
 * 1. Web app: POST /me/subscription/razorpay {basePlanId}. The server creates a
 *    Razorpay subscription (with the free trial: first charge at the trial's
 *    end) and stores it as a started checkout, which gives no access yet.
 * 2. The browser opens Razorpay Checkout with the returned key and
 *    subscription ID; the user sets up UPI autopay or a card.
 * 3. Web app: POST /me/subscription/razorpay/verify with Checkout's result. The
 *    server checks the signature, re-reads the subscription from Razorpay and
 *    stores its state; from now on it counts like a Play subscription.
 * 4. Razorpay sends every later change (charged, payment failed, cancelled,
 *    completed) to POST /billing/razorpay/webhook. The signature is checked
 *    over the raw body, then the subscription is re-read from Razorpay.
 *
 * If the browser closes between paying and step 3, the webhook still
 * activates the subscription, because the row was stored in step 1.
 */
import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';

import { currentUser } from '../auth/security';
import {
  RazorpayError,
  RazorpayNotConfigured,
  checkoutSignatureValid,
  webhookSignatureValid,
  type RazorpayClient,
} from '../billing/razorpay';
import {
  CHECKOUT_STARTED,
  WEB_TRIAL_OFFER_ID,
  accountTag,
  currentSubscription,
  hadFreeTrial,
  isEntitled,
  planById,
  razorpayToken,
  syncFromRazorpay,
} from '../billing/service';
import { settings } from '../config';
import type { AppContext } from '../context';
import { subscriptions } from '../db/schema';
import { HttpError, notFound, parse } from '../http/errors';
import { statusOut } from './billing';

const StartIn = z.strictObject({ basePlanId: z.enum(['monthly', 'quarterly', 'yearly']) });
const VerifyIn = z.strictObject({
  razorpay_payment_id: z.string().min(5).max(64),
  razorpay_subscription_id: z.string().min(5).max(64),
  razorpay_signature: z.string().regex(/^[0-9a-f]{64}$/),
});

/** Billing cycles before a subscription ends on its own (about ten years). */
const TOTAL_COUNT: Record<string, number> = { monthly: 120, quarterly: 40, yearly: 10 };

function planIdFor(basePlanId: string): string | undefined {
  const s = settings();
  return { monthly: s.RAZORPAY_PLAN_MONTHLY, quarterly: s.RAZORPAY_PLAN_QUARTERLY, yearly: s.RAZORPAY_PLAN_YEARLY }[basePlanId];
}

export function webBillingRoutes(app: FastifyInstance, { db, services, log }: AppContext): void {
  const rp = (): RazorpayClient => {
    try {
      return services.razorpay();
    } catch (e) {
      if (e instanceof RazorpayNotConfigured) throw new HttpError(503, "Web subscriptions aren't available yet. Please subscribe in the Android app.");
      throw e;
    }
  };

  /** Start a web checkout. Returns what Razorpay Checkout needs in the browser. */
  app.post('/me/subscription/razorpay', async (req) => {
    const user = await currentUser(db, req);
    const { basePlanId } = parse(StartIn, req.body);
    const client = rp();
    const s = settings();
    const planId = planIdFor(basePlanId);
    if (!planId) throw new HttpError(422, 'This plan is not available on the web yet.');
    const current = await currentSubscription(db, user);
    if (current && isEntitled(current)) throw new HttpError(409, 'You already have Lucia Coach');

    const plan = planById(basePlanId)!;
    const trial = plan.trial && !(await hadFreeTrial(db, user));
    const now = Math.floor(Date.now() / 1000);
    const startAt = trial ? now + s.TRIAL_DAYS * 86_400 : undefined;
    let sub;
    try {
      sub = await client.create({
        planId,
        totalCount: TOTAL_COUNT[basePlanId],
        startAt,
        expireBy: now + 2 * 3600,
        notes: { account: accountTag(user.id), user_id: user.id, base_plan: basePlanId },
      });
    } catch (e) {
      if (e instanceof RazorpayError) throw new HttpError(502, "Couldn't reach Razorpay. Please try again.");
      throw e;
    }
    await db.insert(subscriptions).values({
      userId: user.id,
      purchaseToken: razorpayToken(sub.id),
      productId: s.PLAY_SUBSCRIPTION_ID,
      basePlanId,
      offerId: trial ? WEB_TRIAL_OFFER_ID : null,
      state: CHECKOUT_STARTED,
      inTrial: trial,
      autoRenewing: false,
    });
    return {
      keyId: s.RAZORPAY_KEY_ID,
      subscriptionId: sub.id,
      basePlanId,
      priceInr: plan.priceInr,
      trialDays: trial ? s.TRIAL_DAYS : 0,
      firstChargeAt: new Date((startAt ?? now) * 1000).toISOString(),
    };
  });

  /** Checkout finished in the browser: check Razorpay's signature, then store the subscription. */
  app.post('/me/subscription/razorpay/verify', async (req) => {
    const user = await currentUser(db, req);
    const body = parse(VerifyIn, req.body);
    const client = rp();
    const [row] = await db
      .select()
      .from(subscriptions)
      .where(eq(subscriptions.purchaseToken, razorpayToken(body.razorpay_subscription_id)))
      .limit(1);
    if (!row || row.userId !== user.id) throw notFound('Unknown subscription');
    if (!checkoutSignatureValid(body.razorpay_payment_id, body.razorpay_subscription_id, body.razorpay_signature, settings().RAZORPAY_KEY_SECRET!)) {
      throw new HttpError(400, "We couldn't verify this payment. If you were charged, it will be refunded automatically.");
    }
    try {
      await syncFromRazorpay(db, await client.get(body.razorpay_subscription_id));
    } catch (e) {
      if (e instanceof RazorpayError) throw new HttpError(502, "Payment received. We're confirming it with Razorpay; this can take a minute.");
      throw e;
    }
    return statusOut(db, user);
  });

  // Webhooks need the exact bytes Razorpay signed, so this scope keeps JSON bodies as strings.
  void app.register(async (scope) => {
    scope.addContentTypeParser('application/json', { parseAs: 'string' }, (_req, body, done) => done(null, body));

    scope.post('/billing/razorpay/webhook', async (req, reply) => {
      const secret = settings().RAZORPAY_WEBHOOK_SECRET;
      if (!secret) throw new HttpError(503, 'Webhook not configured');
      const raw = typeof req.body === 'string' ? req.body : '';
      const sig = req.headers['x-razorpay-signature'];
      if (typeof sig !== 'string' || !webhookSignatureValid(raw, sig, secret)) throw new HttpError(401, 'Invalid signature');

      let id: string | undefined;
      let event = '';
      try {
        const data = JSON.parse(raw);
        event = String(data?.event ?? '');
        id = data?.payload?.subscription?.entity?.id;
      } catch {
        return reply.status(200).send(); // signed but unparseable: retrying won't help
      }
      if (!event.startsWith('subscription.') || typeof id !== 'string') return reply.status(200).send();
      const [known] = await db
        .select({ id: subscriptions.id })
        .from(subscriptions)
        .where(eq(subscriptions.purchaseToken, razorpayToken(id)))
        .limit(1);
      if (!known) {
        log.warn({ event }, 'Razorpay webhook for an unknown subscription ignored');
        return reply.status(200).send();
      }
      try {
        await syncFromRazorpay(db, await rp().get(id)); // re-read; the body is only a hint
      } catch (e) {
        if (e instanceof RazorpayError) throw new HttpError(503, `Razorpay unavailable (${e.status})`); // retried
        throw e;
      }
      log.info({ event }, 'Razorpay webhook');
      return reply.status(200).send();
    });
  });
}
