/** Enter the 6-digit code. On success the routes move on to consent, onboarding or home. */
import { useEffect, useState } from 'react';
import { Navigate, useLocation } from 'react-router';

import { AuthLayout } from '../components/layout';
import { Button, T } from '../components/ui';
import { ApiError } from '../services/api';
import { coach } from '../state/hooks';

export default function Otp() {
  const state = useLocation().state as { phone?: string; resendIn?: number } | null;
  const phone = state?.phone ?? '';
  const [code, setCode] = useState('');
  const [wait, setWait] = useState(state?.resendIn ?? 30);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (wait <= 0) return;
    const t = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(t);
  }, [wait]);

  if (!phone) return <Navigate to="/sign-in" replace />;

  const verify = async (value = code) => {
    if (value.length !== 6 || busy) return;
    setBusy(true);
    setError(null);
    try {
      await coach.verifyOtp(phone, value); // the routes move on to consent or home
    } catch (e) {
      setError(e instanceof ApiError && e.status === 400 ? 'That code is wrong or has expired.' : (e as Error).message);
      setBusy(false);
    }
  };

  const resend = async () => {
    setError(null);
    try {
      setWait(await coach.requestOtp(phone));
    } catch (e) {
      setError((e as Error).message);
      setWait(e instanceof ApiError ? (e.retryAfter ?? 30) : 30);
    }
  };

  const masked = `${phone.slice(0, 3)} ••••• ${phone.slice(-5)}`;
  return (
    <>
      <AuthLayout
        title="Enter the code"
        subtitle={
          <>
            We sent a 6-digit code to <strong style={{ color: 'var(--text)' }}>{masked}</strong>
          </>
        }
        back
        fallback="/sign-in"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void verify();
          }}
        >
          <input
            className="field otp-field"
            value={code}
            onChange={(e) => {
              const v = e.target.value.replace(/\D/g, '').slice(0, 6);
              setCode(v);
              if (v.length === 6) void verify(v);
            }}
            autoFocus
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            placeholder="••••••"
            aria-label="Verification code"
            aria-invalid={!!error}
          />
          {error && (
            <T v="body-medium" color="var(--error)" className="mt-s">
              <span role="alert">{error}</span>
            </T>
          )}
          <Button type="submit" label={busy ? 'Verifying…' : 'Verify'} busy={busy} disabled={code.length !== 6} block className="mt-l" />
        </form>
        <Button
          kind="text"
          label={wait > 0 ? `Resend code in ${wait}s` : 'Resend code'}
          onClick={wait > 0 ? undefined : resend}
          disabled={wait > 0}
          block
          className="mt-s"
        />
      </AuthLayout>
    </>
  );
}
