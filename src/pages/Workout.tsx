/** A day's workout: the moves, sets and rest, and a button to start the guided session. */
import { Info, Play, ShieldAlert } from 'lucide-react';
import { Link, Navigate, useNavigate, useParams } from 'react-router';

import { Screen } from '../components/layout';
import { Button, Card, T } from '../components/ui';
import { exerciseById } from '../content/exercises';
import { estimatedMinutes, type WorkoutItem } from '../models/plan';
import { useCoach } from '../state/hooks';
import { COACH_NAME } from '../theme';

const describeItem = (i: WorkoutItem) => `${i.sets} × ${i.reps !== null ? `${i.reps} reps` : `${i.seconds}s`} · rest ${i.restSeconds}s`;

export default function WorkoutDetail() {
  const { day } = useParams();
  const navigate = useNavigate();
  const s = useCoach();
  const w = s.plan?.weekWorkouts[Number(day)];
  if (!w || w.isRest) return <Navigate to="/plan" replace />;
  return (
    <Screen title={w.title} subtitle={`~${estimatedMinutes(w)} minutes · ${w.items.length} moves`} back fallback="/plan" width="wide">
      <div className="split">
        <ol className="move-cards">
          {w.items.map((it, i) => (
            <li key={`${it.exerciseId}-${i}`}>
              <Link to={`/exercise/${it.exerciseId}`} className="move-card">
                <span className="move-index" aria-hidden>
                  {i + 1}
                </span>
                <span className="grow" style={{ minWidth: 0 }}>
                  <T v="title-small" as="span" style={{ display: 'block' }}>
                    {exerciseById[it.exerciseId]?.name ?? it.exerciseId}
                  </T>
                  <T v="small" as="span" style={{ display: 'block' }}>
                    {describeItem(it)}
                  </T>
                </span>
                <Info size={20} className="muted" aria-label="How to do it" />
              </Link>
            </li>
          ))}
        </ol>
        <aside className="split-aside">
          <Card>
            <div className="pad">
              <T v="title-medium" as="h2">
                Ready?
              </T>
              <T v="small" className="mt-xs">
                {COACH_NAME} talks you through each set, with timers for work and rest. Keep this tab open.
              </T>
              <Button
                icon={Play}
                label="Start guided workout"
                onClick={() => navigate(`/player/${day}`, { replace: true })}
                block
                className="mt-l"
              />
              <div className="row-flex gap-s mt-l" style={{ alignItems: 'flex-start' }}>
                <ShieldAlert size={16} className="muted" aria-hidden style={{ flexShrink: 0, marginTop: 1 }} />
                <T v="small">Stop straight away if you feel chest pain, dizziness or sharp joint pain.</T>
              </div>
            </div>
          </Card>
        </aside>
      </div>
    </Screen>
  );
}
