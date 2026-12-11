/**
 * A short, silent, looping demo clip of an exercise (trainer-recorded, from the
 * media host). Click to pause. Shows `fallback` when there's no clip for this
 * move yet, while it loads, or when it can't be played (offline).
 */
import { PlayCircle } from 'lucide-react';
import { useState, type ReactNode } from 'react';

import { videoUrl, type Exercise } from '../content/exercises';

export function DemoVideo({
  exercise,
  fallback,
  aspectRatio = 1,
  maxHeight,
}: {
  exercise: Exercise;
  fallback: ReactNode;
  aspectRatio?: number;
  maxHeight?: number;
}) {
  const url = videoUrl(exercise);
  if (!url) return <>{fallback}</>;
  return <Clip key={exercise.id} url={url} name={exercise.name} fallback={fallback} aspectRatio={aspectRatio} maxHeight={maxHeight} />;
}

function Clip({ url, name, fallback, aspectRatio, maxHeight }: { url: string; name: string; fallback: ReactNode; aspectRatio: number; maxHeight?: number }) {
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [playing, setPlaying] = useState(true);
  if (state === 'error') return <>{fallback}</>;
  return (
    <div style={{ position: 'relative' }}>
      {state === 'loading' && <div style={{ position: 'absolute', inset: 0 }}>{fallback}</div>}
      <div className="demo-video" style={{ aspectRatio, maxHeight, opacity: state === 'ready' ? 1 : 0 }}>
        <video
          src={url}
          muted
          loop
          autoPlay
          playsInline
          preload="metadata"
          aria-label={`${name} demonstration`}
          onCanPlay={() => setState('ready')}
          onError={() => setState('error')}
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          onClick={(e) => (e.currentTarget.paused ? void e.currentTarget.play() : e.currentTarget.pause())}
        />
        {!playing && state === 'ready' && (
          <PlayCircle size={56} color="rgba(255,255,255,0.85)" style={{ position: 'absolute', top: '50%', left: '50%', transform: 'translate(-50%,-50%)', pointerEvents: 'none' }} aria-hidden />
        )}
      </div>
    </div>
  );
}
