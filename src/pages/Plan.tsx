/** My plan: this week's workouts and each day's meals (with fasting applied). */
import { ChevronRight, Lightbulb, Moon, PlaySquare } from 'lucide-react';
import { useState } from 'react';

import { FastingSheet } from '../components/FastingSheet';
import { TopBar } from '../components/layout';
import { Button, Card, InfoCard, Page, Segmented, T } from '../components/ui';
import { fastingSubtitle, fastingTitle } from '../engine/fasting';
import { estimatedMinutes, fastingOn, levelLabel, type Meal } from '../models/plan';
import { useCoach } from '../state/hooks';
import { COACH_NAME } from '../theme';

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const DAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

export default function PlanPage() {
  const [tab, setTab] = useState<'workouts' | 'meals'>('workouts');
  return (
    <>
      <TopBar title="My plan" settings />
      <Page>
        <div className="stack mb-m" style={{ alignItems: 'center' }}>
          <Segmented
            label="Show"
            options={[
              { key: 'workouts', label: 'Workouts' },
              { key: 'meals', label: 'Meals' },
            ]}
            value={tab}
            onChange={setTab}
          />
        </div>
        {tab === 'workouts' ? <Workouts /> : <Meals />}
      </Page>
    </>
  );
}

function Workouts() {
  const s = useCoach();
  const plan = s.plan!;
  return (
    <>
      <T v="title-medium" as="h2" className="mb-s">
        Week {plan.week} · {levelLabel[plan.level]} · plan v{plan.version}
      </T>
      <div className="stack gap-s">
        {plan.weekWorkouts.map((w, i) => {
          const today = i === s.todayIndex;
          const body = (
            <div className="row-flex gap-m pad-m">
              <span
                aria-hidden
                style={{
                  width: 40,
                  height: 40,
                  borderRadius: 20,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                  background: today ? 'var(--primary)' : 'var(--surface-high)',
                  color: today ? 'var(--on-primary)' : 'var(--text)',
                  fontWeight: 600,
                  fontSize: 14,
                }}
              >
                {DAYS[i].slice(0, 2)}
              </span>
              <span className="grow">
                <T v="title-small" as="span" style={{ display: 'block' }}>
                  <span className="sr-only">{DAY_NAMES[i]}{today ? ' (today)' : ''}: </span>
                  {w.title}
                </T>
                <T v="small" as="span" style={{ display: 'block' }}>
                  {w.isRest ? `Walk · ${plan.stepTarget} steps` : `~${estimatedMinutes(w)} min · ${w.items.length} moves`}
                </T>
              </span>
              {!w.isRest && <ChevronRight size={22} className="muted" aria-hidden />}
            </div>
          );
          return (
            <Card key={i} to={w.isRest ? undefined : `/workout/${i}`}>
              {body}
            </Card>
          );
        })}
      </div>
      <Button kind="outlined" icon={PlaySquare} label="Exercise library" to="/library" block className="mt-m" />
    </>
  );
}

function Meals() {
  const s = useCoach();
  const [day, setDay] = useState(s.todayIndex);
  const [sheet, setSheet] = useState(false);
  const plan = s.plan!;
  const meals = s.mealsOn(day);
  const fast = fastingOn(plan, day);
  const total = meals.reduce((a, m) => a + m.kcal, 0);
  const protein = meals.reduce((a, m) => a + m.proteinG, 0);
  return (
    <>
      <div className="day-chips" role="group" aria-label="Day">
        {DAYS.map((d, i) => {
          const on = i === day;
          const fasting = !!fastingOn(plan, i);
          return (
            <button
              key={d}
              type="button"
              className="day-chip"
              aria-pressed={on}
              aria-label={`${DAY_NAMES[i]}${i === s.todayIndex ? ', today' : ''}${fasting ? ', fasting day' : ''}`}
              onClick={() => setDay(i)}
            >
              {d}
              <span className="mark" aria-hidden>
                {fasting ? <Moon size={14} /> : i === s.todayIndex ? <span className="dot" /> : null}
              </span>
            </button>
          );
        })}
      </div>
      <div className="row-flex mt-m">
        <div className="grow">
          <T v="title-small">
            ≈ {total} kcal · {protein} g protein
          </T>
          <T v="small">Daily target {plan.calorieTarget} kcal</T>
        </div>
        <Button kind="text" compact icon={Moon} label="Fasting days" onClick={() => setSheet(true)} />
      </div>
      {fast && <InfoCard icon={Moon} tone="calm" title={fastingTitle(fast)} text={fastingSubtitle(fast)} className="mt-s" />}
      <div className="stack gap-s mt-m">
        {meals.map((m, i) => (
          <MealTile key={`${m.slot}-${i}`} m={m} />
        ))}
      </div>
      <T v="small" center className="mt-m">
        Eating out or in a hostel? Ask {COACH_NAME} for a swap.
      </T>
      <FastingSheet open={sheet} onClose={() => setSheet(false)} />
    </>
  );
}

function MealTile({ m }: { m: Meal }) {
  return (
    <Card>
      <div className="row-flex gap-m pad" style={{ alignItems: 'flex-start' }}>
        <span
          className="t-label-medium"
          style={{ padding: '4px 8px', borderRadius: 8, background: 'var(--primary-container)', color: 'var(--on-primary-container)' }}
        >
          {m.time}
        </span>
        <div className="grow">
          <T v="body" style={{ fontWeight: 500 }}>
            {m.name}
          </T>
          <T v="small">
            {m.slot} · {m.portion}
          </T>
          <T v="small">
            {m.kcal} kcal · {m.proteinG} g protein
          </T>
          {m.tip && (
            <T v="small" className="mt-xs row-flex gap-xs" color="var(--text)">
              <Lightbulb size={14} aria-hidden style={{ flexShrink: 0 }} /> {m.tip}
            </T>
          )}
        </div>
      </div>
    </Card>
  );
}
