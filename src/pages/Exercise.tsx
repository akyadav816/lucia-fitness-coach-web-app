/** One exercise: demo clip, Hindi name, step-by-step cues, joints it loads and an easier version. */
import { ArrowDown, VideoOff } from 'lucide-react';
import { Navigate, useParams } from 'react-router';

import { DemoVideo } from '../components/DemoVideo';
import { TopBar } from '../components/layout';
import { Card, Page, Row, T } from '../components/ui';
import { exerciseById } from '../content/exercises';

export default function ExerciseDetail() {
  const { id = '' } = useParams();
  const e = exerciseById[id];
  if (!e) return <Navigate to="/library" replace />;
  const easier = e.easierId ? exerciseById[e.easierId] : null;
  return (
    <>
      <TopBar title={e.name} back fallback="/library" />
      <Page>
        <DemoVideo
          exercise={e}
          aspectRatio={16 / 9}
          maxHeight={420}
          fallback={
            <div className="demo-fallback" style={{ aspectRatio: '16 / 9' }}>
              <VideoOff size={40} className="muted" aria-hidden />
              <T v="body-medium" className="mt-xs">
                Demo video coming soon. Follow the steps below.
              </T>
            </div>
          }
        />
        <T v="title-medium" className="mt-l">
          {e.nameHi}
        </T>
        <T v="title-small" as="h2" className="mt-m">
          How to do it
        </T>
        <ol style={{ margin: '4px 0 0', paddingLeft: 22 }}>
          {e.cues.map((cue) => (
            <li key={cue} className="t-body">
              {cue}
            </li>
          ))}
        </ol>
        {e.stresses.length > 0 && <T v="small" className="mt-m">Loads: {e.stresses.join(', ')}</T>}
        {easier && (
          <Card className="mt-l">
            <Row icon={ArrowDown} title={`Easier version: ${easier.name}`} to={`/exercise/${easier.id}`} />
          </Card>
        )}
      </Page>
    </>
  );
}
