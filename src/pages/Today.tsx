/** Today: greeting, streak and steps, plan updates, fasting, notes, the workout, water and meals. */
import { BellRing, CircleCheck, Circle, Droplet, Dumbbell, Flower2, Minus, Moon, Pin, Plus, TrendingUp } from 'lucide-react';
import { useState } from 'react';

import { NumberPrompt } from '../components/dialogs';
import { TopBar } from '../components/layout';
import { Button, Card, Divider, IconBadge, InfoCard, Page, Pill, ProgressRing, SectionHeader, T } from '../components/ui';
import { fastingSubtitle, fastingTitle } from '../engine/fasting';
import { estimatedMinutes, levelLabel } from '../models/plan';
import { trialEndsTitle, trialReminderText } from '../services/trialText';
import { useBilling, useCoach } from '../state/hooks';

const compact = (n: number) => (n >= 10000 ? `${(n / 1000).toFixed(1)}k` : String(n));

export default function Today() {
  const s = useCoach();
  const plan = s.plan!;
  return (
    <>
      <TopBar title="Today" settings />
      <Page wide>
        <Hero />
        <TrialEndingBanner />
        {s.lastProgressionChanges.length > 0 && (
          <InfoCard
            icon={TrendingUp}
            title="Your plan was updated"
            text={s.lastProgressionChanges.map((c) => `• ${c}`).join('\n')}
            className="mt-m"
          />
        )}
        {s.todayFasting && (
          <InfoCard
            icon={Moon}
            tone="calm"
            title={fastingTitle(s.todayFasting)}
            text={`${fastingSubtitle(s.todayFasting)} Keep today's workout light.`}
            className="mt-m"
          />
        )}
        {plan.notes.map((n) => (
          <InfoCard key={n} icon={Pin} tone="neutral" title={n} className="mt-m" />
        ))}
        <div className="today-grid">
          <section>
            <SectionHeader title="Move" />
            <WorkoutCard />
            <WaterCard />
          </section>
          <section>
            <SectionHeader title="Today's meals" subtitle={`${plan.calorieTarget} kcal · ${plan.proteinTargetG} g protein`} />
            <MealsList />
          </section>
        </div>
      </Page>
    </>
  );
}

/** Greeting, streak and today's steps on the brand gradient. */
function Hero() {
  const s = useCoach();
  const [askSteps, setAskSteps] = useState(false);
  const steps = s.today.steps;
  const target = s.plan!.stepTarget;
  const hour = new Date().getHours();
  const greet = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const soft = 'rgba(255,255,255,0.85)';
  return (
    <div className="hero gradient">
      <div className="row-flex gap-m" style={{ alignItems: 'flex-start' }}>
        <div className="grow">
          <T v="body-medium" color={soft}>
            {greet}
          </T>
          <T v="headline" as="h2">
            {s.profile!.name}
          </T>
          <div className="row-flex wrap gap-s mt-s">
            <Pill text={`Week ${s.plan!.week}`} />
            <Pill text={s.streak === 0 ? 'Start your streak' : `🔥 ${s.streak}-day streak`} />
          </div>
        </div>
        <ProgressRing
          value={target ? steps / target : 0}
          size={104}
          color="#FFFFFF"
          track="rgba(255,255,255,0.28)"
          label={`${steps} of ${target} steps today`}
        >
          <T v="title" as="span" style={{ lineHeight: '24px' }}>
            {compact(steps)}
          </T>
          <T v="label-medium" as="span" color={soft} style={{ fontSize: 11 }}>
            of {compact(target)}
          </T>
          <T v="label-medium" as="span" color={soft} style={{ fontSize: 11 }}>
            steps
          </T>
        </ProgressRing>
      </div>
      <div className="row-flex wrap gap-s mt-m">
        <button type="button" className="hero-button" style={{ background: '#fff', color: 'var(--brand-deep)' }} onClick={() => setAskSteps(true)}>
          Enter steps
        </button>
        <T v="small" as="span" color={soft}>
          Steps from Health Connect sync from the Android app
        </T>
      </div>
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

function WorkoutCard() {
  const s = useCoach();
  const w = s.todayWorkout!;
  const done = s.workoutDoneToday;
  return (
    <Card>
      <div className="row-flex gap-m pad">
        <IconBadge icon={w.isRest ? Flower2 : Dumbbell} />
        <div className="grow">
          <T v="title-medium" as="h3">
            {w.isRest ? 'Rest day' : w.title}
          </T>
          <T v="small">
            {w.isRest
              ? 'Take a walk and hit your step goal'
              : done
                ? 'Done today ✓ Great work!'
                : `~${estimatedMinutes(w)} min · ${w.items.length} moves · ${levelLabel[s.plan!.level]}`}
          </T>
        </div>
        {!w.isRest && <Button compact label={done ? 'Again' : 'Start'} to={`/workout/${s.todayIndex}`} />}
      </div>
    </Card>
  );
}

function WaterCard() {
  const s = useCoach();
  const glasses = s.today.waterGlasses;
  const target = Math.round(s.plan!.waterMl / 250);
  return (
    <Card className="mt-m">
      <div className="pad" style={{ paddingRight: 8 }}>
        <div className="row-flex gap-m">
          <IconBadge icon={Droplet} background="var(--secondary-container)" color="var(--on-secondary-container)" />
          <div className="grow">
            <T v="title-medium" as="h3">
              Water
            </T>
            <T v="small" aria-live="polite">
              {glasses} of {target} glasses
            </T>
          </div>
          <button
            type="button"
            className="icon-button"
            aria-label="Remove a glass"
            disabled={glasses === 0}
            onClick={() => void s.addWater(-1)}
          >
            <Minus size={22} aria-hidden />
          </button>
          <button
            type="button"
            className="icon-button"
            aria-label="Add a glass"
            onClick={() => void s.addWater(1)}
            style={{ background: 'var(--secondary-container)', color: 'var(--on-secondary-container)' }}
          >
            <Plus size={22} aria-hidden />
          </button>
        </div>
        <div className="water-drops" aria-hidden>
          {Array.from({ length: target }, (_, i) => (
            <Droplet
              key={i}
              size={20}
              color={i < glasses ? 'var(--secondary)' : 'var(--outline)'}
              fill={i < glasses ? 'var(--secondary)' : 'none'}
            />
          ))}
        </div>
      </div>
    </Card>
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
              {eaten ? <CircleCheck size={24} color="var(--primary)" aria-hidden /> : <Circle size={24} color="var(--outline)" aria-hidden />}
            </button>
          </div>
        );
      })}
    </Card>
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
      className="mt-m"
    />
  );
}
