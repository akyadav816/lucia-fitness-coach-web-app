/**
 * Activity and adherence logs: filled in automatically where possible
 * (Health Connect, the workout player), never by asking the user to type.
 */

/** The phone's local calendar day, "yyyy-mm-dd". */
export function dayKey(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** 0 = Monday … 6 = Sunday, local time. */
export const weekdayIndex = (d: Date) => (d.getDay() + 6) % 7;

export function addDays(d: Date, n: number): Date {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
}

export const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());

export type WorkoutLog = {
  completedAt: string; // ISO 8601, UTC
  title: string;
  minutes: number;
  setsDone: number;
  setsPlanned: number;
  /** Rate of perceived exertion, 1–10, asked after the session. */
  rpe: number;
};

export type DayLog = {
  day: string; // yyyy-mm-dd
  steps: number;
  mealsDone: number[]; // indexes into that day's meals
  waterGlasses: number;
};

export const emptyDay = (day: string): DayLog => ({ day, steps: 0, mealsDone: [], waterGlasses: 0 });
