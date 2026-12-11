/**
 * Subscription logic: the plan catalogue, syncing purchases from Play, and
 * deciding whether a user has the full coach ("Lucia Coach") right now.
 *
 * Rules that keep billing honest:
 * - Prices and the trial length are shown before anything is bought
 *   (GET /billing/plans, also used before sign-in).
 * - During a free trial the app knows exactly when the first charge happens
 *   and how much it is, and schedules a reminder 24 hours before it.
 * - Cancelling is one call (POST /me/subscription/cancel). Access continues to
 *   the end of the trial or paid period; nothing is charged after that.
 */
import { createHmac } from 'node:crypto';

import { and, eq } from 'drizzle-orm';

import { safeEqual } from '../auth/security';
import { settings } from '../config';
import type { Db } from '../db/client';
import { subscriptions, type Subscription, type User } from '../db/schema';
import { HttpError } from '../http/errors';
import { advanceTestSubscription } from '../testmode';
import { parsePlayTime, type PlayClient } from './play';
import type { RazorpaySubscription } from './razorpay';

export type PlanOption = { basePlanId: string; months: number; priceInr: number; label: string; trial: boolean };

// Must match the base plans set up in Play Console for product `lucia_coach`.
// The app shows Play's own localized price at checkout; these are for display
// before sign-in and for the trial reminder text.
export const PLANS: PlanOption[] = [
  { basePlanId: 'monthly', months: 1, priceInr: 499, label: 'Monthly', trial: true },
  { basePlanId: 'quarterly', months: 3, priceInr: 1199, label: '3 months (save 20%)', trial: false },
  { basePlanId: 'yearly', months: 12, priceInr: 3999, label: '12 months (save 33%)', trial: false },
];
export const planById = (id: string | null | undefined) => PLANS.find((p) => p.basePlanId === id);

export const ENTITLED_STATES = new Set(['ACTIVE', 'IN_GRACE_PERIOD']);

/**
 * Opaque per-user tag the app passes to Play as obfuscatedAccountId. Play
 * returns it with the purchase, so the server can check that a purchase token
 * really belongs to the account submitting it. Not reversible.
 */
export function accountTag(userId: string): string {
  return createHmac('sha256', settings().JWT_SECRET).update(`play-account:${userId}`).digest('hex').slice(0, 40);
}

export class PurchaseRejected extends Error {
  constructor(
    public readonly status: number,
    public readonly detail: string,
  ) {
    super(detail);
  }
}

/**
 * Fetch a purchase from Play and store its current state.
 *
 * With `user` (the app submitting a purchase): checks the product and account
 * tag, binds the token to that user and acknowledges it. Without `user` (a Play
 * notification): only updates a purchase we already know.
 */
export async function syncFromPlay(db: Db, play: PlayClient, token: string, user?: User): Promise<Subscription | null> {
  const s = settings();
  const data = await play.get(token);
  const item = ((data.lineItems as any[]) ?? []).find((i) => i?.productId === s.PLAY_SUBSCRIPTION_ID);
  let [row] = await db.select().from(subscriptions).where(eq(subscriptions.purchaseToken, token)).limit(1);

  if (user) {
    if (!item) throw new PurchaseRejected(422, 'Not a Lucia Coach subscription');
    const tag = data.externalAccountIdentifiers?.obfuscatedExternalAccountId;
    if (tag != null && !safeEqual(String(tag), accountTag(user.id))) {
      throw new PurchaseRejected(409, 'This purchase belongs to another account');
    }
    if (row && row.userId !== user.id) throw new PurchaseRejected(409, 'This purchase belongs to another account');
  } else if (!row || !item) {
    return null; // not ours yet; the app submits it after purchase
  }

  const offer = item.offerDetails ?? {};
  const start = parsePlayTime(data.startTime);
  const expiry = parsePlayTime(item.expiryTime);
  const phase = item.offerPhase;
  const trialOffer = s.PLAY_TRIAL_OFFER_IDS.includes(offer.offerId);
  const firstPeriod = !!(start && expiry && expiry.getTime() - start.getTime() <= (s.TRIAL_DAYS + 1) * 86_400_000);
  const linked: string | undefined = data.linkedPurchaseToken;
  const values = {
    basePlanId: offer.basePlanId ?? null,
    offerId: offer.offerId ?? null,
    state: String(data.subscriptionState ?? 'SUBSCRIPTION_STATE_UNSPECIFIED').replace(/^SUBSCRIPTION_STATE_/, ''),
    inTrial: phase ? 'freeTrial' in phase : trialOffer && firstPeriod,
    autoRenewing: !!item.autoRenewingPlan?.autoRenewEnabled,
    startedAt: start,
    expiresAt: expiry,
    testPurchase: 'testPurchase' in data,
    acknowledged: data.acknowledgementState === 'ACKNOWLEDGEMENT_STATE_ACKNOWLEDGED',
  };

  if (!row) {
    [row] = await db
      .insert(subscriptions)
      .values({ userId: user!.id, purchaseToken: token, productId: item.productId, ...values })
      .returning();
  } else {
    [row] = await db.update(subscriptions).set(values).where(eq(subscriptions.id, row.id)).returning();
  }

  if (linked) {
    await db
      .update(subscriptions)
      .set({ superseded: true })
      .where(and(eq(subscriptions.purchaseToken, linked), eq(subscriptions.userId, row.userId)));
  }

  if (user && !row.acknowledged && ENTITLED_STATES.has(row.state)) {
    await play.acknowledge(row.productId, token);
    [row] = await db.update(subscriptions).set({ acknowledged: true }).where(eq(subscriptions.id, row.id)).returning();
  }
  return row;
}

// ----------------------------------------------------------------------------- Razorpay (web)

/** Razorpay subscriptions are stored with this prefix on their ID, so one table
 * (and one unique token column) holds Play, Razorpay and test purchases. */
export const RAZORPAY_TOKEN_PREFIX = 'razorpay:';
export const isRazorpayToken = (token: string) => token.startsWith(RAZORPAY_TOKEN_PREFIX);
export const razorpayToken = (subscriptionId: string) => `${RAZORPAY_TOKEN_PREFIX}${subscriptionId}`;
export const razorpayIdOf = (token: string) => token.slice(RAZORPAY_TOKEN_PREFIX.length);

/** Offer ID recorded for a web free trial (one free trial per account, across stores). */
export const WEB_TRIAL_OFFER_ID = 'web-free-trial';

/** A web checkout that was opened but not (yet) authorised; never gives access. */
export const CHECKOUT_STARTED = 'CREATED';

const RAZORPAY_STATE: Record<RazorpaySubscription['status'], string> = {
  created: CHECKOUT_STARTED,
  authenticated: 'ACTIVE', // mandate set up; first charge at start_at (the free trial's end)
  active: 'ACTIVE',
  pending: 'IN_GRACE_PERIOD', // a renewal charge failed and is being retried
  halted: 'ON_HOLD', // retries exhausted
  paused: 'PAUSED',
  cancelled: 'CANCELED',
  completed: 'EXPIRED',
  expired: 'EXPIRED',
};

const fromUnix = (t: number | null | undefined) => (t ? new Date(t * 1000) : null);

/**
 * Store the current state of a Razorpay subscription we created (row exists
 * from checkout start). Returns the updated row, or null for an unknown ID.
 *
 * A cancellation requested here stays cancelled even while Razorpay still says
 * "active" until the cycle ends: auto-renew never switches back on.
 */
export async function syncFromRazorpay(db: Db, sub: RazorpaySubscription): Promise<Subscription | null> {
  const [row] = await db.select().from(subscriptions).where(eq(subscriptions.purchaseToken, razorpayToken(sub.id))).limit(1);
  if (!row) return null;
  const now = new Date();
  const startAt = fromUnix(sub.start_at);
  const renewing = ['authenticated', 'active', 'pending'].includes(sub.status);
  // A row that was cancelled by the user (autoRenewing false after checkout) stays cancelled.
  const userCancelled = row.state !== CHECKOUT_STARTED && !row.autoRenewing;
  const autoRenewing = renewing && !userCancelled;
  let state = RAZORPAY_STATE[sub.status] ?? 'EXPIRED';
  if (userCancelled && state === 'ACTIVE') state = 'CANCELED';
  const trialing = sub.status === 'authenticated' && !!startAt && startAt > now;
  const expiresAt =
    sub.status === 'authenticated' ? startAt : (fromUnix(sub.current_end) ?? row.expiresAt ?? startAt);
  const [updated] = await db
    .update(subscriptions)
    .set({
      state,
      inTrial: trialing || (state === 'CANCELED' && row.inTrial && !sub.current_end),
      autoRenewing,
      startedAt: row.startedAt ?? (state === CHECKOUT_STARTED ? null : now),
      expiresAt,
      acknowledged: state !== CHECKOUT_STARTED,
    })
    .where(eq(subscriptions.id, row.id))
    .returning();
  return updated;
}

/** Whether the account has ever had a free trial, in any store (or test mode). */
export async function hadFreeTrial(db: Db, user: User): Promise<boolean> {
  const rows = await db
    .select({ offerId: subscriptions.offerId, state: subscriptions.state })
    .from(subscriptions)
    .where(eq(subscriptions.userId, user.id));
  return rows.some((r) => r.offerId !== null && r.state !== CHECKOUT_STARTED);
}

export function isEntitled(sub: Subscription, now: Date = new Date()): boolean {
  if (sub.superseded) return false;
  if (ENTITLED_STATES.has(sub.state)) return true;
  // Cancelled but already paid for (or still in trial): access until expiry.
  return sub.state === 'CANCELED' && !!sub.expiresAt && sub.expiresAt > now;
}

export async function currentSubscription(db: Db, user: User): Promise<Subscription | null> {
  let subs = await db
    .select()
    .from(subscriptions)
    .where(and(eq(subscriptions.userId, user.id), eq(subscriptions.superseded, false)));
  subs = subs.filter((x) => x.state !== CHECKOUT_STARTED); // abandoned web checkouts
  if (!subs.length) return null;
  if (settings().TEST_MODE) subs = await Promise.all(subs.map((x) => advanceTestSubscription(db, x)));
  const key = (x: Subscription) => [isEntitled(x) ? 1 : 0, x.expiresAt?.getTime() ?? 0] as const;
  return subs.reduce((best, x) => {
    const [a, b] = key(x);
    const [c, d] = key(best);
    return a > c || (a === c && b > d) ? x : best;
  });
}

export async function hasCoach(db: Db, user: User): Promise<boolean> {
  if (!settings().PAYWALL_ENABLED) return true;
  const sub = await currentSubscription(db, user);
  return !!sub && isEntitled(sub);
}

/** For features that need Lucia Coach (daily calls, chat). */
export async function requireCoach(db: Db, user: User): Promise<void> {
  if (!(await hasCoach(db, user))) {
    throw new HttpError(
      402,
      `This is part of Lucia Coach. Start your free ${settings().TRIAL_DAYS}-day trial to talk to Lucia every day.`,
    );
  }
}
