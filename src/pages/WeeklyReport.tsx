/**
 * Weekly progress report: the week's numbers from the server plus Lucia's
 * note. Opens on last week; arrows move between weeks (this week = so far).
 */
import { ArrowLeftRight, ChevronLeft, ChevronRight, Dumbbell, Phone, RefreshCw, Trophy } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';

import { Screen } from '../components/layout';
import { Card, IconButton, Loading, LuciaAvatar, Row, T } from '../components/ui';
import { addDays, dayKey, startOfDay, weekdayIndex } from '../models/logs';
import { analytics } from '../services/analytics';
import { ApiError, type WeeklyReport } from '../services/api';
import { coach } from '../state/hooks';
import { COACH_NAME } from '../theme';

const thisMonday = () => {
  const n = startOfDay(new Date());
  return addDays(n, -weekdayIndex(n));
};
const nf = (n: number) => n.toLocaleString('en-IN');
const short = (d: Date) => d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });

export default function WeeklyReportPage() {
  const [weekStart, setWeekStart] = useState(() => addDays(thisMonday(), -7));
  const [r, setR] = useState<WeeklyReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const first = useRef(true);

  const load = useCallback(async (start: Date) => {
    try {
      let rep = await coach.api.weeklyReport(dayKey(start));
      if (rep.beforeSignup && first.current && start < thisMonday()) {
        // New users: last week predates the account, so open on this week instead.
        start = thisMonday();
        setWeekStart(start);
        rep = await coach.api.weeklyReport(dayKey(start));
      }
      first.current = false;
      setR(rep);
    } catch (e) {
      setError(e instanceof ApiError && !e.isNetwork ? e.message : "You're offline. Connect to see your report.");
    }
  }, []);

  useEffect(() => {
    analytics.track('weekly_report_opened');
    // load() only sets state after awaiting the network.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load(weekStart);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const shift = (weeks: number) => {
    const next = addDays(weekStart, 7 * weeks);
    setWeekStart(next);
    setR(null);
    setError(null);
    void load(next);
  };
  const isThisWeek = dayKey(weekStart) === dayKey(thisMonday());

  return (
    <Screen
      title="Weekly report"
      subtitle={`Your week and a note from ${COACH_NAME}`}
      back
      fallback="/progress"
      right={<IconButton icon={RefreshCw} label="Refresh" onClick={() => r && void load(weekStart)} />}
    >
      <div className="row-flex" style={{ justifyContent: 'space-between' }}>
        <IconButton icon={ChevronLeft} label="Previous week" onClick={() => shift(-1)} />
        <T v="title-medium" as="h2" center>
          {short(weekStart)} – {short(addDays(weekStart, 6))}
          {isThisWeek ? ' (so far)' : ''}
        </T>
        <IconButton icon={ChevronRight} label="Next week" disabled={isThisWeek} onClick={() => shift(1)} />
      </div>
      {error ? (
        <T v="body" center style={{ padding: 24 }}>
          {error}
        </T>
      ) : !r ? (
        <Loading />
      ) : (
        <Report r={r} />
      )}
    </Screen>
  );
}

function Report({ r }: { r: WeeklyReport }) {
  const delta =
    r.prevStepsAvg === null
      ? ''
      : r.stepsAvg === r.prevStepsAvg
        ? ' · same daily average as last week'
        : ` · ${r.stepsAvg > r.prevStepsAvg ? '+' : ''}${nf(r.stepsAvg - r.prevStepsAvg)} a day vs last week`;
  // Always 7 slots (Mon–Sun) so a partial week doesn't stretch its bars.
  const days = Array.from(
    { length: 7 },
    (_, i) => r.days[i] ?? { day: dayKey(addDays(new Date(`${r.weekStart}T00:00:00`), i)), steps: 0, workout: false },
  );
  const max = Math.max(...days.map((d) => d.steps), r.stepTarget, 1);
  return (
    <div className="mt-s">
      <Card className="tone-brand">
        <div className="pad">
          <div className="row-flex gap-s">
            <LuciaAvatar size={28} />
            <T v="title-small">{r.noteSource === 'lucia' ? `${COACH_NAME}'s note` : 'Summary'}</T>
          </div>
          <T v="body" className="mt-s">
            {r.note}
          </T>
        </div>
      </Card>
      <div className="tiles mt-m">
        <Tile value={`${r.workoutsDone}/${r.workoutsPlanned}`} label="workouts" sub={`${r.activeMinutes} min active`} />
        <Tile value={nf(r.stepsAvg)} label="steps a day" sub={`goal met ${r.daysStepGoalMet} day${r.daysStepGoalMet === 1 ? '' : 's'}`} />
        <Tile
          value={r.avgEffort !== null ? r.avgEffort.toFixed(1) : '—'}
          label="avg effort /10"
          sub={r.setsCompletionPct !== null ? `${r.setsCompletionPct}% of sets done` : 'no workouts'}
        />
        <Tile
          value={r.mealsTickedPct !== null ? `${r.mealsTickedPct}%` : '—'}
          label="meals ticked"
          sub={`${r.waterAvgGlasses.toFixed(1)} glasses water/day`}
        />
      </div>
      <Card className="mt-l">
        <div className="pad">
          <T v="title-medium" as="h3">
            Steps
          </T>
          <T v="small">
            {nf(r.stepsTotal)} total{delta}
          </T>
          {r.stepsTotal === 0 && (
            <T v="body-medium" muted className="mt-m">
              No steps logged this week. Add today's from the steps tile on Today.
            </T>
          )}
          <div className="bars mt-s" style={{ height: 160 }} aria-label="Steps per day">
            {days.map((d) => (
              <div key={d.day} className="bar-col">
                {d.workout && <Dumbbell size={14} color="var(--primary)" aria-label="workout" />}
                <div
                  className="bar"
                  style={{ height: (110 * d.steps) / max, opacity: r.stepTarget > 0 && d.steps >= r.stepTarget ? 1 : 0.4 }}
                />
                <T v="label-medium" as="span" className="mt-xs" style={{ whiteSpace: 'nowrap' }}>
                  {new Date(`${d.day}T00:00:00`).toLocaleDateString('en-IN', { weekday: 'short' })}
                </T>
              </div>
            ))}
          </div>
        </div>
      </Card>
      <div className="mt-m">
        {r.bestDay && (
          <Row
            icon={Trophy}
            title={`Best day: ${new Date(`${r.bestDay.day}T00:00:00`).toLocaleDateString('en-IN', { weekday: 'long' })}`}
            subtitle={`${nf(r.bestDay.steps)} steps`}
          />
        )}
        {r.prevWorkoutsDone !== null && (
          <Row icon={ArrowLeftRight} title={`Workouts: ${r.workoutsDone} this week, ${r.prevWorkoutsDone} last week`} />
        )}
        {r.callsCompleted > 0 && (
          <Row icon={Phone} title={`${r.callsCompleted} check-in call${r.callsCompleted === 1 ? '' : 's'} with ${COACH_NAME}`} />
        )}
      </div>
    </div>
  );
}

function Tile({ value, label, sub }: { value: string; label: string; sub: string }) {
  return (
    <Card>
      <div className="pad-m">
        <T v="headline-small">{value}</T>
        <T v="small">{label}</T>
        <T v="label-medium" style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
          {sub}
        </T>
      </div>
    </Card>
  );
}
