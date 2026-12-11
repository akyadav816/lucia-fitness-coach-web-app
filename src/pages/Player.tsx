/**
 * The guided workout player: one step at a time (work set or rest), spoken cues
 * (the browser's speech synthesis), a countdown for timed moves, the demo clip,
 * and an effort rating at the end that feeds next week's plan.
 *
 * Keyboard: Space pauses/resumes or completes a set, → skips, Esc ends.
 */
import { Check, Pause, Play, SkipForward, X } from 'lucide-react';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Navigate, useParams } from 'react-router';

import { DemoVideo } from '../components/DemoVideo';
import { Modal, ask } from '../components/dialogs';
import { useGoBack } from '../components/layout';
import { Button, IconButton, T } from '../components/ui';
import { exerciseById } from '../content/exercises';
import type { WorkoutDay, WorkoutItem } from '../models/plan';
import { analytics } from '../services/analytics';
import { coach } from '../state/hooks';
import { APP_NAME } from '../theme';

type Step = { item: WorkoutItem; setNo: number; rest: boolean };

function flatten(day: WorkoutDay): Step[] {
  const out: Step[] = [];
  day.items.forEach((item, i) => {
    for (let s = 1; s <= item.sets; s++) {
      out.push({ item, setNo: s, rest: false });
      const last = i === day.items.length - 1 && s === item.sets;
      if (!last) out.push({ item, setNo: s, rest: true });
    }
  });
  return out;
}

const seconds = (st: Step) => (st.rest ? st.item.restSeconds : st.item.seconds);
const effortLabel = (v: number) => (v <= 3 ? 'Easy' : v <= 6 ? 'Moderate' : v <= 8 ? 'Hard' : 'Very hard');

function speak(text: string, lang: string) {
  const synth = typeof window !== 'undefined' ? window.speechSynthesis : undefined;
  if (!synth) return;
  synth.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = lang;
  u.rate = 0.95;
  synth.speak(u);
}

export default function PlayerPage() {
  const { day } = useParams();
  const w = coach.plan?.weekWorkouts[Number(day)];
  if (!w || w.isRest || w.items.length === 0) return <Navigate to="/plan" replace />;
  return <Player w={w} />;
}

function Player({ w }: { w: WorkoutDay }) {
  const goBack = useGoBack('/');
  const steps = useMemo(() => flatten(w), [w]);
  const setsPlanned = steps.filter((s) => !s.rest).length;
  const started = useRef(0);
  const lang = coach.profile?.language === 'hi' ? 'hi-IN' : 'en-IN';
  const rateId = useId();

  const [idx, setIdx] = useState(0);
  const [remaining, setRemaining] = useState(seconds(steps[0]) ?? 0);
  const [setsDone, setSetsDone] = useState(0);
  const [paused, setPaused] = useState(false);
  const [rating, setRating] = useState(false);
  const [rpe, setRpe] = useState(6);

  const cur = steps[idx];
  const ex = exerciseById[cur.item.exerciseId];
  const timed = seconds(cur) !== null;
  const say = (t: string) => speak(t, lang);

  useEffect(() => {
    started.current = Date.now();
    analytics.track('workout_started');
    document.title = `${w.title} · ${APP_NAME}`;
    return () => window.speechSynthesis?.cancel();
  }, [w.title]);

  // Entering a step: speak the cue.
  useEffect(() => {
    if (cur.rest) say(`Rest. Next: ${exerciseById[steps[idx + 1].item.exerciseId].name}`);
    else if (cur.item.reps !== null) say(`${ex.name}. ${cur.item.reps} reps. Set ${cur.setNo} of ${cur.item.sets}`);
    else say(`${ex.name}. ${cur.item.seconds} seconds. Go!`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idx]);

  // Countdown for timed steps.
  useEffect(() => {
    if (!timed || paused || rating) return;
    const t = setInterval(() => setRemaining((r) => r - 1), 1000);
    return () => clearInterval(t);
  }, [timed, paused, rating, idx]);

  useEffect(() => {
    if (!timed) return;
    if (remaining === 10 && (seconds(cur) ?? 0) > 15) say('10 more seconds');
    if (remaining === 3) say('3, 2, 1');
    if (remaining <= 0) advance(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [remaining]);

  function goTo(i: number) {
    setIdx(i);
    setRemaining(seconds(steps[i]) ?? 0);
  }

  function advance(completed: boolean) {
    const done = setsDone + (completed && !cur.rest ? 1 : 0);
    setSetsDone(done);
    if (idx >= steps.length - 1) finish(done, false);
    else goTo(idx + 1);
  }

  function finish(done: number, early: boolean) {
    if (done === 0) {
      goBack(); // nothing done: nothing to rate or save
      return;
    }
    if (!early) say('Workout complete. Well done!');
    setRating(true);
  }

  const save = async () => {
    await coach.logWorkout({
      completedAt: new Date().toISOString(),
      title: w.title,
      minutes: Math.min(240, Math.max(1, Math.round((Date.now() - started.current) / 60_000))),
      setsDone,
      setsPlanned,
      rpe,
    });
    goBack();
  };

  const confirmExit = async () => {
    const wasPaused = paused;
    setPaused(true);
    const r = await ask(
      setsDone === 0 ? 'Leave this workout?' : 'End workout early?',
      setsDone === 0 ? "You haven't finished a set yet, so nothing will be saved." : `You've done ${setsDone} of ${setsPlanned} sets. That still counts!`,
      [
        { text: 'Keep going', value: 'keep', kind: 'text' },
        { text: setsDone === 0 ? 'Leave' : 'End & save', value: 'end' },
      ],
    );
    if (r === 'end') finish(setsDone, true);
    else setPaused(wasPaused);
  };

  // Keyboard shortcuts.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (rating || document.querySelector('[role="dialog"]')) return;
      const target = e.target as HTMLElement;
      if (target.closest('button, input, textarea')) return;
      if (e.key === ' ') {
        e.preventDefault();
        if (timed) setPaused((p) => !p);
        else advance(true);
      } else if (e.key === 'ArrowRight') advance(false);
      else if (e.key === 'Escape') void confirmExit();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  });

  // Leaving the tab with the browser's back/close: warn while a session is running.
  useEffect(() => {
    const onBefore = (e: BeforeUnloadEvent) => {
      if (setsDone > 0 && !rating) e.preventDefault();
    };
    window.addEventListener('beforeunload', onBefore);
    return () => window.removeEventListener('beforeunload', onBefore);
  }, [setsDone, rating]);

  return (
    <main className={`player${cur.rest ? ' resting' : ''}`}>
      <div className="row-flex gap-m" style={{ padding: 16 }}>
        <IconButton icon={X} label="End workout" onClick={() => void confirmExit()} />
        <T v="title" as="h1">
          {w.title}
        </T>
      </div>
      <div className="inner">
        <div
          className="progress-bar"
          style={{ alignSelf: 'stretch' }}
          role="progressbar"
          aria-label="Workout progress"
          aria-valuemin={0}
          aria-valuemax={steps.length}
          aria-valuenow={idx}
        >
          <div style={{ width: `${(idx / steps.length) * 100}%` }} />
        </div>
        <T v="small" className="mt-s" style={{ color: 'inherit', opacity: 0.8 }}>
          {setsDone} of {setsPlanned} sets done
        </T>
        <div style={{ flex: 1, minHeight: 16 }} />
        <div aria-live="polite" className="stack" style={{ alignItems: 'center' }}>
          <T v="headline" center as="h2">
            {cur.rest ? 'REST' : ex.name}
          </T>
          {!cur.rest && <T v="title-medium">{ex.nameHi}</T>}
          <T v="title-medium" className="mt-s" style={{ opacity: 0.75 }}>
            {cur.rest ? `Next: ${exerciseById[steps[idx + 1].item.exerciseId].name}` : `Set ${cur.setNo} of ${cur.item.sets}`}
          </T>
        </div>
        {!cur.rest && (
          <div className="mt-xl" style={{ alignSelf: 'stretch', maxWidth: 420, margin: '24px auto 0', width: '100%' }}>
            <DemoVideo
              exercise={ex}
              maxHeight={240}
              aspectRatio={16 / 10}
              fallback={
                <div className="demo-fallback" style={{ minHeight: 160 }}>
                  {ex.cues.map((c) => (
                    <T key={c} v="body-medium">
                      {c}
                    </T>
                  ))}
                </div>
              }
            />
          </div>
        )}
        <div className="count mt-xl" role="timer" aria-live="off">
          {timed ? String(Math.max(0, remaining)) : `${cur.item.reps} reps`}
        </div>
        <div style={{ flex: 1, minHeight: 16 }} />
        <div className="row-flex gap-m" style={{ justifyContent: 'center', marginBottom: 24, flexWrap: 'wrap' }}>
          {timed ? (
            <Button
              kind={cur.rest ? 'white' : 'tonal'}
              icon={paused ? Play : Pause}
              label={paused ? 'Resume' : 'Pause'}
              onClick={() => setPaused((p) => !p)}
            />
          ) : (
            <Button icon={Check} label="Done" onClick={() => advance(true)} />
          )}
          <Button kind={cur.rest ? 'white' : 'text'} icon={SkipForward} label={cur.rest ? 'Skip rest' : 'Skip'} onClick={() => advance(false)} />
        </div>
      </div>

      <Modal open={rating} onClose={() => {}} dismissable={false} labelledBy={rateId}>
        <T v="title" as="h2" id={rateId}>
          How hard was it?
        </T>
        <T v="title-medium" center className="mt-l">
          {rpe} / 10 · {effortLabel(rpe)}
        </T>
        <input
          type="range"
          min={1}
          max={10}
          step={1}
          value={rpe}
          onChange={(e) => setRpe(Number(e.target.value))}
          aria-label="Effort from 1 to 10"
          aria-valuetext={`${rpe}, ${effortLabel(rpe)}`}
        />
        <T v="small">We use this to adjust next week's plan.</T>
        <Button label="Save" onClick={save} block className="mt-l" />
      </Modal>
    </main>
  );
}
