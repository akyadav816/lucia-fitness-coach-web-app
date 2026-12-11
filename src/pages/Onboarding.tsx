/**
 * Onboarding, one question per step (same questions and rules as the Android app).
 *
 * Users can also click "Call Lucia" on the first step: the onboarding call
 * pre-fills these answers, and the user still checks every step, including
 * the safety question, before the plan is built.
 */
import {
  ArrowLeft,
  Bandage,
  Bike,
  Building2,
  CircleCheck,
  Dumbbell,
  Egg,
  Fish,
  Flame,
  Footprints,
  Heart,
  House,
  Info,
  Languages,
  Leaf,
  Mars,
  Phone,
  ShieldAlert,
  Sofa,
  Sprout,
  UtensilsCrossed,
  Venus,
  Zap,
  type LucideIcon,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router';

import { ask } from '../components/dialogs';
import { OptionCard, WheelPicker } from '../components/pickers';
import { Button, Chip, Divider, InfoCard, LuciaAvatar, Segmented, T, type Tone } from '../components/ui';
import {
  anySafetyFlag,
  dietLabel,
  goalLabel,
  needsClearance,
  noSafetyFlags,
  type ActivityLevel,
  type DietType,
  type Equipment,
  type Goal,
  type Language,
  type Profile,
  type Region,
  type SafetyScreen,
  type Sex,
} from '../models/profile';
import { takeDraft } from '../state/draft';
import { coach } from '../state/hooks';
import { APP_NAME, COACH_NAME } from '../theme';

type Step =
  | 'name'
  | 'language'
  | 'sex'
  | 'age'
  | 'height'
  | 'weight'
  | 'goal'
  | 'target'
  | 'activity'
  | 'diet'
  | 'region'
  | 'workouts'
  | 'safety'
  | 'fitness';
const ALL_STEPS: Step[] = [
  'name',
  'language',
  'sex',
  'age',
  'height',
  'weight',
  'goal',
  'target',
  'activity',
  'diet',
  'region',
  'workouts',
  'safety',
  'fitness',
];

const LB_PER_KG = 2.20462;
const CM_PER_INCH = 2.54;
const range = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const round1 = (v: number) => Math.round(v * 10) / 10;

const QUESTIONS: Record<Step, [string, string]> = {
  name: [`What should ${COACH_NAME} call you?`, "She'll use your name on calls and in chat."],
  language: [`Which language should ${COACH_NAME} speak?`, 'For calls and chat. You can change it later.'],
  sex: ["What's your sex?", 'Used only to work out how much energy your body needs.'],
  age: ['How old are you?', 'Your age changes your daily calorie needs.'],
  height: ['How tall are you?', 'Used with your weight to set your targets.'],
  weight: ['What do you weigh today?', `This is your starting point. Only you and ${COACH_NAME} see it.`],
  goal: ["What's your main goal?", `Pick one. ${COACH_NAME} builds your plan around it.`],
  target: ['What weight would you like to reach?', 'Pick something realistic. You can change it later.'],
  activity: ['How active is a normal day?', 'Not counting workouts. This sets your calorie target.'],
  diet: ['How do you eat?', `${COACH_NAME} only suggests food that fits.`],
  region: ['Which home food do you enjoy most?', 'Your meal plan uses dishes you already know.'],
  workouts: ['How will you work out?', 'What you have at hand, and how much time a day.'],
  safety: [
    'Do any of these apply to you right now?',
    'For your safety. If any do, we start gently and ask you to check with a doctor first.',
  ],
  fitness: ['Quick fitness check', 'How many push-ups (or knee push-ups) can you do in one minute?'],
};

export default function Onboarding() {
  const navigate = useNavigate();
  const [index, setIndex] = useState(0);
  const [saving, setSaving] = useState(false);

  const [name, setName] = useState('');
  const [language, setLanguage] = useState<Language>('hinglish');
  const [sex, setSex] = useState<Sex | null>(null);
  const [age, setAge] = useState(28);
  const [heightCm, setHeightCm] = useState(165);
  const [heightUnit, setHeightUnit] = useState<'cm' | 'ftin'>('cm');
  const [weightKg, setWeightKg] = useState(70);
  const [weightUnit, setWeightUnit] = useState<'kg' | 'lb'>('kg');
  const [goal, setGoal] = useState<Goal>('fatLoss');
  const [targetKg, setTargetKg] = useState<number | null>(null);
  const [activity, setActivity] = useState<ActivityLevel>('sedentary');
  const [diet, setDiet] = useState<DietType>('veg');
  const [region, setRegion] = useState<Region>('north');
  const [equipment, setEquipment] = useState<Equipment>('none');
  const [minutes, setMinutes] = useState(30);
  const [safety, setSafety] = useState<SafetyScreen>(noSafetyFlags);
  const [noneOfThese, setNoneOfThese] = useState(false);
  const [pushups, setPushups] = useState(0);

  /** The target-weight question is only asked for fat loss. */
  const steps = useMemo(() => ALL_STEPS.filter((s) => s !== 'target' || goal === 'fatLoss'), [goal]);
  const step = steps[index];
  const last = index === steps.length - 1;

  /** Healthy weight range for the height (BMI 18.5–24.9), in kg. */
  const m = heightCm / 100;
  const [low, high] = [18.5 * m * m, 24.9 * m * m];
  // Suggest the top of the healthy range when far above it, otherwise 5 kg less
  // (not below the healthy range), and always at least 1 kg under today's weight.
  const suggested = weightKg - high > 5 ? high : Math.max(low, weightKg - 5);
  const defaultTarget = clamp(Math.min(Math.round(suggested), Math.ceil(weightKg) - 1), 30, 250);

  useEffect(() => {
    document.title = `Your plan · ${APP_NAME}`;
  }, []);

  // ------------------------------------------------------------------ voice pre-fill

  useEffect(() => {
    const d = takeDraft();
    if (!d) return;
    const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
    const pick = <K extends string>(allowed: readonly K[], v: unknown) => (allowed.includes(v as K) ? (v as K) : null);
    /* eslint-disable react-hooks/set-state-in-effect -- applying a one-time hand-over from the call page */
    if (typeof d.name === 'string') setName(d.name.slice(0, 60));
    const a = num(d.age);
    if (a !== null && a >= 16 && a <= 80) setAge(Math.round(a));
    const h = num(d.heightCm);
    if (h !== null && h >= 120 && h <= 230) setHeightCm(h);
    const w = num(d.weightKg);
    if (w !== null && w >= 30 && w <= 250) setWeightKg(w);
    const tw = num(d.targetWeightKg);
    if (tw !== null && tw >= 30 && tw <= 250) setTargetKg(tw);
    const pu = num(d.pushUpsInOneMinute);
    if (pu !== null && pu >= 0 && pu <= 100) setPushups(Math.round(pu));
    const s = pick(['male', 'female'] as const, d.sex);
    if (s) setSex(s);
    const g = pick(['fatLoss', 'stamina', 'strength', 'stayFit'] as const, d.goal);
    if (g) setGoal(g);
    const act = pick(['sedentary', 'light', 'moderate', 'active'] as const, d.activity);
    if (act) setActivity(act);
    const di = pick(['veg', 'eggetarian', 'nonVeg', 'vegan'] as const, d.diet);
    if (di) setDiet(di);
    const r = pick(['north', 'south', 'west', 'east'] as const, d.region);
    if (r) setRegion(r);
    const e = pick(['none', 'dumbbells', 'gym'] as const, d.equipment);
    if (e) setEquipment(e);
    if ([15, 30, 45].includes(d.minutesPerDay as number)) setMinutes(d.minutesPerDay as number);
    const l = pick(['en', 'hi', 'hinglish'] as const, d.language);
    if (l) setLanguage(l);
    setSafety({
      chestPain: d.chestPain === true,
      dizziness: d.dizziness === true,
      heartCondition: d.heartCondition === true,
      pregnant: s === 'female' && d.pregnant === true,
      recentSurgery: d.recentSurgery === true,
      jointInjury: d.jointInjury === true,
    });
    setNoneOfThese(false); // "None of these" must still be confirmed by the user.
    /* eslint-enable react-hooks/set-state-in-effect */
    void ask(`${COACH_NAME} filled in what she heard`, 'Please check each answer before your plan is built.');
  }, []);

  const talkToLucia = async () => {
    await coach.syncNow(); // the server needs the consent before a call can start
    navigate('/call?kind=onboarding');
  };

  // ------------------------------------------------------------------ flow

  const canContinue =
    step === 'name'
      ? name.trim().length > 0
      : step === 'sex'
        ? sex !== null
        : step === 'target'
          ? targetKg === null || targetKg < weightKg
          : step === 'safety'
            ? noneOfThese || anySafetyFlag(safety)
            : true;

  const next = async () => {
    if (!canContinue || saving) return;
    // Suggest a target, also when the weight was changed since (a target must be below it).
    if (step === 'goal' && goal === 'fatLoss' && (targetKg === null || targetKg >= weightKg)) setTargetKg(defaultTarget);
    if (!last) {
      setIndex((i) => i + 1);
      return;
    }
    setSaving(true);
    const profile: Profile = {
      name: name.trim(),
      age,
      sex: sex!,
      heightCm: round1(heightCm),
      weightKg: round1(weightKg),
      targetWeightKg: goal === 'fatLoss' && targetKg !== null ? round1(targetKg) : null,
      goal,
      activity,
      diet,
      region,
      equipment,
      minutesPerDay: minutes,
      pushUpsInOneMinute: needsClearance(safety) ? 0 : pushups,
      safety,
      language,
    };
    await coach.completeOnboarding(profile); // the routes move on to home
  };

  const skipTarget = () => {
    setTargetKg(null);
    setIndex((i) => i + 1);
  };

  // ------------------------------------------------------------------ content

  const weightWheels = (kg: number, label: string, onKg: (kg: number) => void) => {
    if (weightUnit === 'lb') {
      const lb = clamp(Math.round(kg * LB_PER_KG), 67, 551);
      return (
        <div className="stack" style={{ alignItems: 'center' }}>
          <WheelPicker
            key="lb"
            label={`${label} in pounds`}
            width={140}
            labels={range(67, 551).map(String)}
            index={lb - 67}
            onChange={(i) => onKg(clamp((67 + i) / LB_PER_KG, 30, 250))}
          />
          <T v="body-medium">lb</T>
        </div>
      );
    }
    const whole = clamp(Math.floor(kg), 30, 250);
    const tenth = clamp(Math.round((kg - Math.floor(kg)) * 10), 0, 9);
    return (
      <div className="stack" style={{ alignItems: 'center' }}>
        <div className="row-flex">
          <WheelPicker
            key="kg"
            label={`${label}, kilograms`}
            width={110}
            labels={range(30, 250).map(String)}
            index={whole - 30}
            onChange={(i) => onKg(30 + i >= 250 ? 250 : 30 + i + tenth / 10)}
          />
          <T v="headline-large" as="span" aria-hidden>
            .
          </T>
          <WheelPicker
            key="kg10"
            label={`${label}, tenths of a kilogram`}
            width={70}
            labels={range(0, 9).map(String)}
            index={tenth}
            onChange={(i) => onKg(whole >= 250 ? 250 : whole + i / 10)}
          />
        </div>
        <T v="body-medium">kg</T>
      </div>
    );
  };

  const weightToggle = (
    <div className="stack mt-l" style={{ alignItems: 'center' }}>
      <Segmented
        label="Weight unit"
        options={[
          { key: 'kg', label: 'kg' },
          { key: 'lb', label: 'lb' },
        ]}
        value={weightUnit}
        onChange={setWeightUnit}
      />
    </div>
  );

  const options = <K extends string>(items: [K, LucideIcon, string, string?][], value: K | null, set: (k: K) => void, label: string) => (
    <div role="radiogroup" aria-label={label}>
      {items.map(([k, icon, title, sub]) => (
        <OptionCard key={k} icon={icon} title={title} subtitle={sub} selected={value === k} onClick={() => set(k)} />
      ))}
    </div>
  );

  function content() {
    switch (step) {
      case 'name':
        return (
          <>
            <input
              className="field"
              value={name}
              onChange={(e) => setName(e.target.value.slice(0, 60))}
              autoFocus={!name}
              autoComplete="given-name"
              autoCapitalize="words"
              placeholder="Your first name"
              aria-label="Your first name"
            />
            <button type="button" onClick={talkToLucia} className="card gradient mt-xl" style={{ borderRadius: 20 }}>
              <span className="row-flex gap-m pad">
                <LuciaAvatar size={44} ring />
                <span className="grow">
                  <T v="title-small" as="span" style={{ display: 'block' }}>
                    Rather talk? Call {COACH_NAME}
                  </T>
                  <T v="small" as="span" color="rgba(255,255,255,0.9)" style={{ display: 'block' }}>
                    A friendly 10–15 minute call. She fills in these answers for you to check.
                  </T>
                </span>
                <Phone size={24} aria-hidden />
              </span>
            </button>
          </>
        );
      case 'language':
        return options<Language>(
          [
            ['hinglish', Languages, 'Hinglish', '"Chalo, aaj ka workout shuru karte hain!"'],
            ['hi', Languages, 'हिंदी (Hindi)', '"चलिए, आज का वर्कआउट शुरू करते हैं!"'],
            ['en', Languages, 'English', '"Let\'s start today\'s workout!"'],
          ],
          language,
          setLanguage,
          'Language',
        );
      case 'sex':
        return options<Sex>(
          [
            ['female', Venus, 'Female'],
            ['male', Mars, 'Male'],
          ],
          sex,
          (s) => {
            setSex(s);
            if (s === 'male') setSafety((x) => ({ ...x, pregnant: false }));
          },
          'Sex',
        );
      case 'age':
        return (
          <>
            <WheelPicker label="Age in years" labels={range(16, 80).map(String)} index={age - 16} onChange={(i) => setAge(16 + i)} />
            <T v="body-medium" center>
              years
            </T>
          </>
        );
      case 'height': {
        const inches = clamp(Math.round(heightCm / CM_PER_INCH), 48, 90);
        return (
          <>
            {heightUnit === 'cm' ? (
              <WheelPicker
                key="cm"
                label="Height in centimetres"
                width={160}
                labels={range(120, 230).map((h) => `${h} cm`)}
                index={clamp(Math.round(heightCm), 120, 230) - 120}
                onChange={(i) => setHeightCm(120 + i)}
              />
            ) : (
              <WheelPicker
                key="ftin"
                label="Height in feet and inches"
                width={160}
                labels={range(48, 90).map((i) => `${Math.floor(i / 12)}′ ${i % 12}″`)}
                index={inches - 48}
                onChange={(i) => setHeightCm((48 + i) * CM_PER_INCH)}
              />
            )}
            <div className="stack mt-l" style={{ alignItems: 'center' }}>
              <Segmented
                label="Height unit"
                options={[
                  { key: 'cm', label: 'cm' },
                  { key: 'ftin', label: 'ft / in' },
                ]}
                value={heightUnit}
                onChange={setHeightUnit}
              />
            </div>
          </>
        );
      }
      case 'weight':
        return (
          <>
            {weightWheels(weightKg, 'Weight', setWeightKg)}
            {weightToggle}
          </>
        );
      case 'goal':
        return options<Goal>(
          [
            ['fatLoss', Flame, goalLabel.fatLoss, 'Lose weight steadily, without crash diets'],
            ['stamina', Footprints, goalLabel.stamina, 'Walk, climb and play without getting tired'],
            ['strength', Dumbbell, goalLabel.strength, 'Build strength and muscle at home or the gym'],
            ['stayFit', Heart, goalLabel.stayFit, 'Keep active, eat well and feel good'],
          ],
          goal,
          setGoal,
          'Goal',
        );
      case 'target': {
        const target = targetKg ?? defaultTarget;
        const rangeText = `${Math.round(low)}–${Math.round(high)} kg`;
        const [icon, tone, title, text]: [LucideIcon, Tone, string, string] =
          target >= weightKg
            ? [
                Info,
                'warn',
                `Pick a number below ${weightKg.toFixed(1)} kg`,
                "For fat loss, the target should be lower than today's weight. Or go back and choose another goal.",
              ]
            : target < low
              ? [
                  Info,
                  'warn',
                  "That's below the healthy range",
                  `For your height, a healthy weight is about ${rangeText}. ${COACH_NAME} suggests aiming for at least ${Math.round(low)} kg.`,
                ]
              : [
                  CircleCheck,
                  'calm',
                  `Within the healthy range for your height (${rangeText})`,
                  `At a steady, safe pace of 0.5 kg a week, that's about ${Math.ceil((weightKg - target) / 0.5)} weeks.`,
                ];
        return (
          <>
            <InfoCard icon={icon} tone={tone} title={title} text={text} role="status" />
            <Button kind="text" label="I don't have a target" onClick={skipTarget} className="mt-s" />
            {weightWheels(target, 'Target weight', setTargetKg)}
            {weightToggle}
          </>
        );
      }
      case 'activity':
        return options<ActivityLevel>(
          [
            ['sedentary', Sofa, 'Mostly sitting', 'Desk job, little walking'],
            ['light', Footprints, 'Lightly active', 'Some walking, on my feet now and then'],
            ['moderate', Bike, 'Moderately active', 'Exercise 2–3 times a week'],
            ['active', Zap, 'Very active', 'Exercise 4+ times a week, or a physical job'],
          ],
          activity,
          setActivity,
          'Activity',
        );
      case 'diet':
        return options<DietType>(
          [
            ['veg', Leaf, dietLabel.veg, 'No meat, fish or eggs'],
            ['eggetarian', Egg, dietLabel.eggetarian, 'Vegetarian, plus eggs'],
            ['nonVeg', Fish, dietLabel.nonVeg, 'Chicken, fish, eggs and more'],
            ['vegan', Sprout, dietLabel.vegan, 'No animal products, including dairy'],
          ],
          diet,
          setDiet,
          'Diet',
        );
      case 'region':
        return options<Region>(
          [
            ['north', UtensilsCrossed, 'North Indian', 'Roti, dal, sabzi, rajma, paneer'],
            ['south', UtensilsCrossed, 'South Indian', 'Idli, dosa, sambar, rice, poriyal'],
            ['west', UtensilsCrossed, 'West Indian', 'Poha, thepla, bhakri, dal'],
            ['east', UtensilsCrossed, 'East Indian', 'Rice, dal, fish curry, chura'],
          ],
          region,
          setRegion,
          'Home food',
        );
      case 'workouts':
        return (
          <>
            {options<Equipment>(
              [
                ['none', House, 'At home, no equipment', 'Bodyweight moves in a small space'],
                ['dumbbells', Dumbbell, 'At home with dumbbells', 'A pair of dumbbells is enough'],
                ['gym', Building2, 'At a gym', 'Machines and free weights'],
              ],
              equipment,
              setEquipment,
              'Equipment',
            )}
            <T v="title-small" as="h3" className="mt-l mb-s">
              Time per day
            </T>
            <div className="row-flex gap-s" role="group" aria-label="Time per day">
              {[15, 30, 45].map((mins) => (
                <Chip key={mins} label={`${mins} min`} selected={minutes === mins} onClick={() => setMinutes(mins)} />
              ))}
            </div>
          </>
        );
      case 'safety': {
        const items: [keyof SafetyScreen, string][] = [
          ['chestPain', 'Chest pain during activity'],
          ['dizziness', 'Dizziness or fainting'],
          ['heartCondition', 'A heart condition'],
          ...(sex === 'female' ? ([['pregnant', 'Pregnant, or gave birth recently']] as [keyof SafetyScreen, string][]) : []),
          ['recentSurgery', 'Surgery in the last 6 months'],
          ['jointInjury', 'A knee, back or other joint injury'],
        ];
        return (
          <>
            <Chip
              label="None of these"
              selected={noneOfThese}
              onClick={() => {
                const v = !noneOfThese;
                setNoneOfThese(v);
                if (v) setSafety(noSafetyFlags);
              }}
            />
            <div style={{ margin: '12px 0' }}>
              <Divider />
            </div>
            <div className="row-flex wrap gap-s" role="group" aria-label="Health conditions">
              {items.map(([k, label]) => (
                <Chip
                  key={k}
                  label={label}
                  selected={safety[k]}
                  onClick={() => {
                    setSafety((x) => ({ ...x, [k]: !x[k] }));
                    if (!safety[k]) setNoneOfThese(false);
                  }}
                />
              ))}
            </div>
            {needsClearance(safety) ? (
              <InfoCard
                icon={ShieldAlert}
                tone="warn"
                title="Please check with a doctor first"
                text={`Until a doctor clears you, ${COACH_NAME} gives you a gentle mobility and walking plan only.`}
                className="mt-l"
                role="status"
              />
            ) : safety.jointInjury ? (
              <InfoCard
                icon={Bandage}
                tone="calm"
                title="We'll go easy on that joint"
                text="Your plan uses the easiest version of each move. Stop if anything hurts."
                className="mt-l"
                role="status"
              />
            ) : null}
          </>
        );
      }
      case 'fitness':
        if (needsClearance(safety)) {
          return (
            <InfoCard
              icon={ShieldAlert}
              tone="warn"
              title="Skipped for now"
              text={`Please don't do the test until a doctor has cleared you. ${COACH_NAME} will start you with gentle mobility and walking.`}
            />
          );
        }
        return (
          <>
            <WheelPicker label="Push-ups in one minute" labels={range(0, 100).map(String)} index={pushups} onChange={setPushups} />
            <T v="body-medium" center>
              push-ups
            </T>
            <T v="small" center className="mt-l">
              Not sure? Leave it at 0 and {COACH_NAME} starts you as a beginner. Stop if anything hurts.
            </T>
          </>
        );
    }
  }

  const [title, why] = QUESTIONS[step];
  return (
    <main className="onboarding">
      <header className="onboarding-top">
        <span className="brand-inline">
          <LuciaAvatar size={32} />
          <T v="title-medium" as="span">
            {APP_NAME}
          </T>
        </span>
        <div className="grow" />
        <Button kind="text" compact label="Sign out" onClick={() => void coach.signOut()} />
      </header>
      <form
        className="onboarding-card stack"
        onSubmit={(e) => {
          e.preventDefault();
          void next();
        }}
      >
        <div className="body">
          <div className="row-flex gap-m">
            <div
              className="progress-bar grow"
              role="progressbar"
              aria-label="Onboarding progress"
              aria-valuemin={1}
              aria-valuemax={steps.length}
              aria-valuenow={index + 1}
            >
              <div style={{ width: `${((index + 1) / steps.length) * 100}%` }} />
            </div>
            <T v="label-medium" muted as="span">
              {index + 1}/{steps.length}
            </T>
          </div>
          <div key={step} className="mt-xl">
            <T v="headline-small" as="h1">
              {title}
            </T>
            <T v="body-medium" muted className="mt-xs" style={{ marginBottom: 24 }}>
              {why}
            </T>
            {content()}
          </div>
        </div>
        <div className="footer">
          <div className="inner">
            {index > 0 && <Button kind="text" icon={ArrowLeft} label="Back" onClick={saving ? undefined : () => setIndex((i) => i - 1)} />}
            <div className="grow" />
            <Button
              type="submit"
              label={last ? 'Build my plan' : 'Continue'}
              disabled={!canContinue}
              busy={saving}
              style={{ minWidth: 160 }}
            />
          </div>
        </div>
      </form>
    </main>
  );
}
