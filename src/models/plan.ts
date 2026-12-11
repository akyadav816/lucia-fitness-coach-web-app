/**
 * The user's current plan: the single source of truth for what the coach
 * recommends today. Every change (weekly progression, a fasting day set in
 * chat, a new note) is written here, never only into chat history.
 */

export type Level = 'gentle' | 'beginner' | 'intermediate' | 'advanced';
export const LEVELS: Level[] = ['gentle', 'beginner', 'intermediate', 'advanced'];
export const levelLabel: Record<Level, string> = {
  gentle: 'Gentle',
  beginner: 'Beginner',
  intermediate: 'Intermediate',
  advanced: 'Advanced',
};

/** One exercise slot inside a workout. Either reps or seconds is set, never both. */
export type WorkoutItem = {
  exerciseId: string;
  sets: number;
  reps: number | null;
  seconds: number | null;
  restSeconds: number;
};

/** Rest days carry a step target instead of exercises. */
export type WorkoutDay = { title: string; isRest: boolean; items: WorkoutItem[] };

export function estimatedMinutes(day: WorkoutDay): number {
  let secs = 0;
  for (const it of day.items) {
    const work = it.seconds ?? (it.reps ?? 0) * 3;
    secs += it.sets * (work + it.restSeconds);
  }
  return Math.ceil(secs / 60);
}

export type Meal = {
  slot: string; // e.g. "Breakfast"
  time: string; // "08:30"
  name: string;
  portion: string;
  kcal: number;
  proteinG: number;
  tip: string;
};

export type FastingType = 'vrat' | 'untilEvening';

/** A weekly fasting day. The day's meals are swapped (engine/fasting.ts). */
export type FastingDay = {
  weekday: number; // 0 = Monday
  type: FastingType;
  breakAt: string | null; // untilEvening only, "HH:MM"
};

export const DEFAULT_BREAK_AT = '18:00';
export const breakTime = (f: FastingDay) => f.breakAt ?? DEFAULT_BREAK_AT;

export type CurrentPlan = {
  version: number;
  createdAt: string; // ISO 8601
  level: Level;
  week: number; // since start, 1-based
  calorieTarget: number;
  proteinTargetG: number;
  stepTarget: number;
  waterMl: number;
  /** 7 entries, index 0 = Monday. */
  weekWorkouts: WorkoutDay[];
  /** 7 days of meals, index 0 = Monday. */
  weekMeals: Meal[][];
  /** Standing instructions the coach must respect ("travelling until Sunday"). */
  notes: string[];
  /** At most one rule per weekday, sorted by weekday. */
  fasting: FastingDay[];
};

export const fastingOn = (plan: CurrentPlan, weekday: number) => plan.fasting.find((f) => f.weekday === weekday);

/** The same plan with a different set of fasting days. */
export function withFasting(plan: CurrentPlan, days: FastingDay[]): CurrentPlan {
  const fasting = days
    .map((f) => ({ ...f, breakAt: f.type === 'untilEvening' ? breakTime(f) : null }))
    .sort((a, b) => a.weekday - b.weekday);
  return { ...plan, fasting };
}
