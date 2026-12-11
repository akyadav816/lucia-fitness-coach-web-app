/** Configuration and abuse protection. */
import { afterEach, describe, expect, it } from 'vitest';

import { configure } from '../src/config';
import { BASE_SETTINGS, setup, type Harness } from './helpers';

let h: Harness | undefined;
afterEach(async () => {
  await h?.close();
  h = undefined;
});

describe('secrets', () => {
  it('refuses to start without JWT_SECRET and OTP_PEPPER (no built-in fallback)', () => {
    expect(() => configure({ ENV: 'dev' }, {})).toThrow(/JWT_SECRET must be set/);
    expect(() => configure({ ...BASE_SETTINGS, OTP_PEPPER: '' }, {})).toThrow(/OTP_PEPPER must be set/);
    expect(() => configure({ ...BASE_SETTINGS, JWT_SECRET: 'too-short' }, {})).toThrow(/JWT_SECRET/);
  });

  it('prod refuses the same value for both secrets', () => {
    const same = 'x'.repeat(40);
    expect(() => configure({ ...BASE_SETTINGS, ENV: 'prod', JWT_SECRET: same, OTP_PEPPER: same }, {})).toThrow(/different/);
  });
});

describe('rate limiting', () => {
  it('limits requests per client IP and says when to retry', async () => {
    h = await setup({ RATE_LIMIT_PER_MINUTE: '5' });
    for (let i = 0; i < 5; i++) expect((await h.app.inject({ method: 'GET', url: '/health' })).statusCode).toBe(200);
    const r = await h.app.inject({ method: 'GET', url: '/health' });
    expect(r.statusCode).toBe(429);
    expect(r.json().detail).toMatch(/Too many requests/);
    expect(Number(r.headers['retry-after'])).toBeGreaterThan(0);
  });

  it('ignores a forged X-Forwarded-For unless a proxy is trusted', async () => {
    h = await setup({ RATE_LIMIT_PER_MINUTE: '2' });
    for (let i = 0; i < 2; i++) await h.app.inject({ method: 'GET', url: '/health' });
    const forged = await h.app.inject({ method: 'GET', url: '/health', headers: { 'x-forwarded-for': '203.0.113.9' } });
    expect(forged.statusCode).toBe(429);
  });
});
