/**
 * Dates in India time. Plans, day logs and weekly reports use the user's
 * calendar day in Asia/Kolkata (UTC+05:30, no daylight saving), as
 * "yyyy-mm-dd" strings. Weekdays are 0 = Monday … 6 = Sunday, like the plan.
 */

export const IST_OFFSET_MS = (5 * 60 + 30) * 60 * 1000;
export const DAY_MS = 24 * 60 * 60 * 1000;
export const DAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'] as const;
export type DayName = (typeof DAY_NAMES)[number];

const isoDate = (d: Date) => d.toISOString().slice(0, 10);

/** The India calendar day of an instant. */
export function istDay(at: Date): string {
  return isoDate(new Date(at.getTime() + IST_OFFSET_MS));
}

export function todayIst(now: Date = new Date()): string {
  return istDay(now);
}

export function addDays(day: string, n: number): string {
  return isoDate(new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY_MS));
}

/** 0 = Monday … 6 = Sunday. */
export function weekday(day: string): number {
  return (new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7;
}

export function mondayOf(day: string): string {
  return addDays(day, -weekday(day));
}

/** The instant an India calendar day starts. */
export function istStart(day: string): Date {
  return new Date(Date.parse(`${day}T00:00:00Z`) - IST_OFFSET_MS);
}

export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);
}

export function isValidDay(day: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(day) && isoDate(new Date(`${day}T00:00:00Z`)) === day;
}

export const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
