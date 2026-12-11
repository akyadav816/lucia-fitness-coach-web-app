/**
 * The app's state: the coach record (profile + current plan + logs), kept in
 * sync with the API.
 *
 * Offline-first: every change is applied and saved on the phone at once,
 * marked "dirty", and pushed to the server in the background (syncNow).
 * Failed pushes stay dirty and retry automatically (15 s, 30 s, 1 min… up to
 * 5 min), on the next change, when the app comes back to the foreground and on
 * pull-to-refresh. The server owns the plan version: if Lucia changed the plan
 * (e.g. set a fasting day in chat) the server's plan wins and the phone adopts it.
 *
 * Plain TypeScript with a tiny subscribe/notify API, so the sync logic is
 * unit-tested without React (src/__tests__/sync.test.ts). React reads it
 * through useCoach() in state/hooks.ts.
 */
import { mealsForDay } from '../engine/fasting';
import { createPlan, progressWeek } from '../engine/planEngine';
import { addDays, dayKey, emptyDay, startOfDay, weekdayIndex, type DayLog, type WorkoutLog } from '../models/logs';
import { fastingOn, withFasting, type CurrentPlan, type FastingDay, type Meal } from '../models/plan';
import type { Profile } from '../models/profile';
import { analytics } from '../services/analytics';
import { ApiError, PlanConflict, type ApiClient } from '../services/api';
import type { HealthService, HealthStatus } from '../services/healthService';
import { loadJson, saveJson, type KeyValue } from '../services/storage';

export const CONSENT_VERSION = '1.0';
const RECORD_KEY = 'coach_record_v1';

type Saved = {
  phone: string | null;
  consentAt: string | null;
  profile: Profile | null;
  plan: CurrentPlan | null;
  workouts: WorkoutLog[];
  days: DayLog[];
  lastProgressionChanges: string[];
  sync: {
    syncedPlanVersion: number;
    consentDirty: boolean;
    profileDirty: boolean;
    planDirty: boolean;
    dirtyDays: string[];
    unsyncedWorkouts: string[];
  };
};

export class CoachState {
  loaded = false;
  signedIn = false;
  phone: string | null = null;
  consentAt: string | null = null;
  profile: Profile | null = null;
  plan: CurrentPlan | null = null;
  workouts: WorkoutLog[] = [];
  days: Record<string, DayLog> = {};
  lastProgressionChanges: string[] = [];
  healthStatus: HealthStatus = 'notGranted';

  // Sync bookkeeping (persisted).
  /** Server plan version the local plan is based on (0 = none on the server). */
  syncedPlanVersion = 0;
  private consentDirty = false;
  private profileDirty = false;
  private planDirty = false;
  private dirtyDays = new Set<string>();
  private unsyncedWorkouts = new Set<string>(); // completedAt values
  syncing = false;
  lastSyncError: string | null = null;

  /** Bumped on every change; React re-renders on it. */
  revision = 0;
  private listeners = new Set<() => void>();

  constructor(
    readonly api: ApiClient,
    private readonly kv: KeyValue,
    readonly health: HealthService,
    /** First automatic retry delay; doubles up to 5 minutes. Tests shorten it. */
    private readonly retryBaseMs = 15_000,
  ) {}

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };
  private notify() {
    this.revision++;
    for (const fn of this.listeners) fn();
  }

  // ------------------------------------------------------------------ derived

  get consentGiven() {
    return this.consentAt !== null;
  }
  get onboarded() {
    return this.profile !== null && this.plan !== null;
  }
  get hasPendingSync() {
    return (
      this.consentDirty || this.profileDirty || this.planDirty || this.dirtyDays.size > 0 || this.unsyncedWorkouts.size > 0
    );
  }
  get todayIndex() {
    return weekdayIndex(new Date());
  }
  get todayWorkout() {
    return this.plan?.weekWorkouts[this.todayIndex] ?? null;
  }
  /** Meals for a weekday (0 = Monday), with fasting applied. */
  mealsOn(weekday: number): Meal[] {
    return this.plan && this.profile ? mealsForDay(this.plan, this.profile, weekday) : [];
  }
  get todayMeals() {
    return this.mealsOn(this.todayIndex);
  }
  get todayFasting(): FastingDay | undefined {
    return this.plan ? fastingOn(this.plan, this.todayIndex) : undefined;
  }
  dayLog(d: Date): DayLog {
    return this.days[dayKey(d)] ?? emptyDay(dayKey(d));
  }
  get today() {
    return this.dayLog(new Date());
  }
  get workoutDoneToday() {
    const k = dayKey(new Date());
    return this.workouts.some((w) => dayKey(new Date(w.completedAt)) === k);
  }
  /** Consecutive days (ending today or yesterday) with a workout or the step goal hit. */
  get streak(): number {
    const plan = this.plan;
    if (!plan) return 0;
    const worked = new Set(this.workouts.map((w) => dayKey(new Date(w.completedAt))));
    const active = (d: Date) => worked.has(dayKey(d)) || (this.days[dayKey(d)]?.steps ?? 0) >= plan.stepTarget;
    let d = new Date();
    if (!active(d)) d = addDays(d, -1);
    let n = 0;
    while (active(d)) {
      n++;
      d = addDays(d, -1);
    }
    return n;
  }

  // ------------------------------------------------------------------ load and save

  async load(): Promise<void> {
    const j = await loadJson<Saved>(this.kv, RECORD_KEY);
    if (j) {
      this.phone = j.phone;
      this.consentAt = j.consentAt;
      this.profile = j.profile;
      this.plan = j.plan;
      this.workouts = j.workouts ?? [];
      this.days = Object.fromEntries((j.days ?? []).map((d) => [d.day, d]));
      this.lastProgressionChanges = j.lastProgressionChanges ?? [];
      const s = j.sync;
      this.syncedPlanVersion = s?.syncedPlanVersion ?? 0;
      this.consentDirty = s?.consentDirty ?? false;
      this.profileDirty = s?.profileDirty ?? false;
      this.planDirty = s?.planDirty ?? false;
      this.dirtyDays = new Set(s?.dirtyDays ?? []);
      this.unsyncedWorkouts = new Set(s?.unsyncedWorkouts ?? []);
    }
    this.signedIn = await this.api.hasSession();
    this.loaded = true;
    this.notify();
    if (this.signedIn) {
      await this.pullFromServer();
      if (this.onboarded) {
        await this.maybeProgressWeek();
        await this.refreshHealth();
      }
    }
  }

  private save(): Promise<void> {
    const data: Saved = {
      phone: this.phone,
      consentAt: this.consentAt,
      profile: this.profile,
      plan: this.plan,
      workouts: this.workouts,
      days: Object.values(this.days),
      lastProgressionChanges: this.lastProgressionChanges,
      sync: {
        syncedPlanVersion: this.syncedPlanVersion,
        consentDirty: this.consentDirty,
        profileDirty: this.profileDirty,
        planDirty: this.planDirty,
        dirtyDays: [...this.dirtyDays],
        unsyncedWorkouts: [...this.unsyncedWorkouts],
      },
    };
    return saveJson(this.kv, RECORD_KEY, data);
  }

  // ------------------------------------------------------------------ auth

  requestOtp = (phone: string) => this.api.requestOtp(phone);

  async verifyOtp(phone: string, code: string): Promise<void> {
    await this.api.verifyOtp(phone, code);
    analytics.track('signed_in');
    this.phone = phone;
    this.signedIn = true;
    await this.save();
    this.notify();
    await this.pullFromServer();
  }

  async signOut(): Promise<void> {
    await this.api.logout();
    await this.wipeLocal();
  }

  // ------------------------------------------------------------------ server sync

  /** Merge the server record into local state, then push anything pending. */
  async pullFromServer(): Promise<void> {
    try {
      const r = await this.api.getRecord();
      this.phone = r.phone;
      if (r.consentAt) {
        this.consentAt = r.consentAt;
        this.consentDirty = false;
      } else if (this.consentAt) {
        this.consentDirty = true;
      }
      if (r.profile && !this.profileDirty) this.profile = r.profile;
      if (!r.profile && this.profile) this.profileDirty = true;
      if (r.plan && (!this.planDirty || r.planVersion !== this.syncedPlanVersion)) {
        // Server plan wins unless we have an unpushed change built on it.
        this.plan = r.plan;
        this.syncedPlanVersion = r.planVersion;
        this.planDirty = false;
      } else if (!r.plan && this.plan) {
        this.planDirty = true; // local-only plan: upload it
        this.syncedPlanVersion = 0;
      }
      const known = new Set(this.workouts.map((w) => new Date(w.completedAt).toISOString()));
      for (const w of r.workouts) if (!known.has(new Date(w.completedAt).toISOString())) this.workouts.push(w);
      this.workouts.sort((a, b) => a.completedAt.localeCompare(b.completedAt));
      for (const d of r.days) if (!this.dirtyDays.has(d.day)) this.days[d.day] = d;
      this.lastSyncError = null;
      await this.save();
      this.notify();
      await this.syncNow();
    } catch (e) {
      if (!(e instanceof ApiError)) throw e;
      this.lastSyncError = e.message;
      if (e.status === 401) await this.sessionEnded();
      this.notify();
    }
  }

  private inflight: Promise<void> | null = null;
  private syncAgain = false;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private retryAttempt = 0;

  private scheduleRetry() {
    if (this.retryTimer) return;
    const delay = Math.min(this.retryBaseMs * 2 ** Math.min(this.retryAttempt, 5), 5 * 60_000);
    this.retryAttempt++;
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      void this.syncNow();
    }, delay);
  }

  private clearRetry() {
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    this.retryAttempt = 0;
  }

  /** Push every pending change. Calls made while a sync runs share it (and it
   * runs once more to pick up their changes), so awaiting this always means
   * "everything up to now was attempted". */
  syncNow(): Promise<void> {
    if (!this.signedIn) return Promise.resolve();
    if (this.inflight) {
      this.syncAgain = true;
      return this.inflight;
    }
    this.inflight = this.syncLoop().finally(() => {
      this.inflight = null;
    });
    return this.inflight;
  }

  private async syncLoop() {
    do {
      this.syncAgain = false;
      if (!this.hasPendingSync) break;
      await this.flushOnce();
    } while (this.syncAgain && this.lastSyncError === null);
    if (!this.signedIn || !this.hasPendingSync) this.clearRetry();
    else if (this.lastSyncError !== null) this.scheduleRetry();
  }

  private async flushOnce() {
    this.syncing = true;
    try {
      if (this.consentDirty) {
        await this.api.putConsent(CONSENT_VERSION);
        this.consentDirty = false;
      }
      if (this.profileDirty && this.profile) {
        await this.api.putProfile(this.profile);
        this.profileDirty = false;
      }
      if (this.planDirty && this.plan && !this.profileDirty) {
        try {
          this.plan = await this.api.putPlan(this.plan, this.syncedPlanVersion);
          this.syncedPlanVersion = this.plan.version;
        } catch (e) {
          if (!(e instanceof PlanConflict)) throw e;
          if (e.serverPlan) this.plan = e.serverPlan;
          this.syncedPlanVersion = e.serverVersion;
        }
        this.planDirty = false;
      }
      for (const key of [...this.unsyncedWorkouts]) {
        const w = this.workouts.find((x) => x.completedAt === key);
        if (w) await this.api.postWorkout(w);
        this.unsyncedWorkouts.delete(key);
      }
      for (const day of [...this.dirtyDays]) {
        const d = this.days[day];
        if (d) await this.api.putDay(d);
        this.dirtyDays.delete(day);
      }
      this.lastSyncError = null;
    } catch (e) {
      if (!(e instanceof ApiError)) throw e;
      this.lastSyncError = e.message;
      if (e.status === 401) await this.sessionEnded();
    } finally {
      this.syncing = false;
      await this.save();
      this.notify();
    }
  }

  private syncSoon() {
    void this.syncNow();
  }

  private async sessionEnded() {
    this.signedIn = false;
    await this.api.tokens.clear();
  }

  private async changed() {
    await this.save();
    this.notify();
    this.syncSoon();
  }

  // ------------------------------------------------------------------ actions

  async giveConsent(): Promise<void> {
    analytics.track('consent_given');
    this.consentAt = new Date().toISOString();
    this.consentDirty = true;
    await this.changed();
  }

  async completeOnboarding(p: Profile): Promise<void> {
    analytics.track('onboarding_completed');
    this.profile = p;
    this.plan = createPlan(p);
    this.profileDirty = true;
    this.planDirty = true;
    await this.changed();
  }

  /** Set (or with rule null, remove) the fasting rule for a weekday. Synced like
   * any plan change; Lucia sees it in her next reply or call. */
  async setFasting(weekday: number, rule: FastingDay | null): Promise<void> {
    if (!this.plan) return;
    analytics.track('fasting_changed', { type: rule?.type ?? 'none' });
    const days = this.plan.fasting.filter((f) => f.weekday !== weekday);
    if (rule) days.push(rule);
    this.plan = withFasting(this.plan, days);
    this.planDirty = true;
    await this.changed();
  }

  private editToday(fn: (d: DayLog) => DayLog) {
    const d = this.today;
    this.days = { ...this.days, [d.day]: fn({ ...d, mealsDone: [...d.mealsDone] }) };
    this.dirtyDays.add(d.day);
    return this.changed();
  }

  toggleMeal(index: number) {
    return this.editToday((d) => ({
      ...d,
      mealsDone: d.mealsDone.includes(index) ? d.mealsDone.filter((i) => i !== index) : [...d.mealsDone, index].sort(),
    }));
  }

  addWater(delta: number) {
    return this.editToday((d) => ({ ...d, waterGlasses: Math.min(20, Math.max(0, d.waterGlasses + delta)) }));
  }

  logManualSteps(steps: number) {
    return this.editToday((d) => ({ ...d, steps: Math.max(0, Math.min(150_000, Math.round(steps))) }));
  }

  async logWorkout(log: WorkoutLog): Promise<void> {
    analytics.track('workout_completed', {
      setsPct: log.setsPlanned === 0 ? 0 : Math.round((100 * log.setsDone) / log.setsPlanned),
    });
    this.workouts = [...this.workouts, log];
    this.unsyncedWorkouts.add(log.completedAt);
    await this.changed();
  }

  /** Adopt a plan the server changed (e.g. Lucia added a note in chat). */
  async adoptServerPlan(p: CurrentPlan): Promise<void> {
    this.plan = p;
    this.syncedPlanVersion = p.version;
    this.planDirty = false;
    await this.save();
    this.notify();
  }

  async refreshHealth(): Promise<void> {
    this.healthStatus = await this.health.status();
    if (this.healthStatus === 'granted') {
      const now = new Date();
      for (let i = 0; i < 7; i++) {
        const d = addDays(now, -i);
        const steps = await this.health.stepsOn(d);
        const k = dayKey(d);
        if (steps !== null && steps !== (this.days[k]?.steps ?? 0)) {
          this.days = { ...this.days, [k]: { ...(this.days[k] ?? emptyDay(k)), steps } };
          this.dirtyDays.add(k);
        }
      }
      await this.save();
    }
    this.notify();
    this.syncSoon();
  }

  async connectHealth(): Promise<void> {
    const st = await this.health.status();
    if (st === 'needsInstall') {
      await this.health.install();
      return;
    }
    await this.health.requestAccess();
    await this.refreshHealth();
    if (this.healthStatus === 'granted') analytics.track('health_connected');
  }

  /** Weekly auto-progression, once 7+ days have passed since the plan was made. */
  async maybeProgressWeek(now: Date = new Date()): Promise<void> {
    const p = this.profile;
    const cur = this.plan;
    if (!p || !cur) return;
    const since = new Date(cur.createdAt);
    if (now.getTime() - since.getTime() < 7 * 86_400_000) return;
    const until = addDays(since, 7);
    const weekWorkouts = this.workouts.filter((w) => {
      const t = new Date(w.completedAt);
      return t >= since && t < until;
    });
    const weekDays = Array.from({ length: 7 }, (_, i) => this.days[dayKey(addDays(startOfDay(since), i))]).filter(
      (d): d is DayLog => !!d,
    );
    const r = progressWeek({ profile: p, plan: cur, lastWeekWorkouts: weekWorkouts, lastWeekDays: weekDays, now });
    this.plan = r.plan;
    this.planDirty = true;
    this.lastProgressionChanges = r.changes;
    await this.changed();
  }

  /** DPDP erasure: deletes the account on the server, then everything on the
   * phone. Throws ApiError if the server can't be reached, so the screen can
   * say so instead of pretending the server copy is gone. */
  async deleteAllData(): Promise<void> {
    if (this.signedIn) await this.api.deleteAccount();
    await this.wipeLocal();
  }

  private async wipeLocal() {
    this.clearRetry();
    // Personal data only; device preferences (Appearance) stay.
    await this.kv.remove(RECORD_KEY);
    await analytics.dropQueue();
    await this.api.tokens.clear();
    this.signedIn = false;
    this.phone = null;
    this.consentAt = null;
    this.profile = null;
    this.plan = null;
    this.workouts = [];
    this.days = {};
    this.lastProgressionChanges = [];
    this.syncedPlanVersion = 0;
    this.consentDirty = this.profileDirty = this.planDirty = false;
    this.dirtyDays.clear();
    this.unsyncedWorkouts.clear();
    this.notify();
  }
}
