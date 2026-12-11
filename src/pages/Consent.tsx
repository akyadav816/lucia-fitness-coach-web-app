/** DPDP Act consent: names each type of data and why it is collected. */
import { Activity, ChartLine, Phone, ShieldCheck, User, type LucideIcon } from 'lucide-react';
import { useState } from 'react';

import { TopBar } from '../components/layout';
import { Button, Card, Page, T } from '../components/ui';
import { WELLNESS_DISCLAIMER } from '../engine/safety';
import { coach } from '../state/hooks';
import { COACH_NAME } from '../theme';

const ITEMS: [LucideIcon, string, string][] = [
  [User, 'Profile', 'Age, height, weight and goal, to calculate your calorie and step targets.'],
  [ShieldCheck, 'Health answers', 'Safety questions (e.g. chest pain, pregnancy), to keep workouts safe.'],
  [
    Activity,
    'Activity data',
    'Steps and workouts you log here, and from Health Connect in the Android app if you allow it, to track progress.',
  ],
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

  const accept = async () => {
    setBusy(true);
    await coach.giveConsent(); // the routes move on to onboarding
  };

  return (
    <>
      <TopBar title="Your data, your choice" />
      <Page>
        <T v="title" as="h2" className="mb-m">
          What we collect and why
        </T>
        {ITEMS.map(([Icon, title, why]) => (
          <div key={title} className="row-flex gap-m" style={{ alignItems: 'flex-start', padding: '8px 0' }}>
            <Icon size={24} color="var(--primary)" aria-hidden style={{ flexShrink: 0 }} />
            <div className="grow">
              <T v="title-small" as="h3">
                {title}
              </T>
              <T v="small">{why}</T>
            </div>
          </div>
        ))}
        <T v="body-medium" className="mt-s">
          Your data is stored in India, encrypted, never sold, and you can delete all of it anytime from Settings. On a
          shared computer, sign out when you're done: that removes your data from this browser.
        </T>
        <Card className="mt-l pad-m">
          <T v="small">{WELLNESS_DISCLAIMER}</T>
        </Card>
        <label className="row-flex gap-m" style={{ padding: '16px 0', cursor: 'pointer' }}>
          <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
          <T v="body" as="span">
            I agree to the Privacy Policy and Terms
          </T>
        </label>
        <Button label="Continue" onClick={accept} disabled={!agreed} busy={busy} block />
      </Page>
    </>
  );
}
