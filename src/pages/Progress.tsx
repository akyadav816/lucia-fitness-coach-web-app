/** Progress: streak, this week's workouts and steps, the weekly report, the plan and recent workouts. */
import { CircleCheck, Dumbbell, FileChartColumn, Flame, Footprints, Scale, type LucideIcon } from 'lucide-react';

import { Screen } from '../components/layout';
import { Button, Card, Divider, IconBadge, Row, SectionHeader, T } from '../components/ui';
import { addDays, dayKey, startOfDay } from '../models/logs';
import { levelLabel } from '../models/plan';
import { useCoach } from '../state/hooks';
import { COACH_NAME } from '../theme';

const LETTERS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
const DAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

export default function Progress() {
  const s = useCoach();
  const plan = s.plan!;
  const p = s.profile!;
  const now = new Date();
  const last7 = Array.from({ length: 7 }, (_, i) => addDays(now, i - 6));
  const steps = last7.map((d) => s.days[dayKey(d)]?.steps ?? 0);
  const weekStart = startOfDay(addDays(now, -6));
  const weekWorkouts = s.workouts.filter((w) => new Date(w.completedAt) >= weekStart).length;
  const planned = plan.weekWorkouts.filter((d) => !d.isRest).length;
  const avg = Math.floor(steps.reduce((a, b) => a + b, 0) / 7);
  const max = Math.max(...steps, plan.stepTarget, 1);

  return (
    <Screen
      title="Progress"
      subtitle="The last 7 days"
      settings
      width="wide"
      right={<Button kind="outlined" compact icon={FileChartColumn} label="Weekly report" to="/weekly-report" className="hide-phone" />}
    >
      <div className="stats">
        <Stat value={String(s.streak)} label="day streak" icon={Flame} />
        <Stat value={`${weekWorkouts}/${planned}`} label="workouts this week" icon={Dumbbell} />
        <Stat value={avg.toLocaleString('en-IN')} label="average steps a day" icon={Footprints} />
        <Stat
          value={`${p.weightKg.toFixed(1)} kg`}
          label={p.targetWeightKg ? `goal ${p.targetWeightKg.toFixed(1)} kg` : 'weight'}
          icon={Scale}
        />
      </div>
      <Card className="mt-m show-phone">
        <Row
          icon={FileChartColumn}
          title="Weekly report"
          subtitle={`Last week's numbers and a note from ${COACH_NAME}`}
          to="/weekly-report"
        />
      </Card>

      <div className="progress-grid">
        <section>
          <SectionHeader title="Steps" subtitle={`Goal ${plan.stepTarget.toLocaleString('en-IN')} a day`} />
          <Card>
            <figure style={{ margin: 0 }} aria-label="Steps per day, last 7 days">
              <div className="bars pad" style={{ height: 180 }}>
                {steps.map((n, i) => (
                  <div key={i} className="bar-col">
                    <T v="label-medium" as="span" style={{ fontSize: 10 }}>
                      {n >= 1000 ? `${(n / 1000).toFixed(1)}k` : n}
                    </T>
                    <div className="bar" style={{ height: (110 * n) / max, opacity: n >= plan.stepTarget ? 1 : 0.4 }} aria-hidden />
                    <T v="label-medium" as="span" className="mt-xs">
                      <span aria-hidden>{LETTERS[(last7[i].getDay() + 6) % 7]}</span>
                      <span className="sr-only">{DAY_NAMES[(last7[i].getDay() + 6) % 7]}</span>
                    </T>
                  </div>
                ))}
              </div>
            </figure>
          </Card>
        </section>
        <section>
          <SectionHeader title="This plan" />
          <Card>
            <Row title="Level" right={<T v="body-medium" as="span">{`${levelLabel[plan.level]} · week ${plan.week}`}</T>} />
            <Divider inset={16} />
            <Row
              title="Calories / protein"
              right={<T v="body-medium" as="span">{`${plan.calorieTarget} kcal · ${plan.proteinTargetG} g`}</T>}
            />
            <Divider inset={16} />
            <Row
              title="Step goal"
              right={
                <T v="body-medium" as="span">
                  {plan.stepTarget.toLocaleString('en-IN')}
                </T>
              }
            />
            <Divider inset={16} />
            <Row
              title="Weight"
              right={
                <T v="body-medium" as="span">
                  {p.weightKg.toFixed(1)} kg{p.targetWeightKg ? ` → ${p.targetWeightKg.toFixed(1)} kg` : ''}
                </T>
              }
            />
          </Card>
        </section>
      </div>

      <SectionHeader title="Recent workouts" />
      {s.workouts.length === 0 ? (
        <Card>
          <Row
            icon={Dumbbell}
            title="No workouts yet"
            subtitle="Finished workouts appear here."
            right={<Button compact label="Start today's" to="/" />}
          />
        </Card>
      ) : (
        <Card>
          {[...s.workouts]
            .reverse()
            .slice(0, 10)
            .map((w, i) => (
              <div key={w.completedAt}>
                {i > 0 && <Divider inset={56} />}
                <Row
                  icon={CircleCheck}
                  title={w.title}
                  subtitle={`${dayKey(new Date(w.completedAt))} · ${w.minutes} min · ${w.setsDone}/${w.setsPlanned} sets · effort ${w.rpe}/10`}
                />
              </div>
            ))}
        </Card>
      )}
    </Screen>
  );
}

function Stat({ value, label, icon: Icon }: { value: string; label: string; icon: LucideIcon }) {
  return (
    <div className="kpi">
      <div className="row-flex gap-m">
        <IconBadge icon={Icon} size={44} />
        <div className="grow" style={{ minWidth: 0 }}>
          <span className="kpi-value">{value}</span>
          <span className="kpi-sub">{label}</span>
        </div>
      </div>
    </div>
  );
}
