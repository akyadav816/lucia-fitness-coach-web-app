/** Short, honest subscription wording shared by Settings and the subscription screen. */
import { COACH_NAME, PRICE_MONTHLY } from '../theme';
import type { SubscriptionStatus } from './api';
import { hasSubscription } from './api';

export const fmtDate = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '';

/** Date and time, for charges: "6 Dec 2026, 7:04 pm". */
export const fmtDateTime = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true })
    : '';

export const PLAN_NAMES: Record<string, string> = { monthly: 'Monthly', quarterly: '3 months', yearly: '12 months' };

/** One line for Settings. */
export function subscriptionSummary(s: SubscriptionStatus | null): string {
  const free = `Free plan · ${COACH_NAME} Coach is ₹${PRICE_MONTHLY}/month`;
  if (!s) return free;
  if (!s.paywallEnabled && !hasSubscription(s)) return 'Preview: everything is free for now';
  switch (s.status) {
    case 'trial':
      return s.autoRenewing
        ? `Free trial · first charge ₹${s.nextChargeInr ?? PRICE_MONTHLY} on ${fmtDateTime(s.nextChargeAt)}`
        : `Free trial · ends ${fmtDateTime(s.accessUntil)}, no charge`;
    case 'active':
      return s.autoRenewing ? `${COACH_NAME} Coach · renews ${fmtDate(s.nextChargeAt)}` : `${COACH_NAME} Coach · active`;
    case 'canceled':
      return `Cancelled · access until ${fmtDateTime(s.accessUntil)}, no further charges`;
    case 'grace':
    case 'on_hold':
      return 'Payment problem · update your payment method';
    case 'pending':
      return 'Payment pending';
    case 'paused':
      return 'Paused';
    default:
      return free;
  }
}
