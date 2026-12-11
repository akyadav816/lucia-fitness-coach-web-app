/**
 * Weekly fasting days, set by the user (Plan screen) or by Lucia (chat/call).
 *
 * Stored in the plan as `fasting: [{weekday, type, breakAt}]` (schemas.FastingDay).
 * The app turns a fasting day's meals into vrat food, or "nothing until breakAt,
 * then break-fast and dinner"; Lucia's context says so, so her food suggestions
 * match what the user sees.
 *
 * Lucia never writes the plan directly: she proposes `set_fasting` /
 * `clear_fasting` in her structured output and this module validates and
 * applies them, the same as plan notes.
 */
import { z } from 'zod';

import { DAY_NAMES, HHMM } from '../time';

export const DEFAULT_BREAK_AT = '18:00';

export const Day = z.enum(DAY_NAMES);

export const FastingSet = z.object({
  day: Day,
  type: z
    .enum(['vrat', 'untilEvening'])
    .describe('"vrat": fasting-friendly foods all day (phalahar). "untilEvening": no food until break_at, then break the fast.'),
  break_at: z
    .string()
    .nullable()
    .describe('untilEvening only: when the fast ends, 24-hour "HH:MM" (default 18:00). null for vrat.'),
});
export type FastingSet = z.infer<typeof FastingSet>;

export type FastingRule = { weekday: number; type: 'vrat' | 'untilEvening'; breakAt: string | null };

function cleanBreakAt(v: string | null | undefined): string {
  return v && HHMM.test(v) && v >= '10:00' && v <= '22:00' ? v : DEFAULT_BREAK_AT;
}

/** Apply validated fasting changes to the plan in place. Returns true if anything changed. */
export function applyFastingChanges(
  plan: Record<string, unknown>,
  setFasting: readonly FastingSet[],
  clearDays: readonly string[],
): boolean {
  const rules = new Map<number, FastingRule>();
  for (const f of (plan.fasting as FastingRule[] | undefined) ?? []) rules.set(f.weekday, { ...f });
  const before = JSON.stringify([...rules.entries()].sort((a, b) => a[0] - b[0]));

  for (const d of clearDays) {
    const i = DAY_NAMES.indexOf(d as (typeof DAY_NAMES)[number]);
    if (i >= 0) rules.delete(i);
  }
  for (const s of setFasting) {
    const wd = DAY_NAMES.indexOf(s.day);
    if (wd < 0) continue;
    rules.set(wd, { weekday: wd, type: s.type, breakAt: s.type === 'untilEvening' ? cleanBreakAt(s.break_at) : null });
  }
  const sorted = [...rules.entries()].sort((a, b) => a[0] - b[0]);
  if (JSON.stringify(sorted) === before) return false;
  plan.fasting = sorted.map(([, r]) => r);
  return true;
}

export function describeFasting(rule: FastingRule): string {
  const day = DAY_NAMES[rule.weekday];
  if (rule.type === 'vrat') {
    return `${day}: vrat (fasting-friendly food only: sabudana, kuttu, rajgira, samak, fruit, makhana, milk/curd)`;
  }
  return `${day}: no food until ${rule.breakAt || DEFAULT_BREAK_AT}, then break-fast and dinner`;
}
