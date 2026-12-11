/**
 * Lucia Coach: what you get, the exact price and trial terms before buying,
 * and once subscribed, the next charge and a one-click cancel.
 *
 * Plans are bought through Razorpay (UPI autopay or card); the server creates
 * and verifies every subscription.
 */
import { Check, Clock, FlaskConical } from 'lucide-react';
import { useEffect, useState } from 'react';

import { ask } from '../components/dialogs';
import { Screen } from '../components/layout';
import { Button, Card, InfoCard, Loading, T } from '../components/ui';
import { analytics } from '../services/analytics';
import { hasSubscription, type PlanInfo, type SubscriptionStatus } from '../services/api';
import { PLAN_LABEL, type Billing } from '../services/billing';
import { PLAN_NAMES, fmtDateTime } from '../services/subscriptionText';
import { billing as billingState, coach, useBilling } from '../state/hooks';
import { COACH_NAME, PRICE_MONTHLY } from '../theme';

const inr = (n: number) => `₹${n.toLocaleString('en-IN')}`;

export default function Subscription() {
  const b = useBilling();
  const s = b.status;
  const [plans, setPlans] = useState<PlanInfo[] | null>(null);

  useEffect(() => {
    if (!billingState.status || !hasSubscription(billingState.status)) analytics.track('paywall_shown', { from: 'subscription' });
    void billingState.refresh();
    coach.api.getPlans().then(
      (p) => setPlans(p.plans),
      () => setPlans([]),
    );
  }, []);

  const cancel = async () => {
    if (!s) return;
    const until = s.accessUntil ? fmtDateTime(s.accessUntil) : 'the end of this period';
    const r = await ask(
      s.inTrial ? 'Cancel your free trial?' : `Cancel ${COACH_NAME} Coach?`,
      s.inTrial
        ? `You won't be charged. You keep ${COACH_NAME} Coach until ${until}.`
        : `You won't be charged again. You keep ${COACH_NAME} Coach until ${until}.`,
      [
        { text: 'Keep it', value: 'keep', kind: 'text' },
        { text: s.inTrial ? 'Yes, cancel trial' : 'Yes, cancel subscription', value: 'cancel' },
      ],
    );
    if (r === 'cancel' && (await b.cancel())) await ask('Cancelled', `No more charges. Access until ${until}.`);
  };

  return (
    <Screen
      title={`${COACH_NAME} Coach`}
      subtitle={s && hasSubscription(s) ? 'Your subscription' : 'Daily calls and chat with your coach'}
      back
      width="wide"
    >
      {!s ? (
        <Loading />
      ) : (
        <>
          {hasSubscription(s) ? <StatusCard s={s} /> : <Pitch s={s} />}
          {b.message && (
            <T v="body-medium" color="var(--error)" className="mt-m">
              <span role="alert">{b.message}</span>
            </T>
          )}
          <div style={{ height: 16 }} />
          {!hasSubscription(s) && <Plans b={b} s={s} plans={plans} />}
          {s.canCancel && (
            <Button
              kind="outlined"
              label={s.inTrial ? 'Cancel free trial' : 'Cancel subscription'}
              onClick={b.busy ? undefined : () => void cancel()}
            />
          )}
          <T v="small" className="mt-l" style={{ maxWidth: 760 }}>
            Payments are handled by Razorpay (UPI autopay or card); card and UPI details never reach us. Prices include GST. Cancel anytime
            in one click here; you keep access until the end of the period you paid for, and you're never charged again.
          </T>
        </>
      )}
    </Screen>
  );
}

function Plans({ b, s, plans }: { b: Billing; s: SubscriptionStatus; plans: PlanInfo[] | null }) {
  if (s.testBilling) {
    // Test mode: no real payment; the server fakes the subscription.
    const test: [string, string, string, string, boolean][] = [
      ['monthly', 'Monthly', '₹499', '/month', true],
      ['quarterly', '3 months', '₹1,199', '₹400/month', false],
      ['yearly', '12 months', '₹3,999', '₹333/month', false],
    ];
    return (
      <>
        <InfoCard
          icon={FlaskConical}
          tone="warn"
          title="Test mode: no real payment"
          text={'The free trial lasts a few minutes, then it "renews" every 30 minutes so you can see the reminder, the charge and cancel.'}
          className="mb-m"
        />
        <div className="plan-grid mb-l">
          {test.map(([id, label, price, per, trial]) => (
            <PlanCard
              key={id}
              title={label}
              price={price}
              per={trial ? per : undefined}
              subtitle={trial ? 'Free trial first, then monthly. Test payment only.' : `${per}. Test payment only.`}
              action={trial ? 'Start free trial' : `Choose ${label.toLowerCase()}`}
              featured={trial}
              badge={trial ? 'Free trial' : undefined}
              busy={b.busy}
              onClick={() => void b.buyTest(id)}
            />
          ))}
        </div>
      </>
    );
  }
  if (!s.webBilling) {
    return (
      <InfoCard
        icon={Clock}
        tone="calm"
        title="Checkout opens soon"
        text={`Subscriptions to ${COACH_NAME} Coach aren't open yet. Everything free keeps working in the meantime.`}
        className="mb-m"
      />
    );
  }
  if (!plans) return <Loading />;
  return (
    <div className="plan-grid mb-l">
      {plans.map((p) => (
        <PlanCard
          key={p.basePlanId}
          title={p.label}
          price={inr(p.priceInr)}
          per={p.months === 1 ? '/month' : undefined}
          featured={p.freeTrialDays > 0}
          badge={p.freeTrialDays > 0 ? `${p.freeTrialDays} days free` : undefined}
          subtitle={
            p.freeTrialDays > 0
              ? `Free for ${p.freeTrialDays} days (first trial only), then ${inr(p.priceInr)}/month. No charge today.`
              : `${inr(p.priceInr)} every ${p.months === 12 ? 'year' : `${p.months} months`} (${inr(p.perMonthInr)}/month)`
          }
          action={p.freeTrialDays > 0 ? 'Start free trial' : `Choose ${PLAN_LABEL[p.basePlanId] ?? ''}`.trim()}
          busy={b.busy}
          onClick={() => void b.buy(p.basePlanId)}
        />
      ))}
    </div>
  );
}

function PlanCard({
  title,
  price,
  per,
  subtitle,
  action,
  busy,
  featured,
  badge,
  onClick,
}: {
  title: string;
  price: string;
  per?: string;
  subtitle: string;
  action: string;
  busy: boolean;
  featured?: boolean;
  badge?: string;
  onClick: () => void;
}) {
  return (
    <div className={`price-card${featured ? ' featured' : ''}`}>
      {badge && <span className="price-badge">{badge}</span>}
      <T v="title-medium" as="h3">
        {title}
      </T>
      <T v="headline" as="p" className="mt-s">
        {price}
        {per && (
          <T v="body-medium" as="span" muted>
            {' '}
            {per}
          </T>
        )}
      </T>
      <T v="small" className="mt-xs mb-m">
        {subtitle}
      </T>
      <Button kind={featured ? 'filled' : 'outlined'} label={action} busy={busy} onClick={onClick} block />
    </div>
  );
}

function Pitch({ s }: { s: SubscriptionStatus }) {
  return (
    <Card>
      <div className="pad">
        <T v="title" as="h2">
          Talk to {COACH_NAME} every day
        </T>
        <ul className="pitch-list">
          {[
            `Daily check-in call with ${COACH_NAME}`,
            '24/7 chat that remembers your plan',
            `${COACH_NAME} updates your plan notes when life changes`,
            `Talk it through with ${COACH_NAME} when you slip, travel or fall ill`,
          ].map((line) => (
            <li key={line} className="row-flex gap-s">
              <Check size={18} color="var(--primary)" aria-hidden style={{ flexShrink: 0 }} />
              <T v="body-medium" as="span">
                {line}
              </T>
            </li>
          ))}
        </ul>
        <T v="title-small" className="mt-m">
          ₹{PRICE_MONTHLY}/month after a 7-day free trial. No charge today.
        </T>
        {!s.paywallEnabled && (
          <T v="small" className="mt-s">
            Preview: all features are free for now. Nothing to buy yet.
          </T>
        )}
      </div>
    </Card>
  );
}

function StatusCard({ s }: { s: SubscriptionStatus }) {
  const status: Record<string, string> = {
    trial: 'Free trial',
    active: 'Active',
    canceled: 'Cancelled',
    grace: 'Payment problem (you still have access)',
    on_hold: 'On hold: payment failed',
    pending: 'Payment pending',
    paused: 'Paused',
  };
  const rows: [string, string][] = [['Status', status[s.status] ?? s.status]];
  if (s.plan) rows.push(['Plan', PLAN_NAMES[s.plan] ?? s.plan]);
  if (s.nextChargeAt) rows.push(['Next charge', `₹${s.nextChargeInr ?? '—'} on ${fmtDateTime(s.nextChargeAt)}`]);
  else if (s.accessUntil) rows.push(['Access until', `${fmtDateTime(s.accessUntil)} · no further charges`]);
  if (s.provider) rows.push(['Bought via', { play: 'Google Play', razorpay: 'Razorpay', test: 'Test mode' }[s.provider]]);
  return (
    <Card>
      <div className="pad">
        <T v="title" as="h2">
          {COACH_NAME} Coach
        </T>
        <dl style={{ margin: 0 }}>
          {rows.map(([k, v]) => (
            <div key={k} className="row-flex mt-s" style={{ alignItems: 'flex-start' }}>
              <T v="small" as="dt" style={{ width: 110, flexShrink: 0 }}>
                {k}
              </T>
              <T v="body-medium" as="dd" style={{ margin: 0 }}>
                {v}
              </T>
            </div>
          ))}
        </dl>
        {s.inTrial && s.provider === 'razorpay' && (
          <T v="small" className="mt-s">
            Razorpay notifies you before the first charge.
          </T>
        )}
        {(s.status === 'on_hold' || s.status === 'grace') && (
          <T v="small" className="mt-s">
            {s.provider === 'razorpay'
              ? 'Razorpay will retry the payment. Make sure your UPI autopay or card is still active.'
              : `Update your payment method to keep ${COACH_NAME} Coach.`}
          </T>
        )}
      </div>
    </Card>
  );
}
