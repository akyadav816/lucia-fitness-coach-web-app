/**
 * The landing page for signed-out visitors: who Lucia is, what is free and
 * what Lucia Coach adds, the price up front, and one button to start.
 */
import { Check, Dumbbell, Languages, LineChart, MessageCircle, Phone, ShieldCheck, UtensilsCrossed, type LucideIcon } from 'lucide-react';
import { useEffect } from 'react';
import { Link } from 'react-router';

import { Button, IconBadge, LuciaAvatar, T } from '../components/ui';
import { WELLNESS_DISCLAIMER } from '../engine/safety';
import { legalUrls } from '../services/env';
import { APP_FULL_NAME, APP_NAME, APP_TAGLINE, COACH_NAME, PRICE_MONTHLY } from '../theme';

const FEATURES: [LucideIcon, string, string][] = [
  [
    Phone,
    'A daily check-in call',
    `${COACH_NAME} calls you for five minutes a day, in Hindi, English or Hinglish, and adjusts your plan as life changes.`,
  ],
  [
    UtensilsCrossed,
    'Meals from home food',
    'Dal, roti, poha and idli, not imported salads. Veg, egg, non-veg or vegan, with fasting days built in.',
  ],
  [Dumbbell, 'Home workouts', 'Guided sessions with no equipment needed, that get harder as you get stronger.'],
  [
    MessageCircle,
    'Chat any time',
    `Eating out, travelling or feeling low? Ask ${COACH_NAME}. She knows your plan and remembers your week.`,
  ],
  [LineChart, 'Progress you can see', 'Streaks, steps, workouts and a weekly report with a note from your coach.'],
  [ShieldCheck, 'Private by design', 'Stored in India, encrypted and never sold. Delete everything in one click.'],
];

const STEPS: [string, string][] = [
  ['Tell us about you', `A few quick questions, or a short call with ${COACH_NAME}: your goal, food, routine and health.`],
  ['Get your plan', 'Calorie and protein targets, a week of Indian meals and a workout plan made for you.'],
  ['Check in daily', `${COACH_NAME} calls, you tick off meals and workouts, and the plan adapts every week.`],
];

const FREE = ['Personal meal and workout plan', 'Guided home workouts', 'Steps, water and progress tracking', 'Weekly report'];
const COACH = [
  `Daily check-in call with ${COACH_NAME}`,
  '24/7 chat that remembers your plan',
  `${COACH_NAME} updates your plan when life changes`,
];

export default function Welcome() {
  useEffect(() => {
    document.title = APP_FULL_NAME;
  }, []);
  const legal = legalUrls();
  return (
    <div className="landing">
      <header className="landing-nav">
        <div className="landing-container row-flex">
          <Link to="/welcome" className="brand-inline">
            <LuciaAvatar size={34} />
            <T v="title-medium" as="span">
              {APP_NAME}
            </T>
          </Link>
          <div className="grow" />
          <Button kind="text" compact label="Sign in" to="/sign-in" />
          <Button compact label="Get started" to="/sign-in" className="hide-phone" />
        </div>
      </header>

      <main id="main">
        <section className="landing-container hero-section">
          <div>
            <span className="eyebrow">{APP_TAGLINE}</span>
            <T v="display" as="h1" className="hero-title">
              A coach who calls you every day.
            </T>
            <T v="body" muted className="hero-lead">
              {COACH_NAME} plans your Indian meals, trains you at home, checks in on a short daily call and keeps track of your progress, so
              you don't have to log everything yourself.
            </T>
            <div className="row-flex wrap gap-m mt-xl">
              <Button label="Get started, it's free" to="/sign-in" style={{ minHeight: 52 }} />
              <Button kind="outlined" label="I already have an account" to="/sign-in" style={{ minHeight: 52 }} />
            </div>
            <T v="small" className="mt-m">
              Free to start. {COACH_NAME} Coach is ₹{PRICE_MONTHLY}/month after a 7-day free trial, with a reminder before any charge.
              Cancel in one click.
            </T>
          </div>
          <div className="hero-art" aria-hidden>
            <div className="hero-card">
              <div className="row-flex gap-m">
                <LuciaAvatar size={44} ring />
                <div>
                  <T v="title-medium" as="span" style={{ display: 'block' }}>
                    {COACH_NAME}
                  </T>
                  <T v="small" as="span" color="rgba(255,255,255,0.85)" style={{ display: 'block' }}>
                    Daily check-in · 5 min
                  </T>
                </div>
              </div>
              <div className="demo-bubbles">
                <span className="demo-bubble">Namaste Asha! 7,200 steps yesterday. Shabash! 🎉</span>
                <span className="demo-bubble me">Office lunch today, no tiffin 😅</span>
                <span className="demo-bubble">
                  No problem. Pick the dal and one roti, skip the fried starter. I've moved your walk to the evening.
                </span>
              </div>
            </div>
            <div className="hero-stat">
              <T v="small" as="span">
                Today
              </T>
              <T v="title" as="span" style={{ display: 'block' }}>
                1,400 kcal · 90 g protein
              </T>
              <div className="progress-bar mt-s">
                <div style={{ width: '62%' }} />
              </div>
            </div>
          </div>
        </section>

        <section className="landing-band">
          <div className="landing-container">
            <T v="headline" as="h2" className="section-title">
              Everything a good coach does
            </T>
            <div className="feature-grid">
              {FEATURES.map(([icon, title, text]) => (
                <div key={title} className="feature">
                  <IconBadge icon={icon} size={44} />
                  <T v="title-medium" as="h3" className="mt-m">
                    {title}
                  </T>
                  <T v="body-medium" muted className="mt-xs">
                    {text}
                  </T>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className="landing-container landing-section">
          <T v="headline" as="h2" className="section-title">
            How it works
          </T>
          <ol className="steps-grid">
            {STEPS.map(([title, text], i) => (
              <li key={title}>
                <span className="step-number">{i + 1}</span>
                <T v="title-medium" as="h3">
                  {title}
                </T>
                <T v="body-medium" muted className="mt-xs">
                  {text}
                </T>
              </li>
            ))}
          </ol>
          <div className="row-flex gap-s mt-xl muted">
            <Languages size={18} aria-hidden />
            <T v="body-medium" as="span">
              Works in Hindi, English and Hinglish.
            </T>
          </div>
        </section>

        <section className="landing-band">
          <div className="landing-container">
            <T v="headline" as="h2" className="section-title">
              Simple pricing
            </T>
            <div className="pricing-grid">
              <div className="price-card">
                <T v="title" as="h3">
                  Free
                </T>
                <T v="headline" as="p" className="mt-s">
                  ₹0
                </T>
                <T v="small">Free, no card needed</T>
                <PriceList items={FREE} />
                <Button kind="outlined" label="Start free" to="/sign-in" block className="mt-xl" />
              </div>
              <div className="price-card featured">
                <span className="price-badge">7 days free</span>
                <T v="title" as="h3">
                  {COACH_NAME} Coach
                </T>
                <T v="headline" as="p" className="mt-s">
                  ₹{PRICE_MONTHLY}
                  <T v="body-medium" as="span" muted>
                    {' '}
                    /month
                  </T>
                </T>
                <T v="small">Or ₹1,199 for 3 months, ₹3,999 a year</T>
                <PriceList items={['Everything in Free', ...COACH]} />
                <Button label="Start free trial" to="/sign-in" block className="mt-xl" />
              </div>
            </div>
            <T v="small" center className="mt-l">
              Prices include GST. You get a reminder before the trial ends, and you can cancel any time in one click.
            </T>
          </div>
        </section>
      </main>

      <footer className="landing-footer">
        <div className="landing-container">
          <div className="row-flex wrap gap-l">
            <span className="brand-inline">
              <LuciaAvatar size={28} />
              <T v="title-small" as="span">
                {APP_FULL_NAME}
              </T>
            </span>
            <div className="grow" />
            {legal.privacy && <a href={legal.privacy}>Privacy</a>}
            {legal.terms && <a href={legal.terms}>Terms</a>}
            <Link to="/sign-in">Sign in</Link>
          </div>
          <T v="small" className="mt-l">
            {WELLNESS_DISCLAIMER}
          </T>
          <T v="small" className="mt-s">
            © {new Date().getFullYear()} {APP_NAME}
          </T>
        </div>
      </footer>
    </div>
  );
}

function PriceList({ items }: { items: string[] }) {
  return (
    <ul className="price-list">
      {items.map((i) => (
        <li key={i}>
          <Check size={18} aria-hidden />
          {i}
        </li>
      ))}
    </ul>
  );
}
