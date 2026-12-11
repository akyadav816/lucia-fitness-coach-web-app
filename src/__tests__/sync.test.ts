/**
 * Offline-first sync: local changes are saved at once and pushed in the
 * background; the server's plan wins when Lucia changed it; failures retry
 * automatically.
 *
 * Ported from the Android app (jest -> vitest); the logic under test (state/coach.ts) is shared.
 */
import { createPlan } from '../engine/planEngine';
import { analytics } from '../services/analytics';
import { dayKey } from '../models/logs';
import type { CurrentPlan } from '../models/plan';
import type { Profile } from '../models/profile';
import { ApiClient, ApiError, PlanConflict, type ServerRecord, type TokenStore } from '../services/api';
import { noHealth } from '../services/healthService';
import { memoryStorage } from '../services/storage';
import { CoachState } from '../state/coach';
import { profile } from './planEngine.test';

const tokens = (): TokenStore => {
  let a: string | null = 'a';
  let r: string | null = 'r';
  return {
    access: async () => a,
    refresh: async () => r,
    save: async (x, y) => {
      a = x;
      r = y ?? r;
    },
    clear: async () => {
      a = r = null;
    },
  };
};

/** A fake API with a server-side record. */
class FakeApi extends ApiClient {
  offline = false;
  server: ServerRecord = {
    userId: 'u1',
    phone: '+919876543210',
    consentAt: null,
    profile: null,
    plan: null,
    planVersion: 0,
    workouts: [],
    days: [],
  };
  calls: string[] = [];

  constructor() {
    super(tokens(), async () => {
      throw new Error('no network in tests');
    });
  }
  private hit(name: string) {
    this.calls.push(name);
    if (this.offline) throw new ApiError(0, 'No internet connection.');
  }
  override getRecord = async () => {
    this.hit('getRecord');
    return structuredClone(this.server);
  };
  override putConsent = async () => {
    this.hit('putConsent');
    this.server.consentAt = new Date().toISOString();
  };
  override putProfile = async (p: Profile) => {
    this.hit('putProfile');
    this.server.profile = p;
    return p;
  };
  override async putPlan(plan: CurrentPlan, base: number) {
    this.hit('putPlan');
    if (base !== this.server.planVersion) throw new PlanConflict(this.server.plan, this.server.planVersion);
    this.server.planVersion++;
    this.server.plan = { ...plan, version: this.server.planVersion };
    return this.server.plan;
  }
  override postWorkout = async () => {
    this.hit('postWorkout');
  };
  override putDay = async (d: ServerRecord['days'][number]) => {
    this.hit('putDay');
    this.server.days = [...this.server.days.filter((x) => x.day !== d.day), d];
    return d;
  };
}

afterEach(() => analytics.reset()); // stop its send timer

async function signedIn(api = new FakeApi(), retryMs = 15_000) {
  const s = new CoachState(api, memoryStorage(), noHealth, retryMs);
  await s.load();
  return { s, api };
}

describe('sync', () => {
  it('pushes consent, profile and plan after onboarding', async () => {
    const { s, api } = await signedIn();
    await s.giveConsent();
    await s.completeOnboarding(profile());
    await s.syncNow();
    expect(api.server.consentAt).not.toBeNull();
    expect(api.server.profile?.name).toBe('Asha');
    expect(api.server.planVersion).toBe(1);
    expect(s.syncedPlanVersion).toBe(1);
    expect(s.hasPendingSync).toBe(false);
  });

  it('keeps changes on the phone while offline and retries automatically', async () => {
    vi.useFakeTimers();
    try {
      const { s, api } = await signedIn(new FakeApi(), 1000);
      await s.giveConsent();
      await s.completeOnboarding(profile());
      await s.syncNow();
      api.offline = true;
      await s.addWater(1);
      await s.syncNow();
      expect(s.hasPendingSync).toBe(true);
      expect(s.lastSyncError).toBe('No internet connection.');

      api.offline = false;
      await vi.advanceTimersByTimeAsync(1000);
      await s.syncNow();
      expect(s.hasPendingSync).toBe(false);
      expect(api.server.days[0]).toMatchObject({ day: dayKey(new Date()), waterGlasses: 1 });
    } finally {
      vi.useRealTimers();
    }
  });

  it("adopts Lucia's plan change instead of overwriting it", async () => {
    const { s, api } = await signedIn();
    await s.giveConsent();
    await s.completeOnboarding(profile());
    await s.syncNow();
    // Lucia sets a fasting day on the server (version 2)...
    api.server.planVersion = 2;
    api.server.plan = { ...api.server.plan!, version: 2, fasting: [{ weekday: 1, type: 'vrat', breakAt: null }] };
    // ...while the phone edits its version-1 plan.
    await s.setFasting(4, { weekday: 4, type: 'vrat', breakAt: null });
    await s.syncNow();
    expect(s.plan?.version).toBe(2);
    expect(s.plan?.fasting).toEqual([{ weekday: 1, type: 'vrat', breakAt: null }]);
    expect(s.syncedPlanVersion).toBe(2);
  });

  it('pulls the server record on sign-in and keeps unsynced local days', async () => {
    const api = new FakeApi();
    const p = profile();
    api.server = {
      ...api.server,
      consentAt: '2026-01-01T00:00:00Z',
      profile: p,
      plan: { ...createPlan(p), version: 3 } as CurrentPlan,
      planVersion: 3,
      days: [{ day: '2026-01-02', steps: 5000, mealsDone: [], waterGlasses: 2 }],
    };
    const { s } = await signedIn(api);
    expect(s.onboarded).toBe(true);
    expect(s.syncedPlanVersion).toBe(3);
    expect(s.days['2026-01-02'].steps).toBe(5000);
  });

  it('logs workouts once and computes the streak', async () => {
    const { s, api } = await signedIn();
    await s.giveConsent();
    await s.completeOnboarding(profile());
    await s.logWorkout({ completedAt: new Date().toISOString(), title: 'Full body', minutes: 20, setsDone: 8, setsPlanned: 10, rpe: 6 });
    await s.syncNow();
    expect(api.calls.filter((c) => c === 'postWorkout')).toHaveLength(1);
    expect(s.workoutDoneToday).toBe(true);
    expect(s.streak).toBe(1);
  });

  it('sign-out removes personal data but keeps device preferences', async () => {
    const kv = memoryStorage();
    await kv.set('theme_mode', 'light');
    const s = new CoachState(new FakeApi(), kv, noHealth);
    await s.load();
    await s.giveConsent();
    await s.completeOnboarding(profile());
    expect(kv.data.has('coach_record_v1')).toBe(true);
    await s.signOut();
    expect(kv.data.has('coach_record_v1')).toBe(false);
    expect(kv.data.get('theme_mode')).toBe('light');
  });

  it('wipes everything on sign-out', async () => {
    const { s } = await signedIn();
    await s.giveConsent();
    await s.completeOnboarding(profile());
    await s.signOut();
    expect(s.signedIn).toBe(false);
    expect(s.profile).toBeNull();
    expect(s.hasPendingSync).toBe(false);
  });
});

describe('ApiClient', () => {
  const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });

  // The 401 → refresh → retry path is covered in api.test.ts: on the web the
  // refresh token lives in an HttpOnly cookie, never in the response body.

  it('turns errors into ApiError and plan conflicts into PlanConflict', async () => {
    let next: Response = json(402, { detail: 'This is part of Lucia Coach.' });
    const client = new ApiClient(tokens(), async () => next, () => 'http://x');
    await expect(client.chat('hi')).rejects.toMatchObject({ status: 402, needsCoach: true, message: 'This is part of Lucia Coach.' });
    next = json(429, { detail: 'Too many' }, { 'retry-after': '30' });
    await expect(client.requestOtp('+919876543210')).rejects.toMatchObject({ retryAfter: 30 });
    next = json(409, { detail: { message: 'Plan changed on the server', plan: null, planVersion: 4 } });
    await expect(client.putPlan(createPlan(profile()), 1)).rejects.toBeInstanceOf(PlanConflict);
  });

  it('reports no connection as status 0', async () => {
    const client = new ApiClient(tokens(), async () => {
      throw new TypeError('Network request failed');
    }, () => 'http://x');
    await expect(client.getRecord()).rejects.toMatchObject({ status: 0, isNetwork: true });
  });
});
