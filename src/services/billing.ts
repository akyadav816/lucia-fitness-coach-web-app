/**
 * "Lucia Coach" on the web: Razorpay Subscriptions (UPI autopay, cards).
 *
 * - The server creates the subscription (with the free trial, the first charge
 *   is at the trial's end) and decides who has the coach.
 * - Razorpay Checkout runs in Razorpay's own window; card and UPI details never
 *   touch this site or our server.
 * - After checkout the result is sent to the server, which checks Razorpay's
 *   signature and re-reads the subscription. If the tab closes first, Razorpay's
 *   webhook activates it anyway.
 * - A subscription bought in the Android app (Google Play) works here too, and
 *   is managed (cancelled) the same way, through the server.
 * - Test mode: the server's fake billing instead of Razorpay.
 */
import { COACH_NAME } from '../theme';
import { analytics } from './analytics';
import { ApiError, type ApiClient, type SubscriptionStatus, type WebCheckout, type WebCheckoutResult } from './api';

const CHECKOUT_JS = 'https://checkout.razorpay.com/v1/checkout.js';

type RazorpayOptions = {
  key: string;
  subscription_id: string;
  name: string;
  description: string;
  theme: { color: string };
  prefill?: { contact?: string };
  handler: (r: WebCheckoutResult) => void;
  modal: { ondismiss: () => void; confirm_close?: boolean };
};
type RazorpayInstance = { open(): void; on(event: 'payment.failed', fn: (e: unknown) => void): void };
type RazorpayCtor = new (o: RazorpayOptions) => RazorpayInstance;

/** Loads Razorpay Checkout once, when the user first chooses a plan. */
export type CheckoutLoader = () => Promise<RazorpayCtor>;

let loading: Promise<RazorpayCtor> | null = null;
export const loadRazorpay: CheckoutLoader = () => {
  loading ??= new Promise<RazorpayCtor>((resolve, reject) => {
    const w = window as unknown as { Razorpay?: RazorpayCtor };
    if (w.Razorpay) return resolve(w.Razorpay);
    const s = document.createElement('script');
    s.src = CHECKOUT_JS;
    s.async = true;
    s.onload = () => (w.Razorpay ? resolve(w.Razorpay) : reject(new Error('Razorpay unavailable')));
    s.onerror = () => reject(new Error('Razorpay unavailable'));
    document.head.appendChild(s);
  }).catch((e) => {
    loading = null; // allow a retry
    throw e;
  });
  return loading;
};

export const PLAN_LABEL: Record<string, string> = { monthly: 'Monthly', quarterly: '3 months', yearly: '12 months' };

export class Billing {
  status: SubscriptionStatus | null = null;
  busy = false;
  /** Last user-facing message (error or "confirming"). */
  message: string | null = null;
  /** Phone number to prefill in checkout. */
  phone: string | null = null;

  revision = 0;
  private listeners = new Set<() => void>();

  constructor(
    private readonly api: ApiClient,
    private readonly loadCheckout: CheckoutLoader = loadRazorpay,
  ) {}

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };
  private notify() {
    this.revision++;
    for (const fn of this.listeners) fn();
  }

  get isCoach() {
    return this.status?.tier === 'coach';
  }

  /** Load the status from the server. Call when signed in. */
  async refresh(): Promise<void> {
    try {
      this.status = await this.api.getSubscription();
    } catch {
      // Shown as "loading" until the next refresh.
    }
    this.notify();
  }

  private start(): void {
    this.message = null;
    this.busy = true;
    this.notify();
  }

  private stop(message: string | null = null): void {
    this.busy = false;
    this.message = message;
    this.notify();
  }

  /** Razorpay checkout for a plan (monthly includes the free trial if the account never had one). */
  async buy(basePlanId: string): Promise<void> {
    if (this.busy) return;
    this.start();
    let order: WebCheckout;
    let Razorpay: RazorpayCtor;
    try {
      [order, Razorpay] = await Promise.all([this.api.startWebCheckout(basePlanId), this.loadCheckout()]);
    } catch (e) {
      this.stop(e instanceof ApiError ? e.message : "Couldn't open the payment window. Please check your connection and try again.");
      return;
    }
    analytics.track('purchase_started', { plan: basePlanId, trial: order.trialDays > 0, web: true });
    await new Promise<void>((done) => {
      const rzp = new Razorpay({
        key: order.keyId,
        subscription_id: order.subscriptionId,
        name: `${COACH_NAME} Coach`,
        description:
          order.trialDays > 0
            ? `${order.trialDays}-day free trial, then ₹${order.priceInr}/month`
            : `${PLAN_LABEL[basePlanId] ?? basePlanId}: ₹${order.priceInr}`,
        theme: { color: '#E8613C' },
        prefill: this.phone ? { contact: this.phone } : undefined,
        handler: (result) => {
          void this.confirm(result).finally(done);
        },
        modal: {
          confirm_close: true,
          ondismiss: () => {
            this.stop();
            done();
          },
        },
      });
      rzp.on('payment.failed', () => {
        this.message = "The payment didn't go through. You haven't been charged.";
        this.notify();
      });
      rzp.open();
    });
  }

  private async confirm(result: WebCheckoutResult): Promise<void> {
    try {
      this.status = await this.api.verifyWebCheckout(result);
      analytics.track(this.status.inTrial ? 'trial_started' : 'subscribed', { plan: this.status.plan ?? '?', web: true });
      this.stop();
    } catch (e) {
      this.stop(
        e instanceof ApiError && e.status !== 502 && !e.isNetwork
          ? e.message
          : "Payment received. We're confirming it with Razorpay; this can take a minute.",
      );
    }
  }

  /** Test mode: subscribe through the server, no real payment. */
  async buyTest(basePlanId: string): Promise<void> {
    if (this.busy) return;
    this.start();
    try {
      this.status = await this.api.startTestSubscription(basePlanId);
      analytics.track(this.status.inTrial ? 'trial_started' : 'subscribed', { plan: basePlanId, test: true });
      this.stop();
    } catch (e) {
      this.stop(e instanceof ApiError ? e.message : 'Something went wrong.');
    }
  }

  /** One-click cancel (after the user confirms in a dialog). */
  async cancel(): Promise<boolean> {
    this.start();
    try {
      this.status = await this.api.cancelSubscription();
      analytics.track('subscription_cancelled', { inTrial: this.status.inTrial });
      this.stop();
      return true;
    } catch (e) {
      this.stop(e instanceof ApiError ? e.message : 'Something went wrong.');
      return false;
    }
  }

  signedOut(): void {
    this.status = null;
    this.message = null;
    this.busy = false;
    this.notify();
  }
}
