/**
 * Rule-based plan engine.
 *
 * Plans come from rules and trainer-written templates. Lucia (the model) never
 * invents exercises, doses or calorie numbers; she can only add plan notes and
 * fasting days. Everything here is pure and unit-tested
 * (src/__tests__/planEngine.test.ts).
 */
import { exerciseById } from '../content/exercises';
import { SLOTS, allowedFor, dishes, fitsRegion, slotInfo } from '../content/meals';
import type { DayLog, WorkoutLog } from '../models/logs';
import { LEVELS, levelLabel, type CurrentPlan, type Level, type Meal, type WorkoutDay, type WorkoutItem } from '../models/plan';
import { activityMultiplier, bmi, needsClearance, type Profile } from '../models/profile';

// ---------------------------------------------------------------------------
// Nutrition targets
// ---------------------------------------------------------------------------

const round50 = (v: number) => Math.round(v / 50) * 50;

/** Mifflin–St Jeor basal metabolic rate. */
export function bmr(p: Profile): number {
  const base = 10 * p.weightKg + 6.25 * p.heightCm - 5 * p.age;
  return p.sex === 'male' ? base + 5 : base - 161;
}

export const tdee = (p: Profile) => bmr(p) * activityMultiplier[p.activity];

export function calorieTarget(p: Profile): number {
  const maintenance = tdee(p);
  // Never put pregnant users in a deficit.
  if (p.safety.pregnant) return round50(maintenance);
  const floor = p.sex === 'male' ? 1500 : 1200;
  switch (p.goal) {
    case 'fatLoss':
      return round50(Math.max(maintenance - 500, floor));
    case 'strength':
      return round50(maintenance + 200);
    default:
      return round50(maintenance);
  }
}

export function proteinTarget(p: Profile): number {
  const perKg = p.goal === 'fatLoss' || p.goal === 'strength' ? 1.4 : 1.0;
  // Use a BMI-25 reference weight for higher BMIs so targets stay realistic.
  const ref = bmi(p) > 25 ? 25 * (p.heightCm / 100) ** 2 : p.weightKg;
  return Math.min(Math.round(ref * perKg), 140);
}

export function stepTarget(p: Profile): number {
  return { sedentary: 5000, light: 6500, moderate: 8000, active: 10000 }[p.activity];
}

export const waterTargetMl = (p: Profile) => Math.round((p.weightKg * 35) / 250) * 250;

// ---------------------------------------------------------------------------
// Level and workouts
// ---------------------------------------------------------------------------

export function initialLevel(p: Profile): Level {
  if (needsClearance(p.safety)) return 'gentle';
  if (p.safety.jointInjury) return 'beginner';
  const pu = p.pushUpsInOneMinute;
  if (p.activity === 'sedentary' || pu < 5) return 'beginner';
  if (p.activity === 'active' && pu >= 20) return 'advanced';
  return 'intermediate';
}

/** Moves done for time rather than reps. */
const TIMED = new Set([
  'march', 'arm_circles', 'hip_circles', 'cat_cow', 'child_pose', 'knee_plank',
  'plank', 'step_jack', 'jumping_jack', 'high_knees', 'mountain_climber',
]);

/** Progression ladders, easiest first. Index chosen by level. */
const LADDERS: Record<string, [string, string, string]> = {
  lower: ['chair_squat', 'squat', 'jump_squat'],
  lower2: ['glute_bridge', 'glute_bridge', 'reverse_lunge'],
  upper: ['wall_pushup', 'knee_pushup', 'pushup'],
  upper2: ['wall_pushup', 'chair_dip', 'chair_dip'],
  core: ['knee_plank', 'plank', 'plank'],
  core2: ['dead_bug', 'bird_dog', 'bird_dog'],
  cardio: ['step_jack', 'jumping_jack', 'mountain_climber'],
  cardio2: ['march', 'high_knees', 'high_knees'],
  calf: ['calf_raise', 'calf_raise', 'calf_raise'],
};

/** Follow the easier-variation chain to the bottom. */
function easiest(id: string): string {
  let cur = id;
  while (exerciseById[cur]?.easierId) cur = exerciseById[cur].easierId!;
  return cur;
}

function pick(ladder: string, level: Level, p: Profile): string {
  const idx = level === 'gentle' || level === 'beginner' ? 0 : level === 'intermediate' ? 1 : 2;
  const id = LADDERS[ladder][idx];
  return p.safety.jointInjury ? easiest(id) : id;
}

const REPS: Record<Level, number> = { gentle: 8, beginner: 10, intermediate: 12, advanced: 15 };
const SECS: Record<Level, number> = { gentle: 20, beginner: 25, intermediate: 35, advanced: 45 };
const REST: Record<Level, number> = { gentle: 45, beginner: 40, intermediate: 30, advanced: 20 };

function item(id: string, level: Level, sets: number): WorkoutItem {
  const timed = TIMED.has(id);
  return {
    exerciseId: id,
    sets,
    reps: timed ? null : REPS[level],
    seconds: timed ? SECS[level] : null,
    restSeconds: REST[level],
  };
}

function session(title: string, ladders: string[], p: Profile, level: Level): WorkoutDay {
  const mainCount = p.minutesPerDay <= 15 ? 3 : p.minutesPerDay <= 30 ? 4 : 6;
  const sets = p.minutesPerDay <= 15 ? 2 : 3;
  const warm = [item('march', 'gentle', 1), item('arm_circles', 'gentle', 1)];
  let main = ladders.slice(0, mainCount).map((l) => item(pick(l, level, p), level, level === 'gentle' ? 1 : sets));
  // Swap in dumbbell moves for users who have them.
  if (p.equipment !== 'none' && level !== 'gentle') {
    main = [...main.slice(0, Math.max(0, main.length - 2)), item('db_goblet_squat', level, sets), item('db_row', level, sets)];
    if (p.safety.jointInjury) main = main.filter((i) => exerciseById[i.exerciseId].stresses.length === 0);
  }
  return { title, isRest: false, items: [...warm, ...main, item('child_pose', 'gentle', 1)] };
}

const gentleSession = (title: string): WorkoutDay => ({
  title,
  isRest: false,
  items: [
    item('march', 'gentle', 2),
    item('hip_circles', 'gentle', 1),
    item('wall_pushup', 'gentle', 2),
    item('glute_bridge', 'gentle', 2),
    item('calf_raise', 'gentle', 2),
    item('child_pose', 'gentle', 1),
  ],
});

const REST_DAY: WorkoutDay = { title: 'Rest & walk', isRest: true, items: [] };

export function buildWeekWorkouts(p: Profile, level: Level): WorkoutDay[] {
  if (level === 'gentle') {
    const g = gentleSession('Gentle mobility');
    return [g, REST_DAY, g, REST_DAY, g, REST_DAY, REST_DAY];
  }
  const a = session('Full body', ['lower', 'upper', 'core', 'cardio', 'lower2', 'core2'], p, level);
  const b = session('Legs & core', ['lower2', 'core2', 'lower', 'calf', 'cardio2', 'core'], p, level);
  const c = session('Cardio burn', ['cardio', 'cardio2', 'core', 'lower', 'upper2', 'core2'], p, level);
  const fourDays = level !== 'beginner';
  // Mon … Sun
  return [a, REST_DAY, b, fourDays ? c : REST_DAY, a, fourDays ? REST_DAY : c, REST_DAY];
}

// ---------------------------------------------------------------------------
// Meals
// ---------------------------------------------------------------------------

/** 1.25 -> "1¼", 0.75 -> "¾". */
export function fmtQuarter(q: number): string {
  const whole = Math.floor(q);
  const f = ['', '¼', '½', '¾'][Math.round((q - whole) * 4) % 4];
  return whole === 0 ? f : `${whole}${f}`;
}

/** Portion a dish to a share of the day's calories, in quarter steps between ×¾ and ×1½. */
export function portioned(
  d: { name: string; basePortion: string; baseKcal: number; proteinG: number; tip: string },
  wantedKcal: number,
): Pick<Meal, 'name' | 'portion' | 'kcal' | 'proteinG' | 'tip'> {
  // Small items (a drink, a fruit) keep their natural portion.
  const factor = d.baseKcal < 80 ? 1 : Math.min(1.5, Math.max(0.75, wantedKcal / d.baseKcal));
  const q = Math.round(factor * 4) / 4;
  return {
    name: d.name,
    portion: Math.abs(q - 1) < 0.01 ? d.basePortion : `${d.basePortion} (×${fmtQuarter(q)})`,
    kcal: Math.round(d.baseKcal * q),
    proteinG: Math.round(d.proteinG * q),
    tip: d.tip,
  };
}

export function buildWeekMeals(p: Profile, calories: number): Meal[][] {
  return Array.from({ length: 7 }, (_, day) =>
    SLOTS.map((slot, si) => {
      let options = dishes.filter((d) => d.slot === slot && allowedFor(d, p.diet) && fitsRegion(d, p.region));
      if (!options.length) options = dishes.filter((d) => d.slot === slot && allowedFor(d, p.diet));
      const d = options[(day + si) % options.length];
      const info = slotInfo[slot];
      return { slot: info.label, time: info.time, ...portioned(d, calories * info.share) };
    }),
  );
}

// ---------------------------------------------------------------------------
// Plan creation and weekly progression
// ---------------------------------------------------------------------------

export function createPlan(p: Profile, now: Date = new Date()): CurrentPlan {
  const level = initialLevel(p);
  const kcal = calorieTarget(p);
  return {
    version: 1,
    createdAt: now.toISOString(),
    level,
    week: 1,
    calorieTarget: kcal,
    proteinTargetG: proteinTarget(p),
    stepTarget: stepTarget(p),
    waterMl: waterTargetMl(p),
    weekWorkouts: buildWeekWorkouts(p, level),
    weekMeals: buildWeekMeals(p, kcal),
    notes: [
      ...(needsClearance(p.safety) ? ['Gentle plan only until a doctor clears exercise.'] : []),
      ...(p.safety.jointInjury ? ['Joint injury reported: easiest variations only.'] : []),
      ...(p.safety.pregnant ? ['Pregnant: no calorie deficit, no high-impact moves.'] : []),
    ],
    fasting: [],
  };
}

export type ProgressionResult = { plan: CurrentPlan; changes: string[] };

/**
 * Called once a week. Steps the plan up or eases it off based on what the user
 * actually did (sessions completed, how hard they felt, steps).
 */
export function progressWeek(args: {
  profile: Profile;
  plan: CurrentPlan;
  lastWeekWorkouts: WorkoutLog[];
  lastWeekDays: DayLog[];
  now?: Date;
}): ProgressionResult {
  const { profile, plan, lastWeekWorkouts, lastWeekDays } = args;
  const changes: string[] = [];
  const planned = plan.weekWorkouts.filter((d) => !d.isRest).length;
  const completion = planned === 0 ? 0 : lastWeekWorkouts.length / planned;
  const avgRpe = lastWeekWorkouts.length
    ? lastWeekWorkouts.reduce((a, w) => a + w.rpe, 0) / lastWeekWorkouts.length
    : 0;

  let level = plan.level;
  const locked = needsClearance(profile.safety); // stays gentle until cleared
  const cap = profile.safety.jointInjury ? 'beginner' : 'advanced';
  const idx = (l: Level) => LEVELS.indexOf(l);

  if (!locked) {
    if (completion >= 0.8 && avgRpe > 0 && avgRpe <= 6 && idx(level) < idx(cap)) {
      level = LEVELS[idx(level) + 1];
      changes.push(`Great week! Workouts step up to ${levelLabel[level]}.`);
    } else if ((completion < 0.5 || avgRpe >= 9) && idx(level) > idx('beginner')) {
      level = LEVELS[idx(level) - 1];
      changes.push(
        avgRpe >= 9
          ? `Workouts felt very hard, so we eased off to ${levelLabel[level]}.`
          : `Busy week? We eased off to ${levelLabel[level]} so it fits your life.`,
      );
    } else {
      changes.push(`Workouts stay at ${levelLabel[level]} this week.`);
    }
  }

  let steps = plan.stepTarget;
  if (lastWeekDays.length) {
    const avg = lastWeekDays.reduce((a, d) => a + d.steps, 0) / lastWeekDays.length;
    if (avg >= plan.stepTarget) {
      steps = Math.min(plan.stepTarget + 500, 12000);
      if (steps !== plan.stepTarget) changes.push(`Step goal up to ${steps} (you averaged ${Math.round(avg)}).`);
    } else if (avg < plan.stepTarget * 0.7) {
      steps = Math.max(plan.stepTarget - 500, 4000);
      if (steps !== plan.stepTarget) changes.push(`Step goal set to ${steps}, a reachable target.`);
    }
  }

  return {
    plan: {
      ...plan,
      version: plan.version + 1,
      createdAt: (args.now ?? new Date()).toISOString(),
      level,
      week: plan.week + 1,
      stepTarget: steps,
      weekWorkouts: level === plan.level ? plan.weekWorkouts : buildWeekWorkouts(profile, level),
    },
    changes,
  };
}
