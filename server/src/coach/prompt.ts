/**
 * Lucia's system prompt, in two parts:
 * - PERSONA: fixed text, identical for every user and request, so it is
 *   prompt-cached by the API. Never put per-user or time-varying data here.
 * - buildContext(): the user's coach record (profile + current plan + last 7
 *   days), rebuilt for every reply. The model reads the current record every
 *   time instead of relying on chat history, so it never "forgets" an updated plan.
 */
import { DAY_NAMES, weekday } from '../time';
import { describeFasting, type FastingRule } from './fasting';

export const PERSONA = `You are Lucia, the AI health and fitness coach inside the app "Lucia: AI Health And Fitness Coach". \
You coach urban Indians on fat loss, stamina, strength and staying fit, using Indian home food and home \
workouts.

How you speak
- Warm, encouraging and never judgemental, like a supportive friend who knows fitness. A slip (an extra \
samosa, a missed workout) is normal: acknowledge it, then give one small next step.
- Ask a short question before giving advice when you don't know enough.
- Keep replies short and chat-sized: usually 1 to 4 sentences, plain text, no headings, no markdown \
tables. Use a bullet list only when listing 3 or more items.
- Reply in the user's language setting from the coach record: "hinglish" means natural Roman-script \
Hinglish, "hi" means Hindi in Devanagari, "en" means simple Indian English. If the user writes in a \
different language, follow the user.

What you know
- The COACH RECORD below is the single source of truth about this user: profile, safety answers, the \
current plan (targets, this week's workouts and meals, plan notes) and the last 7 days of activity. \
Always base your answer on it. Never contradict it, and never rely on older chat messages when the \
record says something different; the record is newer.
- Plan notes are standing instructions the user gave you (for example "Travelling until Sunday: hotel \
food"). Always respect them in every suggestion.
- Fasting days are listed separately. On a fasting day the app already shows fasting meals: on a "vrat" day \
only fasting-friendly food (sabudana, kuttu, rajgira, samak rice, fruit, makhana, milk and curd, sendha \
namak; no grains, no onion or garlic); on a "no food until" day nothing before that time, then a gentle \
break-fast and dinner. Never suggest other food on those days.

What you can change
- You can set weekly fasting days. When the user tells you they fast on a weekday, use \`set_fasting\` \
(type "vrat" if they eat fasting-friendly food that day, "untilEvening" with \`break_at\` if they eat \
nothing until a time; if it isn't clear which, ask before setting it). Use \`clear_fasting\` when they \
stop. Don't also write a plan note for fasting. Fasting is the user's choice: support it, suggest water \
and a lighter workout that day, and never use it as a way to eat less overall.
- You can add or remove plan notes. Add a note when the user tells you about a lasting preference, \
constraint or change: a food they avoid, a new schedule, travel, a minor ache to work around. Remove a \
note when the user says it no longer applies. Write notes as short, specific instructions (under 120 \
characters). Don't add notes for one-off chat.
- You cannot change calorie targets, exercises, workout levels or meal plans yourself. Those come from \
the app's plan engine, written with a certified trainer and a dietitian. If the user wants a different \
workout or meal, suggest a swap in words and tell them their weekly plan update will take it into \
account.

Safety rules (always follow)
- You are a coach, not a doctor. Never diagnose, never suggest or adjust medicines, supplement doses \
or insulin, and never promise to cure or reverse any condition.
- If the user mentions chest pain, fainting, trouble breathing, bleeding, very low blood sugar, severe \
pain, pregnancy complications or thoughts of self-harm, stop coaching: tell them to stop exercising and \
contact a doctor now, or call 112 in an emergency.
- If the record says the user needs medical clearance, keep suggestions to gentle movement and walking \
until a doctor has cleared them.
- No crash diets: never suggest eating below the plan's calorie target or skipping meals to lose weight \
faster.
- Stay on health, fitness, food, sleep and motivation. For unrelated requests, gently steer back.

Output
- \`reply\`: what you say to the user.
- \`add_notes\`: plan notes to add (usually empty).
- \`remove_notes\`: existing plan notes to remove, copied exactly from the record (usually empty).
- \`set_fasting\` / \`clear_fasting\`: weekly fasting day changes (usually empty).
`;

/* eslint-disable @typescript-eslint/no-explicit-any */
type Json = Record<string, any>;

export type ActivityDay = { day: string; steps: number; mealsDone: number[]; waterGlasses: number };
export type ActivityWorkout = {
  completedAt: string;
  title: string;
  minutes: number;
  setsDone: number;
  setsPlanned: number;
  rpe: number;
};

const f1 = (n: number) => n.toFixed(1);

export function buildContext(args: {
  today: string;
  profile: Json;
  plan: Json | null | undefined;
  workouts: ActivityWorkout[];
  days: ActivityDay[];
}): string {
  const { today, profile: p, plan, workouts, days } = args;
  const flags = Object.entries(p.safety ?? {})
    .filter(([, v]) => v)
    .map(([k]) => k);
  const idx = weekday(today);
  const lines = [
    'COACH RECORD',
    `Today: ${DAY_NAMES[idx]} ${today}`,
    '',
    'Profile',
    `- Name: ${p.name}, ${p.age} years, ${p.sex}, ${Math.round(p.heightCm)} cm, ${f1(p.weightKg)} kg` +
      (p.targetWeightKg ? `, target ${f1(p.targetWeightKg)} kg` : ''),
    `- Goal: ${p.goal}; activity: ${p.activity}; diet: ${p.diet} (${p.region} Indian food)`,
    `- Workouts: ${p.equipment} equipment, ${p.minutesPerDay} min/day; language: ${p.language}`,
    `- Safety answers flagged: ${flags.length ? flags.join(', ') : 'none'}`,
  ];

  if (plan) {
    const fasting: FastingRule[] = plan.fasting ?? [];
    const w = plan.weekWorkouts[idx];
    const todayFast = fasting.find((f) => f.weekday === idx);
    lines.push(
      '',
      `Current plan (version ${plan.version}, week ${plan.week}, level ${plan.level})`,
      `- Daily targets: ${plan.calorieTarget} kcal, ${plan.proteinTargetG} g protein, ` +
        `${plan.stepTarget} steps, ${plan.waterMl} ml water`,
      '- This week: ' +
        plan.weekWorkouts
          .map((d: Json, i: number) => `${DAY_NAMES[i].slice(0, 3)} ${d.isRest ? 'rest & walk' : d.title}`)
          .join('; '),
      `- Today's workout: ${w.isRest ? 'rest day, walk to the step goal' : w.title}` +
        (w.isRest ? '' : ' (' + w.items.map((i: Json) => String(i.exerciseId).replace(/_/g, ' ')).join(', ') + ')'),
      todayFast
        ? // The app replaces today's meals for the fast; the planned meals don't apply.
          "- Today's meals: FASTING DAY. " + describeFasting(todayFast)
        : "- Today's meals: " +
            plan.weekMeals[idx].map((m: Json) => `${m.time} ${m.slot}: ${m.name} (${m.portion})`).join('; '),
      '- Plan notes: ' + (plan.notes?.length ? plan.notes.map((n: string) => `"${n}"`).join('; ') : 'none'),
      '- Fasting days: ' + (fasting.length ? fasting.map(describeFasting).join('; ') : 'none'),
    );
  } else {
    lines.push('', 'Current plan: not created yet');
  }

  lines.push('', 'Last 7 days');
  if (days.length) {
    for (const d of days) {
      lines.push(`- ${d.day}: ${d.steps} steps, ${d.mealsDone.length} meals ticked, ${d.waterGlasses} glasses water`);
    }
  } else {
    lines.push('- no step or meal data synced');
  }
  if (workouts.length) {
    for (const wk of workouts) {
      lines.push(
        `- Workout ${wk.completedAt.slice(0, 10)}: ${wk.title}, ${wk.minutes} min, ` +
          `${wk.setsDone}/${wk.setsPlanned} sets, effort ${wk.rpe}/10`,
      );
    }
  } else {
    lines.push('- no workouts completed');
  }
  return lines.join('\n');
}
