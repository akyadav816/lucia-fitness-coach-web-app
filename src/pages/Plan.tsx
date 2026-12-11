/** My plan: this week's workouts and each day's meals (with fasting applied). */
import { ChevronRight, Footprints, Lightbulb, Moon, PlaySquare } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';

import { FastingSheet } from '../components/FastingSheet';
import { Screen } from '../components/layout';
import { Button, Card, InfoCard, Segmented, T } from '../components/ui';
import { fastingSubtitle, fastingTitle } from '../engine/fasting';
import { estimatedMinutes, fastingOn, levelLabel, type Meal } from '../models/plan';
import { useCoach } from '../state/hooks';
import { COACH_NAME } from '../theme';

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const DAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

export default function PlanPage() {
  const s = useCoach();
  const [tab, setTab] = useState<'workouts' | 'meals'>('workouts');
  return (
    <Screen
      title="My plan"
      subtitle={`Week ${s.plan!.week} · ${levelLabel[s.plan!.level]} · ${s.plan!.calorieTarget} kcal a day`}
      settings
      width="wide"
      right={<Button kind="outlined" compact icon={PlaySquare} label="Exercise library" to="/library" className="hide-phone" />}
    >
      <div className="mb-l">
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
    </Screen>
  );
}

function Workouts() {
  const s = useCoach();
  const plan = s.plan!;
  return (
    <>
      <div className="week-grid">
        {plan.weekWorkouts.map((w, i) => {
          const today = i === s.todayIndex;
          const body = (
            <>
              <div className="row-flex">
                <span className="t-label-medium muted grow">{DAY_NAMES[i]}</span>
                {today && <span className="today-badge">Today</span>}
              </div>
              <T v="title-small" as="h2" className="mt-s">
                <span className="sr-only">
                  {DAY_NAMES[i]}
                  {today ? ' (today)' : ''}:{' '}
                </span>
                {w.title}
              </T>
              <T v="small">
                {w.isRest
                  ? `Walk · ${plan.stepTarget.toLocaleString('en-IN')} steps`
                  : `~${estimatedMinutes(w)} min · ${w.items.length} moves`}
              </T>
              <span className="day-icon" aria-hidden>
                {w.isRest ? <Footprints size={18} /> : <ChevronRight size={18} />}
              </span>
            </>
          );
          return w.isRest ? (
            <div key={i} className={`day-card rest${today ? ' today' : ''}`}>
              {body}
            </div>
          ) : (
            <Link key={i} to={`/workout/${i}`} className={`day-card${today ? ' today' : ''}`}>
              {body}
            </Link>
          );
        })}
      </div>
      <Button kind="outlined" icon={PlaySquare} label="Exercise library" to="/library" block className="mt-l show-phone" />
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
      <div className="meal-grid mt-m">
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
