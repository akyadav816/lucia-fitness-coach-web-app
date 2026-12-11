/** A day's workout: the moves, sets and rest, and a button to start the guided session. */
import { Info, Play } from 'lucide-react';
import { Navigate, useNavigate, useParams } from 'react-router';

import { TopBar } from '../components/layout';
import { Button, Card, Divider, Page, Row, T } from '../components/ui';
import { exerciseById } from '../content/exercises';
import { estimatedMinutes, type WorkoutItem } from '../models/plan';
import { useCoach } from '../state/hooks';

const describeItem = (i: WorkoutItem) =>
  `${i.sets} × ${i.reps !== null ? `${i.reps} reps` : `${i.seconds}s`} · rest ${i.restSeconds}s`;

export default function WorkoutDetail() {
  const { day } = useParams();
  const navigate = useNavigate();
  const s = useCoach();
  const w = s.plan?.weekWorkouts[Number(day)];
  if (!w || w.isRest) return <Navigate to="/plan" replace />;
  return (
    <>
      <TopBar title={w.title} back fallback="/plan" />
      <Page>
        <T v="title-medium" as="h2" className="mb-s">
          ~{estimatedMinutes(w)} minutes · {w.items.length} moves
        </T>
        <Card>
          {w.items.map((it, i) => (
            <div key={`${it.exerciseId}-${i}`}>
              {i > 0 && <Divider inset={16} />}
              <Row
                title={exerciseById[it.exerciseId]?.name ?? it.exerciseId}
                subtitle={describeItem(it)}
                right={<Info size={22} className="muted" aria-hidden />}
                to={`/exercise/${it.exerciseId}`}
              />
            </div>
          ))}
        </Card>
        <T v="small" className="mt-m">
          Stop straight away if you feel chest pain, dizziness or sharp joint pain.
        </T>
        <Button
          icon={Play}
          label="Start guided workout"
          onClick={() => navigate(`/player/${day}`, { replace: true })}
          block
          className="mt-l"
        />
      </Page>
    </>
  );
}
