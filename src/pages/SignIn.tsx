/**
 * Phone number entry. The same page signs in existing users and creates new
 * accounts: the code we send decides which. A test-mode server publishes its
 * test numbers and code, shown here so testers can sign in without SMS.
 */
import { FlaskConical, Lock } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';

import { AuthLayout } from '../components/layout';
import { Button, InfoCard, T } from '../components/ui';
import { analytics } from '../services/analytics';
import { ApiError, api, type ServerConfig } from '../services/api';
import { coach } from '../state/hooks';
import { COACH_NAME } from '../theme';

export default function SignIn() {
  const navigate = useNavigate();
  const [phone, setPhone] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [config, setConfig] = useState<ServerConfig | null>(null);

  useEffect(() => {
    api.getConfig().then(setConfig, () => setConfig(null));
  }, []);

  const valid = /^[6-9]\d{9}$/.test(phone);

  const send = async () => {
    if (!valid || sending) return;
    const full = `+91${phone}`;
    setSending(true);
    setError(null);
    try {
      analytics.track('otp_requested');
      const resendIn = await coach.requestOtp(full);
      // The number travels in navigation state, never in the address bar.
      navigate('/otp', { state: { phone: full, resendIn } });
    } catch (e) {
      setError(e instanceof ApiError && !e.isNetwork ? e.message : 'No internet connection. Please try again.');
    } finally {
      setSending(false);
    }
  };

  const phones = config?.testPhones ?? [];
  return (
    <>
      <AuthLayout
        title="Sign in or create your account"
        subtitle="Enter your mobile number. We'll send a 6-digit code: it signs you in, or creates your account if you're new."
        back
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void send();
          }}
        >
          <label className="phone-field">
            <T v="title-medium" as="span">
              +91
            </T>
            <span className="sep" aria-hidden />
            <input
              value={phone}
              onChange={(e) => setPhone(e.target.value.replace(/\D/g, '').slice(0, 10))}
              autoFocus
              inputMode="numeric"
              autoComplete="tel-national"
              maxLength={10}
              placeholder="98765 43210"
              aria-label="Mobile number"
              aria-invalid={!!error}
              aria-describedby={error ? 'phone-error' : undefined}
            />
          </label>
          {error && (
            <T v="body-medium" color="var(--error)" className="mt-s" id="phone-error">
              <span role="alert">{error}</span>
            </T>
          )}
          <Button type="submit" label={sending ? 'Sending code…' : 'Send code'} busy={sending} disabled={!valid} block className="mt-l" />
        </form>
        <div className="row-flex gap-s mt-l" style={{ alignItems: 'flex-start' }}>
          <Lock size={16} className="muted" aria-hidden style={{ flexShrink: 0, marginTop: 1 }} />
          <T v="small">
            Your number is only used to sign you in. Next, we'll show exactly what data {COACH_NAME} uses and why, before anything is saved.
          </T>
        </div>
        {config?.testMode && phones.length > 0 && (
          <InfoCard
            icon={FlaskConical}
            tone="warn"
            title="Test mode"
            text={
              `Click here to use ${phones[0].slice(3)} (any test number up to ${phones[phones.length - 1].slice(3)} works) ` +
              `with code ${config.testOtpCode}. No SMS is sent.` +
              (config.mockCoach ? ` ${COACH_NAME} gives test replies.` : '')
            }
            onClick={() => setPhone(phones[0].slice(3))}
            className="mt-xl"
          />
        )}
      </AuthLayout>
    </>
  );
}
