/**
 * The user's profile, collected during onboarding. Together with the current
 * plan it forms the "coach record" Lucia reads before every reply or call.
 * The JSON shape is the API contract (camelCase, same as the server).
 */

export type Goal = 'fatLoss' | 'stamina' | 'strength' | 'stayFit';
export type Sex = 'male' | 'female';
export type ActivityLevel = 'sedentary' | 'light' | 'moderate' | 'active';
export type DietType = 'veg' | 'eggetarian' | 'nonVeg' | 'vegan';
export type Equipment = 'none' | 'dumbbells' | 'gym';
export type Region = 'north' | 'south' | 'west' | 'east';
export type Language = 'en' | 'hi' | 'hinglish';

export const goalLabel: Record<Goal, string> = {
  fatLoss: 'Lose fat',
  stamina: 'Build stamina',
  strength: 'Get stronger',
  stayFit: 'Stay fit & healthy',
};

export const activityLabel: Record<ActivityLevel, string> = {
  sedentary: 'Mostly sitting (desk job)',
  light: 'Light (walk a little daily)',
  moderate: 'Moderate (exercise 2–3×/week)',
  active: 'Active (exercise 4+×/week)',
};

export const activityMultiplier: Record<ActivityLevel, number> = {
  sedentary: 1.2,
  light: 1.375,
  moderate: 1.55,
  active: 1.725,
};

export const dietLabel: Record<DietType, string> = {
  veg: 'Vegetarian',
  eggetarian: 'Eggetarian',
  nonVeg: 'Non-vegetarian',
  vegan: 'Vegan',
};

export const equipmentLabel: Record<Equipment, string> = {
  none: 'No equipment (home)',
  dumbbells: 'Dumbbells at home',
  gym: 'Gym access',
};

export const regionLabel: Record<Region, string> = {
  north: 'North Indian food',
  south: 'South Indian food',
  west: 'West Indian food',
  east: 'East Indian food',
};

/** Answers to the safety screen. Any of the first five means the user should
 * get a doctor's clearance and gets the gentle plan only. */
export type SafetyScreen = {
  chestPain: boolean;
  dizziness: boolean;
  pregnant: boolean;
  recentSurgery: boolean;
  jointInjury: boolean;
  heartCondition: boolean;
};

export const noSafetyFlags: SafetyScreen = {
  chestPain: false,
  dizziness: false,
  pregnant: false,
  recentSurgery: false,
  jointInjury: false,
  heartCondition: false,
};

export const needsClearance = (s: SafetyScreen) =>
  s.chestPain || s.dizziness || s.pregnant || s.recentSurgery || s.heartCondition;
export const anySafetyFlag = (s: SafetyScreen) => needsClearance(s) || s.jointInjury;

export type Profile = {
  name: string;
  age: number;
  sex: Sex;
  heightCm: number;
  weightKg: number;
  targetWeightKg: number | null;
  goal: Goal;
  activity: ActivityLevel;
  diet: DietType;
  region: Region;
  equipment: Equipment;
  minutesPerDay: number; // 15, 30 or 45
  pushUpsInOneMinute: number; // self-test, 0 if skipped
  safety: SafetyScreen;
  language: Language;
};

export const bmi = (p: Pick<Profile, 'weightKg' | 'heightCm'>) => p.weightKg / (p.heightCm / 100) ** 2;
