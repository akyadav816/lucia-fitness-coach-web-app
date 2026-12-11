/**
 * HTTP client for the Lucia API, browser edition. Same methods as the Android
 * app's client, so the shared CoachState (state/coach.ts) runs unchanged.
 *
 * Sign-in tokens:
 * - The refresh token lives only in an HttpOnly, SameSite=Strict cookie set by
 *   the API; page scripts (and any injected script) can never read it.
 * - The access token (30 minutes) is kept in memory only, never in storage.
 * - Every request carries `X-Lucia-Client: web`, which tells the API to use
 *   the cookie and doubles as a CSRF guard.
 * - A 401 triggers one refresh and a single retry. Refreshes are serialised
 *   across browser tabs (Web Locks), because refresh tokens rotate and reusing
 *   an old one ends every session.
 *
 * Every error becomes an ApiError with the server's `detail` message; status 0
 * means no connection.
 */
import type { DayLog, WorkoutLog } from '../models/logs';
import type { CurrentPlan } from '../models/plan';
import type { Profile } from '../models/profile';
import { apiBaseUrl } from './env';

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly retryAfter?: number,
    public readonly detail?: unknown,
  ) {
    super(message);
  }
  get isNetwork() {
    return this.status === 0;
  }
  /** 402: the feature is part of Lucia Coach (paywall on, no subscription). */
  get needsCoach() {
    return this.status === 402;
  }
}

/** putPlan() found the server's plan moved on (e.g. Lucia set a fasting day). */
export class PlanConflict extends Error {
  constructor(
    public readonly serverPlan: CurrentPlan | null,
    public readonly serverVersion: number,
  ) {
    super('Plan changed on the server');
  }
}

/**
 * Where the client keeps its session. Same shape as the Android app's store;
 * on the web `refresh()` only says whether a session cookie should exist
 * (the cookie itself is out of reach), and `save()` keeps the access token in memory.
 */
export interface TokenStore {
  access(): Promise<string | null>;
  refresh(): Promise<string | null>;
  save(access: string, refresh?: string): Promise<void>;
  clear(): Promise<void>;
}

/** localStorage flag: "this browser has a session cookie". Not a secret. */
export const SESSION_FLAG = 'lucia:session';
const COOKIE_SESSION = 'cookie';

export function browserTokenStore(): TokenStore {
  let access: string | null = null;
  const flag = () => {
    try {
      return localStorage.getItem(SESSION_FLAG) === '1';
    } catch {
      return false;
    }
  };
  return {
    access: async () => access,
    refresh: async () => (flag() ? COOKIE_SESSION : null),
    save: async (a) => {
      access = a;
      try {
        localStorage.setItem(SESSION_FLAG, '1');
      } catch {
        // Storage blocked: the session lasts until the tab closes.
      }
    },
    clear: async () => {
      access = null;
      try {
        localStorage.removeItem(SESSION_FLAG);
      } catch {
        // Ignore.
      }
    },
  };
}

export type ServerRecord = {
  userId: string;
  phone: string;
  consentAt: string | null;
  profile: Profile | null;
  plan: CurrentPlan | null;
  planVersion: number;
  workouts: WorkoutLog[];
  days: DayLog[];
};

export type ChatReply = { reply: string; redFlag: boolean; planChanged: boolean; plan: CurrentPlan | null };
export type ChatLine = { role: 'user' | 'coach'; content: string; redFlag: boolean; createdAt: string };
export type CallSettings = { enabled: boolean; dailyTime: string; recordConsent: boolean };
export type CallStart = { callId: string; url: string; token: string; room: string; maxSeconds: number; simulated: boolean };
export type CallResult = {
  callId: string;
  kind: string;
  status: 'created' | 'active' | 'ended' | 'failed';
  durationSeconds: number | null;
  summary: string | null;
  planChanged: boolean;
  profileDraft: Record<string, unknown> | null;
};
export const callDone = (c: CallResult) => c.status === 'ended' || c.status === 'failed';

/** GET /config: server facts needed before sign-in (test-mode details, web checkout). */
export type ServerConfig = {
  testMode: boolean;
  testPhones?: string[];
  testOtpCode?: string;
  mockCoach?: boolean;
  webBilling?: boolean;
};

export type SubscriptionStatus = {
  tier: 'free' | 'coach';
  paywallEnabled: boolean;
  accountTag: string;
  productId: string;
  status: 'none' | 'trial' | 'active' | 'canceled' | 'grace' | 'on_hold' | 'paused' | 'pending' | 'expired';
  plan: string | null;
  inTrial: boolean;
  autoRenewing: boolean;
  accessUntil: string | null;
  nextChargeAt: string | null;
  nextChargeInr: number | null;
  trialReminderAt: string | null;
  canCancel: boolean;
  manageUrl: string;
  /** Test mode: subscribe through the server instead of a real payment. */
  testBilling: boolean;
  /** Where the subscription was bought. */
  provider?: 'play' | 'razorpay' | 'test' | null;
  /** Razorpay checkout is available on the web. */
  webBilling?: boolean;
};
export const hasSubscription = (s: SubscriptionStatus) => s.status !== 'none' && s.status !== 'expired';

/** GET /billing/plans: the public price list. */
export type PlanInfo = { basePlanId: string; label: string; months: number; priceInr: number; perMonthInr: number; freeTrialDays: number };
export type PlansOut = { plans: PlanInfo[]; included: string[]; terms: string[]; webBilling?: boolean };

/** POST /me/subscription/razorpay: what Razorpay Checkout needs. */
export type WebCheckout = {
  keyId: string;
  subscriptionId: string;
  basePlanId: string;
  priceInr: number;
  trialDays: number;
  firstChargeAt: string;
};
export type WebCheckoutResult = {
  razorpay_payment_id: string;
  razorpay_subscription_id: string;
  razorpay_signature: string;
};

export type ReportDay = { day: string; steps: number; workout: boolean };
export type WeeklyReport = {
  weekStart: string;
  weekEnd: string;
  partial: boolean;
  stepTarget: number;
  workoutsDone: number;
  workoutsPlanned: number;
  activeMinutes: number;
  avgEffort: number | null;
  setsCompletionPct: number | null;
  stepsTotal: number;
  stepsAvg: number;
  daysStepGoalMet: number;
  bestDay: ReportDay | null;
  mealsTickedPct: number | null;
  waterAvgGlasses: number;
  callsCompleted: number;
  prevStepsAvg: number | null;
  prevWorkoutsDone: number | null;
  days: ReportDay[];
  beforeSignup: boolean;
  note: string;
  noteSource: 'lucia' | 'auto';
};

type Fetch = typeof fetch;
type SendOpts = { body?: unknown; headers?: Record<string, string>; auth?: boolean; timeoutMs?: number; retried?: boolean };

const TIMEOUT = 30_000;
const SLOW_TIMEOUT = 90_000; // chat and reports wait for the model

/** Run `fn` while holding a lock shared by every tab of this site (if the browser has Web Locks). */
async function withTabLock<T>(name: string, fn: () => Promise<T>): Promise<T> {
  const locks = (globalThis.navigator as Navigator | undefined)?.locks;
  if (!locks?.request) return fn();
  return locks.request(name, fn) as Promise<T>;
}

export class ApiClient {
  readonly tokens: TokenStore;

  constructor(
    tokens: TokenStore = browserTokenStore(),
    private readonly fetchFn: Fetch = (...a) => fetch(...a),
    private readonly base: () => string = apiBaseUrl,
  ) {
    this.tokens = tokens;
  }

  async hasSession(): Promise<boolean> {
    return (await this.tokens.refresh()) !== null;
  }

  private async send<T>(method: string, path: string, opts: SendOpts = {}): Promise<T> {
    const { body, auth = true, timeoutMs = TIMEOUT } = opts;
    const headers: Record<string, string> = { Accept: 'application/json', 'X-Lucia-Client': 'web', ...opts.headers };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (auth) {
      let t = await this.tokens.access();
      // After a page load the access token is gone (memory only): get one first.
      if (!t && (await this.hasSession()) && (await this.refreshTokens())) t = await this.tokens.access();
      if (t) headers.Authorization = `Bearer ${t}`;
    }
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    let res: Response;
    try {
      res = await this.fetchFn(`${this.base()}${path}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: ctrl.signal,
        credentials: 'include',
      });
    } catch {
      throw new ApiError(0, ctrl.signal.aborted ? 'The server took too long to respond.' : 'No internet connection.');
    } finally {
      clearTimeout(timer);
    }

    if (res.status === 401 && auth && !opts.retried && (await this.refreshTokens())) {
      return this.send<T>(method, path, { ...opts, retried: true });
    }
    const text = await res.text();
    let data: unknown = null;
    if (text) {
      try {
        data = JSON.parse(text);
      } catch {
        data = null;
      }
    }
    if (res.ok) return data as T;
    const detail = (data as { detail?: unknown } | null)?.detail;
    const ra = Number(res.headers.get('retry-after'));
    throw new ApiError(
      res.status,
      typeof detail === 'string' ? detail : `Something went wrong (${res.status}).`,
      Number.isFinite(ra) && ra > 0 ? ra : undefined,
      detail,
    );
  }

  private refreshing: Promise<boolean> | null = null;

  /** One rotation at a time, in this tab and across tabs. */
  private refreshTokens(): Promise<boolean> {
    this.refreshing ??= withTabLock('lucia-refresh', async () => {
      if (!(await this.hasSession())) return false;
      try {
        const r = await this.send<{ access_token: string }>('POST', '/auth/refresh', { body: {}, auth: false });
        await this.tokens.save(r.access_token);
        return true;
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) await this.tokens.clear(); // session ended
        return false;
      }
    }).finally(() => {
      this.refreshing = null;
    });
    return this.refreshing;
  }

  // ------------------------------------------------------------------ auth

  /** Returns seconds until a new code may be requested. */
  async requestOtp(phone: string): Promise<number> {
    const r = await this.send<{ resend_in: number }>('POST', '/auth/otp/request', { body: { phone }, auth: false });
    return r.resend_in;
  }

  /** Returns true for a brand-new account. */
  async verifyOtp(phone: string, code: string): Promise<boolean> {
    const r = await this.send<{ access_token: string; is_new_user: boolean }>('POST', '/auth/otp/verify', {
      body: { phone, code },
      auth: false,
    });
    await this.tokens.save(r.access_token);
    return r.is_new_user;
  }

  async logout(): Promise<void> {
    try {
      await this.send('POST', '/auth/logout', { body: {}, auth: false });
    } catch {
      // Signing out locally anyway.
    }
    await this.tokens.clear();
  }

  getConfig = () => this.send<ServerConfig>('GET', '/config', { auth: false });

  // ------------------------------------------------------------------ record

  getRecord = () => this.send<ServerRecord>('GET', '/me/record');
  putConsent = (version: string) => this.send<void>('PUT', '/me/consent', { body: { version } });
  putProfile = (p: Profile) => this.send<Profile>('PUT', '/me/profile', { body: p });

  /** Saves the plan built on `baseVersion`; returns it with its server version.
   * Throws PlanConflict if the server moved on. */
  async putPlan(plan: CurrentPlan, baseVersion: number): Promise<CurrentPlan> {
    try {
      return await this.send<CurrentPlan>('PUT', '/me/plan', { body: plan, headers: { 'If-Match': String(baseVersion) } });
    } catch (e) {
      if (e instanceof ApiError && e.status === 409 && e.detail && typeof e.detail === 'object') {
        const d = e.detail as { plan?: CurrentPlan | null; planVersion?: number };
        throw new PlanConflict(d.plan ?? null, d.planVersion ?? 0);
      }
      throw e;
    }
  }

  postWorkout = (w: WorkoutLog) => this.send<void>('POST', '/me/workouts', { body: w });
  putDay = (d: DayLog) =>
    this.send<DayLog>('PUT', `/me/days/${d.day}`, {
      body: { steps: d.steps, mealsDone: d.mealsDone, waterGlasses: d.waterGlasses },
    });

  async deleteAccount(): Promise<void> {
    await this.send('DELETE', '/me');
    await this.tokens.clear();
  }

  // ------------------------------------------------------------------ coach

  chat = (message: string) => this.send<ChatReply>('POST', '/coach/chat', { body: { message }, timeoutMs: SLOW_TIMEOUT });
  chatHistory = () => this.send<ChatLine[]>('GET', '/coach/history?limit=50');

  // ------------------------------------------------------------------ calls

  getCallSettings = () => this.send<CallSettings>('GET', '/me/call-settings');
  putCallSettings = (c: CallSettings) => this.send<CallSettings>('PUT', '/me/call-settings', { body: c });
  startCall = (kind: 'daily' | 'onboarding') => this.send<CallStart>('POST', '/calls', { body: { kind } });
  getCall = (id: string) => this.send<CallResult>('GET', `/calls/${encodeURIComponent(id)}`);

  // ------------------------------------------------------------------ subscription

  getSubscription = () => this.send<SubscriptionStatus>('GET', '/me/subscription');
  getPlans = () => this.send<PlansOut>('GET', '/billing/plans', { auth: false });
  startWebCheckout = (basePlanId: string) =>
    this.send<WebCheckout>('POST', '/me/subscription/razorpay', { body: { basePlanId } });
  verifyWebCheckout = (r: WebCheckoutResult) =>
    this.send<SubscriptionStatus>('POST', '/me/subscription/razorpay/verify', { body: r });
  cancelSubscription = () => this.send<SubscriptionStatus>('POST', '/me/subscription/cancel');
  startTestSubscription = (basePlanId: string) =>
    this.send<SubscriptionStatus>('POST', '/me/subscription/test', { body: { basePlanId } });

  // ------------------------------------------------------------------ reports and events

  /** weekStart: a Monday (yyyy-mm-dd); omitted = the last finished week. */
  weeklyReport = (weekStart?: string) =>
    this.send<WeeklyReport>('GET', `/me/reports/weekly${weekStart ? `?weekStart=${weekStart}` : ''}`, {
      timeoutMs: SLOW_TIMEOUT,
    });

  postEvents = (installId: string, appVersion: string, events: unknown[]) =>
    this.send<{ accepted: number }>('POST', '/events', { body: { installId, appVersion, events } });
}

export const api = new ApiClient();
