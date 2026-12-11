/**
 * Razorpay Subscriptions client, for checkout on the web app (Google Play
 * Billing only works inside the Android app).
 *
 * Three API calls are needed:
 * - create(plan): a subscription the browser then authorises in Razorpay
 *   Checkout (UPI autopay mandate or card). With a free trial, `start_at` is set
 *   to the end of the trial, so the first charge happens only then.
 * - get(id): the subscription's current state. The server re-reads it on
 *   checkout and on every webhook; webhook bodies are never trusted on their own.
 * - cancel(id): stops renewals.
 *
 * Signatures (HMAC-SHA256, hex):
 * - checkout result: `payment_id|subscription_id` with the key secret;
 * - webhooks: the raw request body with the webhook secret.
 *
 * Tests pass a fake client through the app's services.
 */
import { createHmac } from 'node:crypto';

import { safeEqual } from '../auth/security';
import { settings } from '../config';

const API = 'https://api.razorpay.com/v1';

export class RazorpayNotConfigured extends Error {}

/** Razorpay API call failed. `status` is the HTTP status (0 = network). */
export class RazorpayError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(`${status}: ${message}`);
  }
}

/** The fields of a Razorpay subscription entity the server uses (times are Unix seconds). */
export type RazorpaySubscription = {
  id: string;
  plan_id: string;
  status: 'created' | 'authenticated' | 'active' | 'pending' | 'halted' | 'cancelled' | 'completed' | 'expired' | 'paused';
  start_at: number | null;
  current_start: number | null;
  current_end: number | null;
  charge_at: number | null;
  ended_at: number | null;
  notes?: Record<string, string> | unknown[];
};

export type CreateSubscription = {
  planId: string;
  /** Number of billing cycles before the subscription ends on its own. */
  totalCount: number;
  /** First charge (Unix seconds). Omitted = charge on authorisation. */
  startAt?: number;
  /** The customer must authorise before this (Unix seconds). */
  expireBy: number;
  notes: Record<string, string>;
};

export interface RazorpayClient {
  create(args: CreateSubscription): Promise<RazorpaySubscription>;
  get(id: string): Promise<RazorpaySubscription>;
  cancel(id: string, atCycleEnd: boolean): Promise<RazorpaySubscription>;
}

export class HttpRazorpayClient implements RazorpayClient {
  private readonly auth: string;

  constructor() {
    const s = settings();
    if (!(s.RAZORPAY_KEY_ID && s.RAZORPAY_KEY_SECRET)) throw new RazorpayNotConfigured('Razorpay keys are not set');
    this.auth = 'Basic ' + Buffer.from(`${s.RAZORPAY_KEY_ID}:${s.RAZORPAY_KEY_SECRET}`).toString('base64');
  }

  private async call(method: 'GET' | 'POST', path: string, body?: unknown): Promise<RazorpaySubscription> {
    let res: Response;
    try {
      res = await fetch(`${API}${path}`, {
        method,
        headers: { Authorization: this.auth, 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(20_000),
      });
    } catch (e) {
      throw new RazorpayError(0, String((e as Error)?.message ?? e).slice(0, 300));
    }
    const text = await res.text();
    if (!res.ok) {
      let msg = text;
      try {
        msg = JSON.parse(text)?.error?.description ?? text;
      } catch {
        // Not JSON.
      }
      throw new RazorpayError(res.status, String(msg).slice(0, 300));
    }
    return JSON.parse(text) as RazorpaySubscription;
  }

  create(a: CreateSubscription) {
    return this.call('POST', '/subscriptions', {
      plan_id: a.planId,
      total_count: a.totalCount,
      quantity: 1,
      customer_notify: true,
      ...(a.startAt ? { start_at: a.startAt } : {}),
      expire_by: a.expireBy,
      notes: a.notes,
    });
  }

  get(id: string) {
    return this.call('GET', `/subscriptions/${encodeURIComponent(id)}`);
  }

  cancel(id: string, atCycleEnd: boolean) {
    return this.call('POST', `/subscriptions/${encodeURIComponent(id)}/cancel`, { cancel_at_cycle_end: atCycleEnd });
  }
}

let client: RazorpayClient | undefined;

/** The real client, created on first use. Throws RazorpayNotConfigured without keys. */
export function razorpay(): RazorpayClient {
  client ??= new HttpRazorpayClient();
  return client;
}

const hmac = (data: string, secret: string) => createHmac('sha256', secret).update(data).digest('hex');

/** The signature Razorpay Checkout returns after the customer authorises a subscription. */
export function checkoutSignatureValid(paymentId: string, subscriptionId: string, signature: string, keySecret: string): boolean {
  return safeEqual(hmac(`${paymentId}|${subscriptionId}`, keySecret), signature);
}

/** The X-Razorpay-Signature header of a webhook, computed over the raw body. */
export function webhookSignatureValid(rawBody: string, signature: string, webhookSecret: string): boolean {
  return safeEqual(hmac(rawBody, webhookSecret), signature);
}

/** Exposed for tests: sign like Razorpay does. */
export const signForTest = hmac;
