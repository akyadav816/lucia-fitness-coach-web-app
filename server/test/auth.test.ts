import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { otpChallenges } from '../src/db/schema';
import { newPhone, setup, signIn, type Harness } from './helpers';

let h: Harness;
beforeEach(async () => {
  h = await setup();
});
afterEach(() => h.close());

const post = (url: string, payload: unknown) => h.app.inject({ method: 'POST', url, payload: payload as object });

describe('OTP sign-in', () => {
  it('sends a code and signs a new user in', async () => {
    const phone = newPhone();
    const r = await post('/auth/otp/request', { phone: phone.slice(3) }); // bare 10 digits are accepted
    expect(r.statusCode).toBe(200);
    expect(r.json()).toMatchObject({ sent: true, expires_in: 300 });
    const v = await post('/auth/otp/verify', { phone, code: h.sms.last(phone) });
    expect(v.statusCode).toBe(200);
    expect(v.json()).toMatchObject({ token_type: 'bearer', is_new_user: true });

    // Second sign-in is not a new user.
    const again = await signIn(h, phone);
    expect(again.is_new_user).toBe(false);
  });

  it('never stores the code in plain text', async () => {
    const phone = newPhone();
    await post('/auth/otp/request', { phone });
    const [row] = await h.db.select().from(otpChallenges).where(eq(otpChallenges.phone, phone));
    expect(row.codeHash).not.toContain(h.sms.last(phone));
    expect(row.codeHash).toHaveLength(64);
  });

  it('rejects numbers that are not Indian mobiles', async () => {
    expect((await post('/auth/otp/request', { phone: '+14155550100' })).statusCode).toBe(422);
    expect((await post('/auth/otp/request', { phone: '12345' })).statusCode).toBe(422);
  });

  it('enforces the resend cooldown', async () => {
    await h.close();
    h = await setup({ OTP_RESEND_COOLDOWN_SECONDS: '30' });
    const phone = newPhone();
    await post('/auth/otp/request', { phone });
    const r = await post('/auth/otp/request', { phone });
    expect(r.statusCode).toBe(429);
    expect(Number(r.headers['retry-after'])).toBeGreaterThan(0);
  });

  it('locks a code after too many wrong attempts', async () => {
    const phone = newPhone();
    await post('/auth/otp/request', { phone });
    const good = h.sms.last(phone)!;
    const wrong = good === '000000' ? '111111' : '000000';
    for (let i = 0; i < 5; i++) expect((await post('/auth/otp/verify', { phone, code: wrong })).statusCode).toBe(400);
    expect((await post('/auth/otp/verify', { phone, code: good })).statusCode).toBe(400);
  });

  it('a code works only once', async () => {
    const phone = newPhone();
    await post('/auth/otp/request', { phone });
    const code = h.sms.last(phone);
    expect((await post('/auth/otp/verify', { phone, code })).statusCode).toBe(200);
    expect((await post('/auth/otp/verify', { phone, code })).statusCode).toBe(400);
  });
});

describe('refresh tokens', () => {
  it('rotate, and reuse of an old token ends every session', async () => {
    const u = await signIn(h);
    const r1 = await post('/auth/refresh', { refresh_token: u.refresh_token });
    expect(r1.statusCode).toBe(200);
    const next = r1.json().refresh_token;
    // Old token again: treated as theft.
    expect((await post('/auth/refresh', { refresh_token: u.refresh_token })).statusCode).toBe(401);
    // ...which also revoked the new one.
    expect((await post('/auth/refresh', { refresh_token: next })).statusCode).toBe(401);
  });

  it('logout revokes the refresh token', async () => {
    const u = await signIn(h);
    expect((await post('/auth/logout', { refresh_token: u.refresh_token })).statusCode).toBe(204);
    expect((await post('/auth/refresh', { refresh_token: u.refresh_token })).statusCode).toBe(401);
  });

  it('protected endpoints need a valid access token', async () => {
    expect((await h.app.inject({ method: 'GET', url: '/me/record' })).statusCode).toBe(401);
    const bad = await h.app.inject({ method: 'GET', url: '/me/record', headers: { authorization: 'Bearer nope' } });
    expect(bad.statusCode).toBe(401);
    expect(bad.json().detail).toBe('Invalid token');
  });
});

describe('test mode sign-in', () => {
  it('test numbers use the fixed code, send no SMS and have no limits', async () => {
    await h.close();
    h = await setup({ TEST_MODE: 'true' });
    const phone = '+919999900003';
    for (let i = 0; i < 7; i++) {
      const r = await post('/auth/otp/request', { phone });
      expect(r.statusCode).toBe(200);
      expect(r.json().resend_in).toBe(0);
    }
    expect(h.sms.sent).toHaveLength(0);
    expect((await post('/auth/otp/verify', { phone, code: '123456' })).statusCode).toBe(200);
    const cfg = (await h.app.inject({ method: 'GET', url: '/config' })).json();
    expect(cfg).toMatchObject({ testMode: true, testOtpCode: '123456', mockCoach: true });
    expect(cfg.testPhones).toContain(phone);
  });

  it('outside test mode the test numbers are ordinary numbers', async () => {
    const phone = '+919999900003';
    await post('/auth/otp/request', { phone });
    expect(h.sms.sent).toHaveLength(1);
    expect((await h.app.inject({ method: 'GET', url: '/config' })).json()).toEqual({ testMode: false, webBilling: false });
  });
});
