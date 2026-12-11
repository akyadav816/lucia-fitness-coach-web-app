/** Wording for the end of a free trial (Today banner, subscription screen). */
import { COACH_NAME, PRICE_MONTHLY } from '../theme';
import type { SubscriptionStatus } from './api';

const fmt = (d: Date) =>
  d.toLocaleString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

export function trialReminderText(s: SubscriptionStatus): string {
  return (
    `Your free trial of ${COACH_NAME} Coach ends on ${fmt(new Date(s.nextChargeAt!))}. ` +
    `₹${s.nextChargeInr ?? PRICE_MONTHLY} will be charged then unless you cancel. Cancelling takes one click.`
  );
}

export function trialEndsTitle(charge: Date, from: Date = new Date()): string {
  const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((day(charge) - day(from)) / 86_400_000);
  if (days <= 0) return 'Your free trial ends today';
  if (days === 1) return 'Your free trial ends tomorrow';
  return 'Your free trial ends soon';
}
