/** One exercise: demo clip, Hindi name, step-by-step cues, joints it loads and an easier version. */
import { ArrowDown, VideoOff } from 'lucide-react';
import { Navigate, useParams } from 'react-router';

import { DemoVideo } from '../components/DemoVideo';
import { Screen } from '../components/layout';
import { Card, Row, T } from '../components/ui';
import { exerciseById } from '../content/exercises';

export default function ExerciseDetail() {
  const { id = '' } = useParams();
  const e = exerciseById[id];
  if (!e) return <Navigate to="/library" replace />;
  const easier = e.easierId ? exerciseById[e.easierId] : null;
  return (
    <Screen title={e.name} subtitle={e.nameHi} back fallback="/library" width="wide">
      <div className="split exercise-split">
        <DemoVideo
          exercise={e}
          aspectRatio={16 / 9}
          maxHeight={480}
          fallback={
            <div className="demo-fallback" style={{ aspectRatio: '16 / 9' }}>
              <VideoOff size={40} className="muted" aria-hidden />
              <T v="body-medium" className="mt-xs">
                Demo video coming soon. Follow the steps.
              </T>
            </div>
          }
        />
        <aside className="split-aside">
          <Card>
            <div className="pad">
              <T v="title-medium" as="h2">
                How to do it
              </T>
              <ol className="cue-list">
                {e.cues.map((cue) => (
                  <li key={cue}>{cue}</li>
                ))}
              </ol>
              {e.stresses.length > 0 && (
                <T v="small" className="mt-m">
                  Loads the {e.stresses.join(', ')}. Go easy, or pick the easier version, if it hurts.
                </T>
              )}
            </div>
          </Card>
          {easier && (
            <Card className="mt-m">
              <Row icon={ArrowDown} title={`Easier version: ${easier.name}`} to={`/exercise/${easier.id}`} />
            </Card>
          )}
        </aside>
      </div>
    </Screen>
  );
}
