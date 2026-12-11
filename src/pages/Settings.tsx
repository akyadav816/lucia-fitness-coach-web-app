/** Settings: profile summary, appearance, daily call, subscription, sync, sign out and delete. */
import {
  Clock,
  CloudCheck,
  CloudUpload,
  Crown,
  Dumbbell,
  HeartPulse,
  Info,
  LogOut,
  MicVocal,
  Phone,
  SunMoon,
  Trash2,
  UtensilsCrossed,
} from 'lucide-react';
import { useEffect, useState, useSyncExternalStore } from 'react';

import { TimePrompt, ask } from '../components/dialogs';
import { TopBar } from '../components/layout';
import { Card, Divider, Page, Row, Segmented, Switch, T } from '../components/ui';
import { WELLNESS_DISCLAIMER } from '../engine/safety';
import { dietLabel, equipmentLabel, goalLabel, regionLabel } from '../models/profile';
import { ApiError, type CallSettings } from '../services/api';
import { appearance, type AppearanceMode } from '../services/appearance';
import { APP_VERSION } from '../services/env';
import { fmtDateTime, subscriptionSummary } from '../services/subscriptionText';
import { useBilling, useCoach } from '../state/hooks';
import { APP_FULL_NAME, COACH_NAME } from '../theme';

/** +919876543210 -> +91 98765 43210 */
const formatPhone = (p: string | null) => (p && /^\+91\d{10}$/.test(p) ? `+91 ${p.slice(3, 8)} ${p.slice(8)}` : (p ?? ''));

export default function Settings() {
  const s = useCoach();
  const b = useBilling();
  const p = s.profile;

  useEffect(() => {
    void b.refresh();
  }, [b]);

  const confirmSignOut = async () => {
    const r = await ask(
      'Sign out?',
      s.hasPendingSync
        ? "Some changes haven't reached your account yet and will be lost in this browser."
        : 'Your data stays safe in your account and is removed from this browser. Sign in again with your number anytime.',
      [
        { text: 'Cancel', value: 'cancel', kind: 'text' },
        { text: 'Sign out', value: 'ok' },
      ],
    );
    if (r === 'ok') await s.signOut(); // the routes move to the welcome page
  };

  const confirmDelete = async () => {
    const r = await ask('Delete all data?', 'This permanently deletes your account, profile, plan, logs and chats. It cannot be undone.', [
      { text: 'Cancel', value: 'cancel', kind: 'text' },
      { text: 'Delete', value: 'ok', kind: 'danger' },
    ]);
    if (r !== 'ok') return;
    try {
      await s.deleteAllData(); // the routes move to the welcome page
    } catch (e) {
      await ask("Couldn't delete your account", `${(e as Error).message} Please try again.`);
    }
  };

  return (
    <>
      <TopBar title="Settings" back />
      <Page>
        <div className="stack gap-l">
          {p && (
            <Card>
              <Row title={p.name} subtitle={`${formatPhone(s.phone)} · ${p.age} yrs · ${goalLabel[p.goal]}`} />
              <Divider inset={16} />
              <Row icon={UtensilsCrossed} title="Diet" subtitle={`${dietLabel[p.diet]} · ${regionLabel[p.region]}`} />
              <Divider inset={56} />
              <Row icon={Dumbbell} title="Workouts" subtitle={`${equipmentLabel[p.equipment]} · ${p.minutesPerDay} min/day`} />
            </Card>
          )}
          <Card>
            <AppearanceSetting />
            <Divider inset={56} />
            <Row
              icon={HeartPulse}
              title="Health Connect"
              subtitle="Connect it in the Android app: your steps then appear here too"
            />
            <Divider inset={56} />
            <DailyCallSettings />
          </Card>
          <Card>
            <Row icon={Crown} title="Subscription" subtitle={subscriptionSummary(b.status)} to="/subscription" />
            <Divider inset={56} />
            <Row
              icon={s.hasPendingSync ? CloudUpload : CloudCheck}
              title="Sync"
              subtitle={
                s.lastSyncError
                  ? `Waiting to sync: ${s.lastSyncError}`
                  : s.hasPendingSync
                    ? 'Saving your changes…'
                    : 'All changes saved to your account'
              }
              onClick={() => void s.pullFromServer()}
            />
            <Divider inset={56} />
            <Row
              icon={Info}
              title="About"
              subtitle={APP_FULL_NAME}
              onClick={() => void ask(APP_FULL_NAME, `Version ${APP_VERSION} · preview\n\n${WELLNESS_DISCLAIMER}`)}
            />
            <Divider inset={56} />
            <Row icon={LogOut} title="Sign out" onClick={() => void confirmSignOut()} />
          </Card>
          <div style={{ padding: '0 4px' }}>
            <T v="small">{WELLNESS_DISCLAIMER}</T>
            {s.consentAt && <T v="small" className="mt-s">Consent given on {fmtDateTime(s.consentAt)}</T>}
          </div>
          <Card>
            <Row
              icon={Trash2}
              danger
              title="Delete all my data"
              subtitle="Permanently deletes your account, profile, plan, logs and chats"
              onClick={() => void confirmDelete()}
            />
          </Card>
        </div>
      </Page>
    </>
  );
}

/** Light (white) / Dark / follow the device. Saved in this browser. */
function AppearanceSetting() {
  const mode = useSyncExternalStore(appearance.subscribe, () => appearance.mode);
  return (
    <Row
      icon={SunMoon}
      title="Appearance"
      right={
        <Segmented<AppearanceMode>
          label="Appearance"
          options={[
            { key: 'light', label: 'Light' },
            { key: 'dark', label: 'Dark' },
            { key: 'system', label: 'Auto' },
          ]}
          value={mode}
          onChange={(m) => appearance.set(m)}
        />
      }
    />
  );
}

/** Daily call: on/off, time, and consent to keep call transcripts. Saved to the
 * account; the Android app reminds the user at that time. */
function DailyCallSettings() {
  const s = useCoach();
  const [cs, setCs] = useState<CallSettings | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);

  const load = () =>
    s.api.getCallSettings().then(
      (x) => {
        setCs(x);
        setError(null);
      },
      (e: ApiError) => setError(e.message),
    );
  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const save = async (next: CallSettings) => {
    const prev = cs;
    setCs(next);
    try {
      await s.api.putCallSettings(next);
    } catch (e) {
      setCs(prev);
      await ask("Couldn't save", (e as Error).message);
    }
  };

  if (!cs) {
    return (
      <Row
        icon={Phone}
        title={`Daily call with ${COACH_NAME}`}
        subtitle={error ?? 'Loading…'}
        onClick={error ? () => void load() : undefined}
      />
    );
  }
  return (
    <>
      <Row
        icon={Phone}
        title={`Daily call with ${COACH_NAME}`}
        subtitle={cs.enabled ? `Reminder every day at ${cs.dailyTime} in the Android app` : 'Off'}
        right={<Switch label={`Daily call with ${COACH_NAME}`} checked={cs.enabled} onChange={(v) => void save({ ...cs, enabled: v })} />}
      />
      {cs.enabled && (
        <Row icon={Clock} title="Call time" right={<T v="title-small" as="span">{cs.dailyTime}</T>} onClick={() => setPicking(true)} />
      )}
      <Divider inset={56} />
      <Row
        icon={MicVocal}
        title="Keep call transcripts"
        subtitle={`Off: only a short summary is saved. On: the full text of each call is kept so ${COACH_NAME} remembers more. Audio is never stored.`}
        right={<Switch label="Keep call transcripts" checked={cs.recordConsent} onChange={(v) => void save({ ...cs, recordConsent: v })} />}
      />
      <TimePrompt
        open={picking}
        title="Daily call time"
        value={cs.dailyTime}
        onCancel={() => setPicking(false)}
        onSave={(t) => {
          setPicking(false);
          void save({ ...cs, dailyTime: t });
        }}
      />
    </>
  );
}
