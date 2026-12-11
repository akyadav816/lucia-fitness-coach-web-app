/**
 * Lucia Coach: what you get, the exact price and trial terms before buying,
 * and once subscribed, the next charge and a one-click cancel.
 *
 * On the web, plans are bought through Razorpay. A subscription bought in the
 * Android app (Google Play) shows here too and can be cancelled here.
 */
import { Check, ExternalLink, FlaskConical, Smartphone } from 'lucide-react';
import { useEffect, useState } from 'react';

import { ask } from '../components/dialogs';
import { TopBar } from '../components/layout';
import { Button, Card, InfoCard, Loading, Page, T } from '../components/ui';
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
      s.inTrial ? `You won't be charged. You keep ${COACH_NAME} Coach until ${until}.` : `You won't be charged again. You keep ${COACH_NAME} Coach until ${until}.`,
      [
        { text: 'Keep it', value: 'keep', kind: 'text' },
        { text: s.inTrial ? 'Yes, cancel trial' : 'Yes, cancel subscription', value: 'cancel' },
      ],
    );
    if (r === 'cancel' && (await b.cancel())) await ask('Cancelled', `No more charges. Access until ${until}.`);
  };

  return (
    <>
      <TopBar title={`${COACH_NAME} Coach`} back />
      <Page>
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
              <Button kind="outlined" block label={s.inTrial ? 'Cancel free trial' : 'Cancel subscription'} onClick={b.busy ? undefined : () => void cancel()} />
            )}
            {hasSubscription(s) && s.provider === 'play' && (
              <a className="btn btn-text btn-block mt-s" href={s.manageUrl} target="_blank" rel="noopener noreferrer">
                Manage in Google Play <ExternalLink size={16} aria-hidden />
              </a>
            )}
            <T v="small" className="mt-l">
              {s.provider === 'play'
                ? 'Bought in the Android app: payments are handled by Google Play.'
                : 'On the web, payments are handled by Razorpay (UPI autopay or card); card and UPI details never reach us.'}{' '}
              Prices include GST. Cancel anytime in one click here; you keep access until the end of the period you paid for,
              and you're never charged again.
            </T>
          </>
        )}
      </Page>
    </>
  );
}

function Plans({ b, s, plans }: { b: Billing; s: SubscriptionStatus; plans: PlanInfo[] | null }) {
  if (s.testBilling) {
    // Test mode: no real payment; the server fakes the subscription.
    const test: [string, string, string, boolean][] = [
      ['monthly', 'Monthly · 7 days free', '₹499/month', true],
      ['quarterly', '3 months', '₹1,199', false],
      ['yearly', '12 months', '₹3,999', false],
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
        <div className="stack gap-m mb-m">
          {test.map(([id, label, price, trial]) => (
            <PlanCard
              key={id}
              title={label}
              subtitle={trial ? `Free trial, then ${price} (test)` : `${price} (test)`}
              action={trial ? 'Start free trial' : 'Choose'}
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
        icon={Smartphone}
        tone="calm"
        title="Subscribe in the Android app"
        text={`Web checkout is coming soon. Subscribe to ${COACH_NAME} Coach in the Android app (Google Play) and it unlocks here too, on the same account.`}
        className="mb-m"
      />
    );
  }
  if (!plans) return <Loading />;
  return (
    <div className="stack gap-m mb-m">
      {plans.map((p) => (
        <PlanCard
          key={p.basePlanId}
          title={p.freeTrialDays > 0 ? `${p.label} · ${p.freeTrialDays} days free` : p.label}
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

function PlanCard({ title, subtitle, action, busy, onClick }: { title: string; subtitle: string; action: string; busy: boolean; onClick: () => void }) {
  return (
    <Card>
      <div className="row-flex gap-m pad">
        <div className="grow">
          <T v="title-small" as="h3">
            {title}
          </T>
          <T v="small">{subtitle}</T>
        </div>
        <Button compact label={action} busy={busy} onClick={onClick} />
      </div>
    </Card>
  );
}

function Pitch({ s }: { s: SubscriptionStatus }) {
  return (
    <Card>
      <div className="pad">
        <T v="title" as="h2">
          Talk to {COACH_NAME} every day
        </T>
        <ul style={{ listStyle: 'none', padding: 0, margin: 0 }}>
          {[
            `Daily check-in call with ${COACH_NAME}`,
            '24/7 chat that remembers your plan',
            `${COACH_NAME} updates your plan notes when life changes`,
            `Talk it through with ${COACH_NAME} when you slip, travel or fall ill`,
          ].map((line) => (
            <li key={line} className="row-flex gap-s mt-s">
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
  if (s.provider) rows.push(['Bought via', { play: 'Google Play (Android app)', razorpay: 'Razorpay (web)', test: 'Test mode' }[s.provider]]);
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
        {s.inTrial && s.trialReminderAt && (
          <T v="small" className="mt-s">
            {s.provider === 'razorpay'
              ? 'Razorpay notifies you before the first charge.'
              : `The Android app reminds you 24 hours before the first charge.`}
          </T>
        )}
        {(s.status === 'on_hold' || s.status === 'grace') && (
          <T v="small" className="mt-s">
            {s.provider === 'razorpay'
              ? 'Razorpay will retry the payment. Make sure your UPI autopay or card is still active.'
              : `Update your payment method in Google Play to keep ${COACH_NAME} Coach.`}
          </T>
        )}
      </div>
    </Card>
  );
}
