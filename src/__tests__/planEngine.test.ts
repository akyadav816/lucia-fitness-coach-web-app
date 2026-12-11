import { exerciseById } from '../content/exercises';
import { vratDishes } from '../content/meals';
import { mealsForDay } from '../engine/fasting';
import {
  calorieTarget,
  createPlan,
  fmtQuarter,
  initialLevel,
  progressWeek,
  proteinTarget,
  stepTarget,
  waterTargetMl,
} from '../engine/planEngine';
import { RED_FLAG_MESSAGE, containsRedFlag } from '../engine/safety';
import { estimatedMinutes, withFasting } from '../models/plan';
import { noSafetyFlags, type Profile } from '../models/profile';

export const profile = (o: Partial<Profile> = {}): Profile => ({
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
  pushUpsInOneMinute: 8,
  safety: noSafetyFlags,
  language: 'hinglish',
  ...o,
});

describe('targets', () => {
  it('uses Mifflin–St Jeor with a 500 kcal deficit for fat loss, rounded to 50', () => {
    // BMR = 10*68 + 6.25*160 - 5*30 - 161 = 1369; x1.375 = 1882; -500 = 1382 -> 1400
    expect(calorieTarget(profile())).toBe(1400);
  });

  it('never goes below the floor, and never a deficit when pregnant', () => {
    expect(calorieTarget(profile({ weightKg: 40, heightCm: 145, age: 60, activity: 'sedentary' }))).toBe(1200);
    const p = profile({ safety: { ...noSafetyFlags, pregnant: true } });
    expect(calorieTarget(p)).toBe(1900);
  });

  it('caps protein with a BMI-25 reference weight', () => {
    expect(proteinTarget(profile())).toBe(90); // BMI 26.6 -> 64 kg ref x1.4
    expect(proteinTarget(profile({ weightKg: 150, heightCm: 200, goal: 'strength' }))).toBe(140);
  });

  it('sets steps by activity and water by weight', () => {
    expect(stepTarget(profile({ activity: 'sedentary' }))).toBe(5000);
    expect(waterTargetMl(profile())).toBe(2500);
  });
});

describe('levels and workouts', () => {
  it('chooses the starting level from safety, activity and push-ups', () => {
    expect(initialLevel(profile({ safety: { ...noSafetyFlags, chestPain: true } }))).toBe('gentle');
    expect(initialLevel(profile({ pushUpsInOneMinute: 2 }))).toBe('beginner');
    expect(initialLevel(profile())).toBe('intermediate');
    expect(initialLevel(profile({ activity: 'active', pushUpsInOneMinute: 25 }))).toBe('advanced');
  });

  it('builds 7 days with only known exercises, rest days and a gentle plan for clearance', () => {
    const plan = createPlan(profile());
    expect(plan.weekWorkouts).toHaveLength(7);
    for (const d of plan.weekWorkouts) for (const i of d.items) expect(exerciseById[i.exerciseId]).toBeDefined();
    expect(plan.weekWorkouts.filter((d) => !d.isRest)).toHaveLength(4);
    expect(estimatedMinutes(plan.weekWorkouts[0])).toBeGreaterThan(10);

    const gentle = createPlan(profile({ safety: { ...noSafetyFlags, heartCondition: true } }));
    expect(gentle.level).toBe('gentle');
    expect(gentle.notes).toContain('Gentle plan only until a doctor clears exercise.');
  });

  it('uses only the easiest variations for a joint injury', () => {
    const plan = createPlan(profile({ safety: { ...noSafetyFlags, jointInjury: true } }));
    for (const d of plan.weekWorkouts) for (const i of d.items) expect(exerciseById[i.exerciseId].easierId).toBeUndefined();
  });
});

describe('meals', () => {
  it('gives 6 meals a day that fit the diet, near the calorie target', () => {
    const p = profile({ diet: 'vegan', region: 'south' });
    const plan = createPlan(p);
    for (const day of plan.weekMeals) {
      expect(day).toHaveLength(6);
      const kcal = day.reduce((a, m) => a + m.kcal, 0);
      expect(Math.abs(kcal - plan.calorieTarget) / plan.calorieTarget).toBeLessThan(0.35);
      expect(day.map((m) => m.name).join(' ')).not.toMatch(/paneer|curd|egg|chicken|fish/i);
    }
  });

  it('formats quarter portions', () => {
    expect(fmtQuarter(0.75)).toBe('¾');
    expect(fmtQuarter(1.25)).toBe('1¼');
    expect(fmtQuarter(1.5)).toBe('1½');
  });
});

describe('fasting days', () => {
  it('vrat days use vrat food only', () => {
    const p = profile();
    const plan = withFasting(createPlan(p), [{ weekday: 1, type: 'vrat', breakAt: null }]);
    const meals = mealsForDay(plan, p, 1);
    expect(meals).toHaveLength(6);
    const vrat = new Set(vratDishes.map((d) => d.name));
    for (const m of meals) expect(vrat.has(m.name)).toBe(true);
    expect(mealsForDay(plan, p, 0)).toEqual(plan.weekMeals[0]);
  });

  it('"no food until" days start at the break time', () => {
    const p = profile();
    const plan = withFasting(createPlan(p), [{ weekday: 3, type: 'untilEvening', breakAt: '17:00' }]);
    const meals = mealsForDay(plan, p, 3);
    expect(meals.map((m) => [m.slot, m.time])).toEqual([
      ['Break the fast', '17:00'],
      ['Main meal', '17:45'],
      ['Light dinner', '19:30'],
    ]);
    // A late break leaves no room for dinner.
    const late = withFasting(plan, [{ weekday: 3, type: 'untilEvening', breakAt: '21:30' }]);
    expect(mealsForDay(late, p, 3)).toHaveLength(2);
  });
});

describe('weekly progression', () => {
  const log = (rpe: number) => ({ completedAt: new Date().toISOString(), title: 'x', minutes: 20, setsDone: 10, setsPlanned: 10, rpe });

  it('steps up after a strong, comfortable week and raises the step goal', () => {
    const p = profile();
    const plan = createPlan(p);
    const r = progressWeek({
      profile: p,
      plan,
      lastWeekWorkouts: [log(5), log(5), log(6), log(5)],
      lastWeekDays: Array.from({ length: 7 }, (_, i) => ({ day: `2026-01-0${i + 1}`, steps: 9000, mealsDone: [], waterGlasses: 0 })),
    });
    expect(r.plan.level).toBe('advanced');
    expect(r.plan.week).toBe(2);
    expect(r.plan.stepTarget).toBe(plan.stepTarget + 500);
    expect(r.changes[0]).toMatch(/step up/);
  });

  it('eases off after a missed week, and never progresses a gentle plan', () => {
    const p = profile();
    const r = progressWeek({ profile: p, plan: createPlan(p), lastWeekWorkouts: [], lastWeekDays: [] });
    expect(r.plan.level).toBe('beginner');

    const g = profile({ safety: { ...noSafetyFlags, dizziness: true } });
    const gr = progressWeek({ profile: g, plan: createPlan(g), lastWeekWorkouts: [log(3), log(3), log(3)], lastWeekDays: [] });
    expect(gr.plan.level).toBe('gentle');
  });
});

describe('safety', () => {
  it('matches the same red flags as the server', () => {
    expect(containsRedFlag('Seene mein dard ho raha hai')).toBe(true);
    expect(containsRedFlag('feeling a bit tired')).toBe(false);
    expect(RED_FLAG_MESSAGE).toMatch(/112/);
  });
});
