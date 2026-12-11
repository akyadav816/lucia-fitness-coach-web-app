/**
 * Test harness: an in-memory Postgres (PGlite) with the real migrations, the
 * real app, and fakes for every outside service (Claude, Google Play, LiveKit,
 * SMS). Settings come only from the overrides given here, never from `.env`.
 */
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import type { FastifyInstance } from 'fastify';

import { buildApp } from '../src/app';
import { PlayError, type PlayClient, type PlayPurchase } from '../src/billing/play';
import { RazorpayError, type CreateSubscription, type RazorpayClient, type RazorpaySubscription } from '../src/billing/razorpay';
import type { CoachLLM, CoachTurn, ChatHistory } from '../src/coach/llm';
import { emptyTurn } from '../src/coach/llm';
import { configure } from '../src/config';
import type { Services } from '../src/context';
import { MIGRATIONS, schema, type Db } from '../src/db/client';
import type { TranscriptLine } from '../src/db/schema';
import type { ReportWriter } from '../src/reports/weekly';
import type { CallAnalyzer, CallOutcome } from '../src/voice/postcall';

export const BASE_SETTINGS = {
  ENV: 'test',
  JWT_SECRET: 'test-jwt-secret-0123456789abcdef0123456789',
  OTP_PEPPER: 'test-otp-pepper-0123456789abcdef0123456789',
  TEST_MODE: 'false',
  PAYWALL_ENABLED: 'false',
  // Most tests sign in several times quickly; the cooldown test turns it back on.
  OTP_RESEND_COOLDOWN_SECONDS: '0',
  RATE_LIMIT_PER_MINUTE: '100000',
};

export class FakeSms {
  sent: { phone: string; code: string }[] = [];
  async sendOtp(phone: string, code: string) {
    this.sent.push({ phone, code });
  }
  last(phone: string) {
    return [...this.sent].reverse().find((s) => s.phone === phone)?.code;
  }
}

export class FakeLLM implements CoachLLM {
  calls: { context: string; history: ChatHistory }[] = [];
  next: Partial<CoachTurn> | Error = {};
  async respond(context: string, history: ChatHistory): Promise<CoachTurn> {
    this.calls.push({ context, history });
    if (this.next instanceof Error) throw this.next;
    return { ...emptyTurn('Shabash!'), ...this.next };
  }
}

export class FakeWriter implements ReportWriter {
  calls = 0;
  fail = false;
  async write(): Promise<string> {
    this.calls++;
    if (this.fail) throw new Error('down');
    return 'Great week!';
  }
}

export class FakeAnalyzer implements CallAnalyzer {
  outcome: Partial<CallOutcome> = {};
  async analyze(_kind: string, _t: TranscriptLine[], _notes: string[], _fasting: string[]): Promise<CallOutcome> {
    return {
      summary: 'You walked well.',
      add_notes: [],
      remove_notes: [],
      set_fasting: [],
      clear_fasting: [],
      profile: null,
      ...this.outcome,
    };
  }
}

export class FakePlay implements PlayClient {
  purchases = new Map<string, PlayPurchase>();
  acknowledged: string[] = [];
  cancelled: string[] = [];
  failWith: number | null = null;
  async get(token: string) {
    if (this.failWith !== null) throw new PlayError(this.failWith, 'fail');
    const p = this.purchases.get(token);
    if (!p) throw new PlayError(404, 'not found');
    return p;
  }
  async acknowledge(_id: string, token: string) {
    this.acknowledged.push(token);
    const p = this.purchases.get(token);
    if (p) p.acknowledgementState = 'ACKNOWLEDGEMENT_STATE_ACKNOWLEDGED';
  }
  async cancel(_id: string, token: string) {
    if (this.failWith !== null) throw new PlayError(this.failWith, 'fail');
    this.cancelled.push(token);
    const p = this.purchases.get(token);
    if (p) {
      p.subscriptionState = 'SUBSCRIPTION_STATE_CANCELED';
      p.lineItems[0].autoRenewingPlan = { autoRenewEnabled: false };
    }
  }
}

/** Razorpay in memory: tests move subscriptions between states by editing `subs`. */
export class FakeRazorpay implements RazorpayClient {
  subs = new Map<string, RazorpaySubscription>();
  created: CreateSubscription[] = [];
  cancelled: { id: string; atCycleEnd: boolean }[] = [];
  failWith: number | null = null;
  private seq = 0;
  async create(a: CreateSubscription) {
    if (this.failWith !== null) throw new RazorpayError(this.failWith, 'fail');
    this.created.push(a);
    const id = `sub_test${++this.seq}`;
    const sub: RazorpaySubscription = {
      id, plan_id: a.planId, status: 'created', start_at: a.startAt ?? null,
      current_start: null, current_end: null, charge_at: a.startAt ?? null, ended_at: null, notes: a.notes,
    };
    this.subs.set(id, sub);
    return { ...sub };
  }
  async get(id: string) {
    if (this.failWith !== null) throw new RazorpayError(this.failWith, 'fail');
    const s = this.subs.get(id);
    if (!s) throw new RazorpayError(400, 'not found');
    return { ...s };
  }
  async cancel(id: string, atCycleEnd: boolean) {
    if (this.failWith !== null) throw new RazorpayError(this.failWith, 'fail');
    this.cancelled.push({ id, atCycleEnd });
    const s = this.subs.get(id)!;
    if (!atCycleEnd) s.status = 'cancelled';
    return { ...s };
  }
}

export type Harness = {
  app: FastifyInstance;
  db: Db;
  sms: FakeSms;
  llm: FakeLLM;
  writer: FakeWriter;
  analyzer: FakeAnalyzer;
  play: FakePlay;
  razorpay: FakeRazorpay;
  close: () => Promise<void>;
};

export async function setup(settings: Record<string, unknown> = {}, services: Partial<Services> = {}): Promise<Harness> {
  configure({ ...BASE_SETTINGS, ...settings }, {});
  const pg = new PGlite();
  const db = drizzle(pg, { schema });
  await migrate(db, { migrationsFolder: MIGRATIONS });
  const sms = new FakeSms();
  const llm = new FakeLLM();
  const writer = new FakeWriter();
  const analyzer = new FakeAnalyzer();
  const play = new FakePlay();
  const razorpay = new FakeRazorpay();
  const app = await buildApp({
    db: db as unknown as Db,
    services: {
      otpSender: sms,
      coachLlm: () => llm,
      reportWriter: () => writer,
      callAnalyzer: () => analyzer,
      play: () => play,
      razorpay: () => razorpay,
      ...services,
    },
  });
  return {
    app,
    db: db as unknown as Db,
    sms,
    llm,
    writer,
    analyzer,
    play,
    razorpay,
    close: async () => {
      await app.close();
      await pg.close();
    },
  };
}

let phoneSeq = 0;
export const newPhone = () => `+9198765${String(10000 + ++phoneSeq).slice(-5)}`;

export async function signIn(h: Harness, phone = newPhone()) {
  await h.app.inject({ method: 'POST', url: '/auth/otp/request', payload: { phone } });
  const r = await h.app.inject({ method: 'POST', url: '/auth/otp/verify', payload: { phone, code: h.sms.last(phone) } });
  const body = r.json();
  return { phone, ...body, auth: { authorization: `Bearer ${body.access_token}` } as Record<string, string> };
}

export const PROFILE = {
  name: 'Asha',
  age: 30,
  sex: 'female',
  heightCm: 160,
  weightKg: 68,
  targetWeightKg: 60,
  goal: 'fatLoss',
  activity: 'light',
  diet: 'veg',
  region: 'north',
  equipment: 'none',
  minutesPerDay: 30,
  pushUpsInOneMinute: 5,
  safety: { chestPain: false, dizziness: false, pregnant: false, recentSurgery: false, jointInjury: false, heartCondition: false },
  language: 'hinglish',
};

const meal = (slot: string, time: string) => ({ slot, time, name: `${slot} dish`, portion: '1 bowl', kcal: 300, proteinG: 10, tip: '' });

export function plan(overrides: Record<string, unknown> = {}) {
  const work = {
    title: 'Full body',
    isRest: false,
    items: [{ exerciseId: 'squat', sets: 3, reps: 12, seconds: null, restSeconds: 30 }],
  };
  const rest = { title: 'Rest & walk', isRest: true, items: [] };
  return {
    version: 1,
    createdAt: new Date().toISOString(),
    level: 'beginner',
    week: 1,
    calorieTarget: 1600,
    proteinTargetG: 80,
    stepTarget: 6500,
    waterMl: 2500,
    weekWorkouts: [work, rest, work, rest, work, work, rest],
    weekMeals: Array.from({ length: 7 }, () => [meal('Breakfast', '08:30'), meal('Lunch', '13:30'), meal('Dinner', '20:00')]),
    notes: [],
    fasting: [],
    ...overrides,
  };
}

/** Signed in, consented, profile and plan saved. */
export async function onboard(h: Harness, planOverrides: Record<string, unknown> = {}) {
  const u = await signIn(h);
  await h.app.inject({ method: 'PUT', url: '/me/consent', headers: u.auth, payload: { version: '1.0' } });
  await h.app.inject({ method: 'PUT', url: '/me/profile', headers: u.auth, payload: PROFILE });
  const r = await h.app.inject({
    method: 'PUT',
    url: '/me/plan',
    headers: { ...u.auth, 'if-match': '0' },
    payload: plan(planOverrides),
  });
  if (r.statusCode !== 200) throw new Error(`plan save failed: ${r.body}`);
  return u;
}
