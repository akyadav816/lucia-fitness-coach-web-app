/**
 * Settings, read from environment variables (and `server/.env` in dev, loaded
 * by src/main.ts only).
 *
 * Secrets (JWT_SECRET, OTP_PEPPER, ANTHROPIC_API_KEY, LiveKit and speech keys)
 * are never committed; `.env.example` lists every variable.
 *
 * Tests never read `.env`: they build settings from explicit overrides with
 * `configure()`, so a developer's local TEST_MODE or API key can't change
 * test results.
 */
import { z } from 'zod';

const blankIsUnset = (v: unknown) => (typeof v === 'string' && v.trim() === '' ? undefined : v);
const optionalSecret = z.preprocess(blankIsUnset, z.string().optional());
const bool = z.preprocess(
  (v) => (typeof v === 'string' ? ['1', 'true', 'yes', 'on'].includes(v.trim().toLowerCase()) : v),
  z.boolean(),
);
const int = (d: number) => z.coerce.number().int().default(d);
const jsonList = (d: string[]) =>
  z.preprocess((v) => {
    if (typeof v !== 'string') return v;
    const s = v.trim();
    if (s.startsWith('[')) return JSON.parse(s);
    return s.split(',').map((x) => x.trim()).filter(Boolean);
  }, z.array(z.string()).default(d));
const effort = z.enum(['low', 'medium', 'high']);

const TEST_PHONES = [...Array.from({ length: 9 }, (_, i) => `+91999990000${i + 1}`), '+919999900010'];

export const SettingsSchema = z
  .object({
    ENV: z.enum(['dev', 'test', 'prod']).default('dev'),
    PORT: int(8000),
    HOST: z.string().default('0.0.0.0'),
    // Only behind a load balancer you control: trust its X-Forwarded-For for client IPs
    // (rate limits). Otherwise clients could fake their IP. true, or a hop count / CIDR list.
    TRUST_PROXY: z.preprocess(blankIsUnset, z.string().optional()),
    // Requests per minute per client IP (all endpoints together).
    RATE_LIMIT_PER_MINUTE: int(120),
    // Web app origins allowed to call the API from a browser (CORS), e.g.
    // https://app.lucia.in. Empty = no cross-origin browser access (the web app's
    // dev server proxies /api, so local development needs none).
    CORS_ORIGINS: jsonList([]),

    // Postgres (dev/prod). Tests use an in-memory PGlite database instead.
    DATABASE_URL: z.string().default('postgres://localhost:5432/lucia_web'),

    // Auth
    // Required in every environment (no built-in fallback): 32+ random characters.
    JWT_SECRET: z.preprocess(blankIsUnset, z.string({ error: 'JWT_SECRET must be set (32+ random characters)' }).min(32)),
    ACCESS_TOKEN_MINUTES: int(30),
    REFRESH_TOKEN_DAYS: int(60),
    OTP_PEPPER: z.preprocess(blankIsUnset, z.string({ error: 'OTP_PEPPER must be set (32+ random characters)' }).min(32)),
    OTP_TTL_SECONDS: int(300),
    OTP_MAX_ATTEMPTS: int(5),
    OTP_RESEND_COOLDOWN_SECONDS: int(30),
    OTP_MAX_REQUESTS_PER_HOUR: int(5),
    // "console" prints the code to the server log and is refused in prod. A real
    // DLT-registered Indian SMS/WhatsApp provider is added before launch.
    SMS_PROVIDER: z.enum(['console']).default('console'),

    // Coach brain (Claude)
    ANTHROPIC_API_KEY: optionalSecret,
    COACH_MODEL: z.string().default('claude-opus-5-5'),
    COACH_EFFORT: effort.default('medium'),
    COACH_HISTORY_MESSAGES: int(20),
    COACH_MAX_MESSAGE_CHARS: int(2000),
    REPORT_NOTE_EFFORT: effort.default('low'),

    // Voice calls: LiveKit + speech vendors
    LIVEKIT_URL: z.string().default('ws://localhost:7880'),
    LIVEKIT_API_KEY: optionalSecret,
    LIVEKIT_API_SECRET: optionalSecret,
    VOICE_AGENT_NAME: z.string().default('lucia-voice'),
    SARVAM_API_KEY: optionalSecret,
    DEEPGRAM_API_KEY: optionalSecret,
    VOICE_STT: z.enum(['sarvam', 'deepgram']).default('sarvam'),
    VOICE_LANGUAGE: z.string().default('hi-IN'),
    SARVAM_STT_MODEL: z.string().default('saaras:v3'),
    SARVAM_STT_MODE: z.string().default('codemix'),
    SARVAM_TTS_MODEL: z.string().default('bulbul:v3'),
    SARVAM_TTS_SPEAKER: z.string().default('priya'),
    DEEPGRAM_MODEL: z.string().default('nova-3'),
    VOICE_LLM_EFFORT: effort.default('low'),
    // Cost guards: voice minutes are the biggest running cost.
    CALL_MAX_SECONDS_DAILY: int(420),
    CALL_MAX_SECONDS_ONBOARDING: int(1500),
    CALLS_PER_DAY_LIMIT: int(3),

    // Subscription: Google Play Billing
    PAYWALL_ENABLED: bool.default(false),
    PLAY_PACKAGE_NAME: z.string().default('com.akyadavlabs.lucia'),
    PLAY_SUBSCRIPTION_ID: z.string().default('lucia_coach'),
    PLAY_TRIAL_OFFER_IDS: jsonList(['free-trial-7d']),
    TRIAL_DAYS: int(7),
    PLAY_SERVICE_ACCOUNT_FILE: optionalSecret,
    PLAY_RTDN_AUDIENCE: optionalSecret,
    PLAY_RTDN_SERVICE_ACCOUNT: optionalSecret,

    // Subscription on the web: Razorpay Subscriptions (UPI autopay, cards). Unset = no
    // web checkout (web users can still use a subscription bought in the Android app).
    RAZORPAY_KEY_ID: optionalSecret,
    RAZORPAY_KEY_SECRET: optionalSecret,
    RAZORPAY_WEBHOOK_SECRET: optionalSecret,
    // Razorpay plan IDs (Dashboard > Subscriptions > Plans), one per base plan.
    RAZORPAY_PLAN_MONTHLY: optionalSecret,
    RAZORPAY_PLAN_QUARTERLY: optionalSecret,
    RAZORPAY_PLAN_YEARLY: optionalSecret,

    // Metrics dashboard (GET /admin/metrics, header X-Admin-Token). Unset = disabled.
    ADMIN_TOKEN: optionalSecret,

    // ---- Test mode (never in prod): every paid service has a free stand-in. See docs/testing.md.
    TEST_MODE: bool.default(false),
    TEST_PHONE_NUMBERS: jsonList(TEST_PHONES),
    TEST_OTP_CODE: z.string().regex(/^\d{6}$/).default('123456'),
    // "claude" or "mock". Empty = mock in test mode when no API key is set.
    COACH_LLM: z.preprocess((v) => v ?? '', z.enum(['', 'claude', 'mock'])),
    TEST_TRIAL_MINUTES: int(10),
    TEST_RENEW_MINUTES: int(30),
  })
  .superRefine((s, ctx) => {
    const fail = (message: string) => ctx.addIssue({ code: 'custom', message });
    for (const o of s.CORS_ORIGINS) {
      if (o === '*' || !/^https?:\/\/[^/\s]+$/.test(o)) fail(`CORS_ORIGINS: "${o}" must be an exact origin like https://app.example.com`);
    }
    if (s.RAZORPAY_KEY_ID && !(s.RAZORPAY_KEY_SECRET && s.RAZORPAY_WEBHOOK_SECRET && s.RAZORPAY_PLAN_MONTHLY))
      fail('RAZORPAY_KEY_ID needs RAZORPAY_KEY_SECRET, RAZORPAY_WEBHOOK_SECRET and at least RAZORPAY_PLAN_MONTHLY');
    if (s.ENV !== 'prod') return;
    if (s.CORS_ORIGINS.some((o) => o.startsWith('http://'))) fail('CORS_ORIGINS must use https:// in prod');
    if (s.TEST_MODE || s.COACH_LLM === 'mock') fail('TEST_MODE and the mock coach are not allowed in prod');
    if (s.JWT_SECRET === s.OTP_PEPPER) fail('JWT_SECRET and OTP_PEPPER must be different values');
    if (!s.ANTHROPIC_API_KEY) fail('ANTHROPIC_API_KEY must be set in prod');
    if (!(s.LIVEKIT_API_KEY && s.LIVEKIT_API_SECRET) || s.LIVEKIT_URL.startsWith('ws://'))
      fail('LiveKit key/secret and a wss:// URL must be set in prod');
    if (s.SMS_PROVIDER === 'console') fail('the console SMS provider is not allowed in prod');
    if (s.PAYWALL_ENABLED && !(s.PLAY_SERVICE_ACCOUNT_FILE && s.PLAY_RTDN_AUDIENCE && s.PLAY_RTDN_SERVICE_ACCOUNT))
      fail('PAYWALL_ENABLED needs PLAY_SERVICE_ACCOUNT_FILE, PLAY_RTDN_AUDIENCE and PLAY_RTDN_SERVICE_ACCOUNT');
    if (s.ADMIN_TOKEN !== undefined && s.ADMIN_TOKEN.length < 32) fail('ADMIN_TOKEN must be at least 32 characters');
  });

export type Settings = z.infer<typeof SettingsSchema>;

let cached: Settings | undefined;

/** Build settings from the environment plus explicit overrides (tests pass only overrides). */
export function configure(overrides: Record<string, unknown> = {}, env: Record<string, unknown> = process.env): Settings {
  const r = SettingsSchema.safeParse({ ...env, ...overrides });
  if (!r.success) {
    throw new Error('Invalid settings: ' + r.error.issues.map((i) => `${i.path.join('.') || 'config'}: ${i.message}`).join('; '));
  }
  cached = r.data;
  return cached;
}

export function settings(): Settings {
  return cached ?? configure();
}

/** Mock Lucia (canned replies) instead of Claude: explicit, or test mode without a key. */
export function useMockLlm(s: Settings = settings()): boolean {
  if (s.COACH_LLM === 'mock') return true;
  return s.COACH_LLM === '' && s.TEST_MODE && !s.ANTHROPIC_API_KEY;
}

/** Web checkout through Razorpay is set up. */
export const razorpayEnabled = (s: Settings = settings()) => !!(s.RAZORPAY_KEY_ID && s.RAZORPAY_KEY_SECRET);

export function isTestPhone(phone: string, s: Settings = settings()): boolean {
  return s.TEST_MODE && s.TEST_PHONE_NUMBERS.includes(phone);
}
