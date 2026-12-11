/**
 * Meals for a day, with the user's weekly fasting days applied.
 *
 * - No fasting rule: the planned meals.
 * - "vrat": every slot becomes a vrat dish (sabudana, kuttu, rajgira, samak,
 *   fruit, makhana…), sized to the same share of the calorie target.
 * - "untilEvening": nothing before the break time, then "break the fast"
 *   (water, dates, fruit), the day's planned lunch as the main meal, and the
 *   planned dinner as a light dinner if there's time before 22:30.
 *
 * Fasting is the user's choice; the app supports it but never uses it to cut
 * calories further than the fast itself.
 */
import { SLOTS, allowedFor, slotInfo, vratDishes } from '../content/meals';
import { breakTime, fastingOn, type CurrentPlan, type FastingDay, type Meal } from '../models/plan';
import type { Profile } from '../models/profile';
import { portioned } from './planEngine';

export function mealsForDay(plan: CurrentPlan, profile: Profile, weekday: number): Meal[] {
  const planned = plan.weekMeals[weekday];
  const rule = fastingOn(plan, weekday);
  if (!rule) return planned;
  return rule.type === 'vrat' ? vratMeals(plan, profile, weekday) : untilEvening(planned, breakTime(rule));
}

function vratMeals(plan: CurrentPlan, p: Profile, weekday: number): Meal[] {
  return SLOTS.map((slot, si) => {
    const options = vratDishes.filter((d) => d.slot === slot && allowedFor(d, p.diet));
    const d = options[(weekday + si) % options.length];
    const info = slotInfo[slot];
    const m = portioned(d, plan.calorieTarget * info.share);
    return { slot: info.label, time: info.time, ...m }; // the fasting card already explains vrat food
  });
}

const minutes = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
};
const hhmm = (mins: number) => `${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`;

function untilEvening(planned: Meal[], breakAt: string): Meal[] {
  const start = minutes(breakAt);
  const lunch = planned.find((m) => m.slot === slotInfo.lunch.label) ?? planned[planned.length - 1];
  const dinner = planned.find((m) => m.slot === slotInfo.dinner.label);
  const meals: Meal[] = [
    {
      slot: 'Break the fast',
      time: hhmm(start),
      name: 'Water, then 2 dates and a fruit',
      portion: '1 glass + 2 dates + 1 fruit',
      kcal: 150,
      proteinG: 2,
      tip: 'Break gently: water first, then something light',
    },
    { ...lunch, slot: 'Main meal', time: hhmm(start + 45) },
  ];
  const last = Math.min(start + 150, 22 * 60 + 30);
  if (dinner && last - (start + 45) >= 90) meals.push({ ...dinner, slot: 'Light dinner', time: hhmm(last) });
  return meals;
}

export function fastingTitle(f: FastingDay): string {
  return f.type === 'vrat' ? 'Fasting day: vrat food' : `Fasting day: no food until ${breakTime(f)}`;
}

export function fastingSubtitle(f: FastingDay): string {
  return f.type === 'vrat'
    ? 'Meals are vrat-friendly: no grains, onion or garlic; sendha namak.'
    : `Break the fast gently at ${breakTime(f)}, then a main meal. Drink water if your fast allows.`;
}
