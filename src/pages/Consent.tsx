/** DPDP Act consent: names each type of data and why it is collected. */
import { Activity, ChartLine, Phone, ShieldCheck, User, type LucideIcon } from 'lucide-react';
import { useState } from 'react';

import { AuthLayout } from '../components/layout';
import { Button, IconBadge, T } from '../components/ui';
import { legalUrls } from '../services/env';
import { WELLNESS_DISCLAIMER } from '../engine/safety';
import { coach } from '../state/hooks';
import { COACH_NAME } from '../theme';

const ITEMS: [LucideIcon, string, string][] = [
  [User, 'Profile', 'Age, height, weight and goal, to calculate your calorie and step targets.'],
  [ShieldCheck, 'Health answers', 'Safety questions (e.g. chest pain, pregnancy), to keep workouts safe.'],
  [Activity, 'Activity data', 'Steps and workouts you log here, to track progress.'],
  [
    Phone,
    `Calls & chat with ${COACH_NAME}`,
    `Chats and call summaries are saved so ${COACH_NAME} remembers your plan. Full call transcripts are kept only if you ` +
      'turn that on in Settings. Call audio is never stored.',
  ],
  [
    ChartLine,
    'App usage',
    `Which pages and features you use, and errors, to fix problems and improve ${COACH_NAME}. ` +
      'No health details, chats or phone number are included.',
  ],
];

export default function Consent() {
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const legal = legalUrls();

  const accept = async () => {
    setBusy(true);
    await coach.giveConsent(); // the routes move on to onboarding
  };

  return (
    <AuthLayout title="Your data, your choice" subtitle="Before anything is saved: what we collect, and why." wide>
      <ul className="consent-list">
        {ITEMS.map(([Icon, title, why]) => (
          <li key={title}>
            <IconBadge icon={Icon} size={36} />
            <div className="grow">
              <T v="title-small" as="h2">
                {title}
              </T>
              <T v="small">{why}</T>
            </div>
          </li>
        ))}
      </ul>
      <T v="body-medium" className="mt-l">
        Your data is stored in India, encrypted, never sold, and you can delete all of it anytime from Settings. On a shared computer, sign
        out when you're done: that removes your data from this browser.
      </T>
      <div className="card pad-m mt-l tone-neutral">
        <T v="small">{WELLNESS_DISCLAIMER}</T>
      </div>
      <label className="consent-check">
        <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
        <T v="body-medium" as="span">
          I agree to the{' '}
          {legal.privacy ? (
            <a href={legal.privacy} target="_blank" rel="noopener noreferrer">
              Privacy Policy
            </a>
          ) : (
            'Privacy Policy'
          )}{' '}
          and{' '}
          {legal.terms ? (
            <a href={legal.terms} target="_blank" rel="noopener noreferrer">
              Terms
            </a>
          ) : (
            'Terms'
          )}
        </T>
      </label>
      <Button label="Agree and continue" onClick={accept} disabled={!agreed} busy={busy} block />
    </AuthLayout>
  );
}
