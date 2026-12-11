/**
 * API schemas.
 *
 * Field names are camelCase on purpose: they mirror the app's models
 * (app/src/models) exactly, so the same JSON travels between phone, API and
 * database without translation. Objects are strict: unknown fields are
 * rejected, so typos or tampering fail loudly.
 */
import { z } from 'zod';

import { HHMM } from './time';

const PHONE = /^\+91[6-9]\d{9}$/;

/** "98765 43210", "9876543210" or "+919876543210" -> "+919876543210". */
export const Phone = z.string().transform((v, ctx) => {
  let d = v.replace(/[\s-]/g, '');
  if (/^[6-9]\d{9}$/.test(d)) d = '+91' + d;
  if (!PHONE.test(d)) {
    ctx.addIssue({ code: 'custom', message: 'must be an Indian mobile number (+91 followed by 10 digits)' });
    return z.NEVER;
  }
  return d;
});

// ----------------------------------------------------------------------------- auth

export const OtpRequest = z.strictObject({ phone: Phone });
export const OtpVerify = z.strictObject({ phone: Phone, code: z.string().regex(/^\d{6}$/) });
export const RefreshRequest = z.strictObject({ refresh_token: z.string().min(20).max(200) });

// ----------------------------------------------------------------------------- profile

export const SafetyScreen = z.strictObject({
  chestPain: z.boolean().default(false),
  dizziness: z.boolean().default(false),
  pregnant: z.boolean().default(false),
  recentSurgery: z.boolean().default(false),
  jointInjury: z.boolean().default(false),
  heartCondition: z.boolean().default(false),
});

export const Goal = z.enum(['fatLoss', 'stamina', 'strength', 'stayFit']);
export const Activity = z.enum(['sedentary', 'light', 'moderate', 'active']);
export const Diet = z.enum(['veg', 'eggetarian', 'nonVeg', 'vegan']);
export const Region = z.enum(['north', 'south', 'west', 'east']);
export const Equipment = z.enum(['none', 'dumbbells', 'gym']);
export const Language = z.enum(['en', 'hi', 'hinglish']);

export const Profile = z.strictObject({
  name: z.string().trim().min(1).max(60),
  age: z.number().int().min(16).max(80),
  sex: z.enum(['male', 'female']),
  heightCm: z.number().min(120).max(230),
  weightKg: z.number().min(30).max(250),
  targetWeightKg: z.number().min(30).max(250).nullish().transform((v) => v ?? null),
  goal: Goal,
  activity: Activity,
  diet: Diet,
  region: Region,
  equipment: Equipment,
  minutesPerDay: z.number().int().min(10).max(90),
  pushUpsInOneMinute: z.number().int().min(0).max(150).default(0),
  safety: SafetyScreen.default({
    chestPain: false,
    dizziness: false,
    pregnant: false,
    recentSurgery: false,
    jointInjury: false,
    heartCondition: false,
  }),
  language: Language.default('hinglish'),
});
export type Profile = z.infer<typeof Profile>;

// ----------------------------------------------------------------------------- plan

export const WorkoutItem = z.strictObject({
  exerciseId: z.string().max(40),
  sets: z.number().int().min(1).max(10),
  reps: z.number().int().min(1).max(100).nullish().transform((v) => v ?? null),
  seconds: z.number().int().min(5).max(600).nullish().transform((v) => v ?? null),
  restSeconds: z.number().int().min(0).max(300).default(30),
});

export const WorkoutDay = z.strictObject({
  title: z.string().max(60),
  isRest: z.boolean().default(false),
  items: z.array(WorkoutItem).max(20).default([]),
});

export const Meal = z.strictObject({
  slot: z.string().max(30),
  time: z.string().regex(/^\d{2}:\d{2}$/),
  name: z.string().max(120),
  portion: z.string().max(80),
  kcal: z.number().int().min(0).max(3000),
  proteinG: z.number().int().min(0).max(300),
  tip: z.string().max(200).default(''),
});

/**
 * A weekly fasting day. The app swaps that day's meals:
 * - "vrat": fasting-friendly foods all day (sabudana, kuttu, fruit, makhana…)
 * - "untilEvening": nothing until breakAt, then a gentle break-fast and dinner
 */
export const FastingDay = z.strictObject({
  weekday: z.number().int().min(0).max(6), // 0 = Monday
  type: z.enum(['vrat', 'untilEvening']),
  breakAt: z.string().regex(HHMM).nullish().transform((v) => v ?? null),
});
export type FastingDay = z.infer<typeof FastingDay>;

export const CurrentPlan = z.strictObject({
  version: z.number().int().min(1),
  createdAt: z.iso.datetime({ offset: true }),
  level: z.enum(['gentle', 'beginner', 'intermediate', 'advanced']),
  week: z.number().int().min(1),
  calorieTarget: z.number().int().min(800).max(6000),
  proteinTargetG: z.number().int().min(0).max(400),
  stepTarget: z.number().int().min(0).max(50000),
  waterMl: z.number().int().min(0).max(10000),
  weekWorkouts: z.array(WorkoutDay).length(7),
  weekMeals: z.array(z.array(Meal).max(12)).length(7),
  notes: z.array(z.string().max(200)).max(30).default([]),
  fasting: z
    .array(FastingDay)
    .max(7)
    .default([])
    .refine((v) => new Set(v.map((f) => f.weekday)).size === v.length, 'only one fasting rule per weekday')
    .transform((v) => [...v].sort((a, b) => a.weekday - b.weekday)),
});
export type CurrentPlan = z.infer<typeof CurrentPlan>;

// ----------------------------------------------------------------------------- logs

export const WorkoutLogIn = z.strictObject({
  completedAt: z.iso.datetime({ offset: true }),
  title: z.string().max(80),
  minutes: z.number().int().min(0).max(600),
  setsDone: z.number().int().min(0).max(200),
  setsPlanned: z.number().int().min(0).max(200),
  rpe: z.number().int().min(1).max(10),
});

export const DayLogIn = z.strictObject({
  steps: z.number().int().min(0).max(150000).default(0),
  mealsDone: z.array(z.number().int().min(0).max(20)).max(12).default([]),
  waterGlasses: z.number().int().min(0).max(40).default(0),
});

export const ConsentIn = z.strictObject({ version: z.string().max(16) });

export const ChatIn = z.strictObject({ message: z.string().min(1).max(2000) });

export const CallSettingsIO = z.strictObject({
  enabled: z.boolean().default(true),
  dailyTime: z.string().regex(HHMM, 'must be HH:MM (24-hour)').default('19:00'),
  recordConsent: z.boolean().default(false),
});

export const StartCallIn = z.strictObject({ kind: z.enum(['daily', 'onboarding']) });
