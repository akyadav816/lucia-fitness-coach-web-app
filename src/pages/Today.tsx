/** Today: greeting, plan updates, fasting and notes, today's numbers (steps, water,
 * meals, streak), the workout and the meals to tick off. */
import {
  BellRing,
  Circle,
  CircleCheck,
  Droplet,
  Dumbbell,
  Flame,
  Flower2,
  Footprints,
  MessageCircle,
  Minus,
  Moon,
  Phone,
  Pin,
  Play,
  Plus,
  TrendingUp,
  UtensilsCrossed,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router';

import { NumberPrompt } from '../components/dialogs';
import { Screen } from '../components/layout';
import { Button, Card, Divider, IconBadge, InfoCard, LuciaAvatar, ProgressRing, SectionHeader, T } from '../components/ui';
import { exerciseById } from '../content/exercises';
import { fastingSubtitle, fastingTitle } from '../engine/fasting';
import { estimatedMinutes, levelLabel } from '../models/plan';
import { trialEndsTitle, trialReminderText } from '../services/trialText';
import { useBilling, useCoach } from '../state/hooks';
import { COACH_NAME } from '../theme';

const compact = (n: number) => (n >= 10000 ? `${(n / 1000).toFixed(1)}k` : String(n));

export default function Today() {
  const s = useCoach();
  const plan = s.plan!;
  const hour = new Date().getHours();
  const greet = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const date = new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' });
  return (
    <Screen
      title={`${greet}, ${s.profile!.name}`}
      subtitle={`${date} · Week ${plan.week}`}
      docTitle="Today"
      settings
      width="wide"
      right={<Button compact icon={Phone} label={`Talk to ${COACH_NAME}`} to="/call?kind=daily" className="hide-phone" />}
    >
      <CallReminder />
      <TrialEndingBanner />
      {s.lastProgressionChanges.length > 0 && (
        <InfoCard
          icon={TrendingUp}
          title="Your plan was updated"
          text={s.lastProgressionChanges.map((c) => `• ${c}`).join('\n')}
          className="mb-m"
        />
      )}
      {s.todayFasting && (
        <InfoCard
          icon={Moon}
          tone="calm"
          title={fastingTitle(s.todayFasting)}
          text={`${fastingSubtitle(s.todayFasting)} Keep today's workout light.`}
          className="mb-m"
        />
      )}
      {plan.notes.map((n) => (
        <InfoCard key={n} icon={Pin} tone="neutral" title={n} className="mb-m" />
      ))}
      <div className="kpis">
        <StepsTile />
        <WaterCard />
        <MealsTile />
        <StreakTile />
      </div>
      <div className="today-grid">
        <section aria-labelledby="move-h">
          <SectionHeader title="Move" id="move-h" />
          <WorkoutCard />
          <CoachCard />
        </section>
        <section aria-labelledby="meals-h">
          <SectionHeader
            title="Today's meals"
            id="meals-h"
            subtitle={`${plan.calorieTarget} kcal · ${plan.proteinTargetG} g protein target`}
            action={<Button kind="text" compact label="Week plan" to="/plan" />}
          />
          <MealsList />
        </section>
      </div>
    </Screen>
  );
}

/** Today's steps against the goal, with manual entry (browsers can't read a step counter). */
function StepsTile() {
  const s = useCoach();
  const [askSteps, setAskSteps] = useState(false);
  const steps = s.today.steps;
  const target = s.plan!.stepTarget;
  return (
    <div className="kpi kpi-brand">
      <div className="row-flex gap-m">
        <ProgressRing
          value={target ? steps / target : 0}
          size={64}
          stroke={7}
          color="#FFFFFF"
          track="rgba(255,255,255,0.3)"
          label={`${steps} of ${target} steps today`}
        >
          <Footprints size={22} />
        </ProgressRing>
        <div className="grow">
          <span className="kpi-label">Steps</span>
          <span className="kpi-value">{compact(steps)}</span>
          <span className="kpi-sub">of {target.toLocaleString('en-IN')}</span>
        </div>
      </div>
      <button type="button" className="kpi-action" onClick={() => setAskSteps(true)}>
        Enter steps
      </button>
      <NumberPrompt
        open={askSteps}
        title="Steps today"
        placeholder="e.g. 6500"
        max={150_000}
        onCancel={() => setAskSteps(false)}
        onSave={(n) => {
          setAskSteps(false);
          void s.logManualSteps(n);
        }}
      />
    </div>
  );
}

function MealsTile() {
  const s = useCoach();
  const meals = s.todayMeals;
  const eaten = s.today.mealsDone.filter((i) => i < meals.length);
  const kcal = eaten.reduce((a, i) => a + meals[i].kcal, 0);
  return (
    <div className="kpi">
      <div className="row-flex gap-m">
        <IconBadge icon={UtensilsCrossed} size={44} />
        <div className="grow">
          <span className="kpi-label">Meals</span>
          <span className="kpi-value">
            {eaten.length}/{meals.length}
          </span>
          <span className="kpi-sub">
            {kcal.toLocaleString('en-IN')} / {s.plan!.calorieTarget.toLocaleString('en-IN')} kcal
          </span>
        </div>
      </div>
      <div className="progress-bar mt-m" aria-hidden>
        <div style={{ width: `${Math.min(100, (kcal / s.plan!.calorieTarget) * 100)}%` }} />
      </div>
    </div>
  );
}

function StreakTile() {
  const s = useCoach();
  return (
    <div className="kpi">
      <div className="row-flex gap-m">
        <IconBadge icon={Flame} size={44} />
        <div className="grow">
          <span className="kpi-label">Streak</span>
          <span className="kpi-value">
            {s.streak} {s.streak === 1 ? 'day' : 'days'}
          </span>
          <span className="kpi-sub">{s.streak === 0 ? 'Start it today' : 'Keep it going'}</span>
        </div>
      </div>
      <Link to="/progress" className="kpi-link">
        See progress
      </Link>
    </div>
  );
}

function WorkoutCard() {
  const s = useCoach();
  const w = s.todayWorkout!;
  const done = s.workoutDoneToday;
  if (w.isRest)
    return (
      <Card>
        <div className="row-flex gap-m pad">
          <IconBadge icon={Flower2} />
          <div className="grow">
            <T v="title-medium" as="h3">
              Rest day
            </T>
            <T v="small">Take a walk and hit your step goal.</T>
          </div>
        </div>
      </Card>
    );
  const shown = w.items.slice(0, 4);
  return (
    <Card>
      <div className="pad">
        <div className="row-flex gap-m">
          <IconBadge icon={Dumbbell} />
          <div className="grow">
            <T v="title-medium" as="h3">
              {w.title}
            </T>
            <T v="small">
              {done ? 'Done today ✓ Great work!' : `~${estimatedMinutes(w)} min · ${w.items.length} moves · ${levelLabel[s.plan!.level]}`}
            </T>
          </div>
        </div>
        <ul className="move-list">
          {shown.map((it, i) => (
            <li key={`${it.exerciseId}-${i}`}>
              <span>{exerciseById[it.exerciseId]?.name ?? it.exerciseId}</span>
              <span className="muted">
                {it.sets} × {it.reps !== null ? `${it.reps}` : `${it.seconds}s`}
              </span>
            </li>
          ))}
          {w.items.length > shown.length && <li className="muted">+ {w.items.length - shown.length} more</li>}
        </ul>
        <div className="row-flex gap-s mt-l">
          <Button icon={Play} label={done ? 'Do it again' : 'Start workout'} to={`/workout/${s.todayIndex}`} />
          <Button kind="text" label="View plan" to="/plan" />
        </div>
      </div>
    </Card>
  );
}

function CoachCard() {
  return (
    <Card className="mt-m">
      <div className="row-flex gap-m pad">
        <LuciaAvatar size={44} />
        <div className="grow">
          <T v="title-medium" as="h3">
            Ask {COACH_NAME}
          </T>
          <T v="small">Eating out, travelling or short on time? She'll adjust today's plan.</T>
        </div>
        <Button kind="tonal" compact icon={MessageCircle} label="Chat" to="/coach" />
      </div>
    </Card>
  );
}

function WaterCard() {
  const s = useCoach();
  const glasses = s.today.waterGlasses;
  const target = Math.round(s.plan!.waterMl / 250);
  return (
    <div className="kpi">
      <div className="row-flex gap-m">
        <IconBadge icon={Droplet} size={44} background="var(--secondary-container)" color="var(--on-secondary-container)" />
        <div className="grow">
          <span className="kpi-label">Water</span>
          <span className="kpi-value" aria-live="polite">
            {glasses}/{target}
          </span>
          <span className="kpi-sub">glasses</span>
        </div>
      </div>
      <div className="row-flex gap-s mt-m">
        <button type="button" className="kpi-step" aria-label="Remove a glass" disabled={glasses === 0} onClick={() => void s.addWater(-1)}>
          <Minus size={18} aria-hidden />
        </button>
        <div className="water-bar grow" aria-hidden>
          {Array.from({ length: target }, (_, i) => (
            <span key={i} className={i < glasses ? 'on' : ''} />
          ))}
        </div>
        <button type="button" className="kpi-step add" aria-label="Add a glass" onClick={() => void s.addWater(1)}>
          <Plus size={18} aria-hidden />
        </button>
      </div>
    </div>
  );
}

function MealsList() {
  const s = useCoach();
  const done = s.today.mealsDone;
  const meals = s.todayMeals;
  return (
    <Card>
      {meals.map((m, i) => {
        const eaten = done.includes(i);
        return (
          <div key={`${m.slot}-${i}`}>
            {i > 0 && <Divider inset={72} />}
            <button
              type="button"
              role="checkbox"
              aria-checked={eaten}
              className={`meal-row${eaten ? ' done' : ''}`}
              onClick={() => void s.toggleMeal(i)}
            >
              <T v="label-medium" muted as="span" className="time">
                {m.time}
              </T>
              <span className="grow">
                <T v="body" as="span" className="name" style={{ display: 'block', fontWeight: 500 }}>
                  {m.name}
                </T>
                <T v="small" as="span" style={{ display: 'block' }}>
                  {m.slot} · {m.portion} · {m.kcal} kcal
                </T>
              </span>
              {eaten ? (
                <CircleCheck size={24} color="var(--primary)" aria-hidden />
              ) : (
                <Circle size={24} color="var(--outline)" aria-hidden />
              )}
            </button>
          </div>
        );
      })}
    </Card>
  );
}

/** The web has no push reminder for the daily call, so Today shows one from
 * the chosen call time until three hours after it. */
function CallReminder() {
  const s = useCoach();
  const [time, setTime] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    s.api.getCallSettings().then(
      (c) => live && setTime(c.enabled ? c.dailyTime : null),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [s.api]);
  const [now] = useState(() => new Date());
  if (!time) return null;
  const [h, m] = time.split(':').map(Number);
  const minutes = now.getHours() * 60 + now.getMinutes() - (h * 60 + m);
  if (minutes < 0 || minutes > 180) return null;
  return (
    <InfoCard
      icon={Phone}
      title={`Time for your check-in with ${COACH_NAME}`}
      text="Five minutes on how today went. Tap to call."
      to="/call?kind=daily"
      className="mb-m"
    />
  );
}

/** Shown in the last 48 hours of a free trial that will turn into a charge:
 * the exact amount, the date, and a way to cancel. No surprises. */
function TrialEndingBanner() {
  const b = useBilling();
  const [now] = useState(() => Date.now());
  const sub = b.status;
  if (!sub?.inTrial || !sub.autoRenewing || !sub.nextChargeAt) return null;
  const left = new Date(sub.nextChargeAt).getTime() - now;
  if (left < 0 || left > 48 * 3_600_000) return null;
  return (
    <InfoCard
      icon={BellRing}
      tone="warn"
      title={trialEndsTitle(new Date(sub.nextChargeAt))}
      text={trialReminderText(sub)}
      to="/subscription"
      className="mb-m"
    />
  );
}
