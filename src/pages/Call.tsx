/**
 * A voice call with Lucia over LiveKit (WebRTC in the browser; no phone number).
 *
 * kind "daily": the check-in call. kind "onboarding": the first call; when it
 * ends, the profile draft Lucia heard is handed to the onboarding page for the
 * user to review. Test mode without LiveKit: the server runs a scripted call at
 * once and this page just shows the result.
 *
 * Browsers only play audio after a user gesture; if Lucia's voice is blocked,
 * a "Turn on sound" button appears.
 */
import { Mic, MicOff, PhoneOff, Phone, Volume2 } from 'lucide-react';
import { Room, RoomEvent, Track, type Participant, type RemoteTrack } from 'livekit-client';
import { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';

import { useGoBack } from '../components/layout';
import { Button, Card, LuciaAvatar, T, type IconType } from '../components/ui';
import { analytics } from '../services/analytics';
import { ApiError, callDone, type CallResult, type CallStart } from '../services/api';
import { markChatStale, putDraft } from '../state/draft';
import { coach } from '../state/hooks';
import { APP_NAME, COACH_NAME } from '../theme';

type Phase = 'starting' | 'connecting' | 'waiting' | 'live' | 'finishing' | 'done' | 'error';
const SOFT = 'rgba(255,255,255,0.85)';

export default function CallPage() {
  const [params] = useSearchParams();
  const kind: 'daily' | 'onboarding' = params.get('kind') === 'onboarding' ? 'onboarding' : 'daily';
  const navigate = useNavigate();
  const goBack = useGoBack(kind === 'onboarding' ? '/onboarding' : '/coach');
  const [phase, setPhase] = useState<Phase>('starting');
  const [error, setError] = useState<string | null>(null);
  const [needsCoach, setNeedsCoach] = useState(false);
  const [simulated, setSimulated] = useState(false);
  const [muted, setMuted] = useState(false);
  const [connected, setConnected] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [soundBlocked, setSoundBlocked] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [result, setResult] = useState<CallResult | null>(null);
  const room = useRef<Room | null>(null);
  const call = useRef<CallStart | null>(null);
  const finishing = useRef(false);
  const audio = useRef<HTMLDivElement>(null);
  /** One server call per page visit, even when React runs the effect twice (StrictMode). */
  const starting = useRef<Promise<CallStart> | null>(null);
  const inCall = phase === 'connecting' || phase === 'waiting' || phase === 'live';

  const fail = (message: string) => {
    setPhase('error');
    setError(message);
  };

  /** Wait for the server to finish the summary (and the onboarding draft). */
  const afterCall = async () => {
    if (finishing.current || !call.current) return;
    finishing.current = true;
    setPhase('finishing');
    let r: CallResult | null = null;
    for (let i = 0; i < 30; i++) {
      try {
        const x = await coach.api.getCall(call.current.callId);
        if (callDone(x)) {
          r = x;
          break;
        }
      } catch {
        // Keep polling.
      }
      await new Promise((ok) => setTimeout(ok, 2000));
    }
    setResult(r);
    if (r?.planChanged) await coach.pullFromServer();
    analytics.track(`${kind}_call_finished`, {
      status: r?.status ?? 'unknown',
      seconds: r?.durationSeconds ?? 0,
      simulated: call.current.simulated,
      web: true,
    });
    setPhase('done');
  };

  const hangUp = async () => {
    await room.current?.disconnect();
    await afterCall();
  };

  useEffect(() => {
    document.title = `Call with ${COACH_NAME} · ${APP_NAME}`;
    let cancelled = false;
    const el = audio.current;
    (async () => {
      try {
        starting.current ??= (() => {
          analytics.track(`${kind}_call_started`);
          return coach.api.startCall(kind);
        })();
        const c = await starting.current;
        if (cancelled) return;
        call.current = c;
        if (c.simulated) {
          setSimulated(true);
          setPhase('live');
          await new Promise((ok) => setTimeout(ok, 2000));
          if (!cancelled) await afterCall();
          return;
        }
        setPhase('connecting');
        const r = new Room({ adaptiveStream: false, dynacast: false });
        room.current = r;
        r.on(RoomEvent.ParticipantConnected, () => setPhase('live'))
          .on(RoomEvent.TrackSubscribed, (track: RemoteTrack) => {
            if (track.kind === Track.Kind.Audio && el) el.appendChild(track.attach());
          })
          .on(RoomEvent.TrackUnsubscribed, (track: RemoteTrack) => track.detach().forEach((x) => x.remove()))
          .on(RoomEvent.AudioPlaybackStatusChanged, () => setSoundBlocked(!r.canPlaybackAudio))
          .on(RoomEvent.ActiveSpeakersChanged, (speakers: Participant[]) => setSpeaking(speakers.some((p) => !p.isLocal)))
          .on(RoomEvent.Disconnected, () => void afterCall());
        await r.connect(c.url, c.token);
        try {
          await r.localParticipant.setMicrophoneEnabled(true);
        } catch {
          await r.disconnect();
          finishing.current = true; // nothing to summarise
          return fail(`${COACH_NAME} needs your microphone for calls. Allow it in your browser's site settings, then try again.`);
        }
        setConnected(true);
        setSoundBlocked(!r.canPlaybackAudio);
        if (!cancelled) setPhase(r.remoteParticipants.size ? 'live' : 'waiting');
      } catch (e) {
        if (cancelled) return;
        if (e instanceof ApiError) {
          setNeedsCoach(e.needsCoach);
          if (e.needsCoach) analytics.track('paywall_shown', { from: 'call' });
          fail(e.isNetwork ? "You're offline. Please try again when connected." : e.message);
        } else {
          fail("Couldn't connect the call. Please check your internet and try again.");
        }
      }
    })();
    return () => {
      cancelled = true;
      void room.current?.disconnect();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Call clock.
  useEffect(() => {
    if (!inCall || simulated) return;
    const t = setInterval(() => setSeconds((x) => x + 1), 1000);
    return () => clearInterval(t);
  }, [inCall, simulated]);

  // Closing the tab mid-call: ask first.
  useEffect(() => {
    if (!inCall) return;
    const onBefore = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', onBefore);
    return () => window.removeEventListener('beforeunload', onBefore);
  }, [inCall]);

  const done = () => {
    if (kind === 'onboarding') putDraft(result?.profileDraft ?? null);
    else markChatStale(); // the call summary is now in the chat
    goBack();
  };

  const status = {
    starting: 'Starting the call…',
    connecting: 'Connecting…',
    waiting: `Calling ${COACH_NAME}…`,
    live: simulated ? '🧪 Test call (simulated, no audio)' : speaking ? `${COACH_NAME} is speaking` : 'Listening…',
    finishing: 'Saving the call summary…',
    done: 'Call ended',
    error: 'Call not connected',
  }[phase];
  const clock = `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;

  return (
    <main className="call-screen">
      <div ref={audio} hidden />
      <div className="inner">
        <T v="label" color={SOFT}>
          {kind === 'onboarding' ? 'Getting to know you' : 'Daily check-in'}
        </T>
        <div style={{ flex: 1, minHeight: 24 }} />
        <div className={`call-halo${speaking ? ' speaking' : ''}`}>
          <LuciaAvatar size={132} glow />
        </div>
        <T v="headline-large" as="h1" className="mt-xl">
          {COACH_NAME}
        </T>
        <T v="title-medium" color={SOFT} center className="mt-xs" role="status">
          {status}
        </T>
        {inCall && seconds > 0 && (
          <T v="body" color={SOFT} className="mt-xs tabular">
            {clock}
          </T>
        )}
        {soundBlocked && inCall && (
          <Button
            kind="white"
            compact
            icon={Volume2}
            label="Turn on sound"
            className="mt-m"
            onClick={() => void room.current?.startAudio()}
          />
        )}
        <div style={{ height: 24 }} />
        {phase === 'done' && (
          <Card style={{ background: '#fff', alignSelf: 'stretch' }}>
            <div className="pad">
              <div className="row-flex gap-xs" style={{ color: 'var(--brand-deep)' }}>
                <Phone size={16} aria-hidden />
                <T v="title-small">Call summary</T>
              </div>
              <T v="body-medium" color="#2B1A14" className="mt-s">
                {result?.summary ?? `The summary will appear in your chat with ${COACH_NAME} shortly.`}
              </T>
              {result?.planChanged && (
                <T v="small" color="#5C4A43" className="mt-s">
                  {COACH_NAME} updated your plan.
                </T>
              )}
            </div>
          </Card>
        )}
        {phase === 'error' && (
          <div role="alert" style={{ alignSelf: 'stretch', padding: 16, borderRadius: 16, background: 'rgba(255,255,255,0.16)' }}>
            <T v="body" center>
              {error}
            </T>
          </div>
        )}
        <div style={{ flex: 1, minHeight: 24 }} />
        {inCall ? (
          <div className="row-flex" style={{ justifyContent: 'space-evenly', alignSelf: 'stretch' }}>
            <Round
              icon={muted ? MicOff : Mic}
              label={muted ? 'Unmute' : 'Mute'}
              background={muted ? '#FFFFFF' : 'rgba(255,255,255,0.22)'}
              color={muted ? 'var(--brand-deep)' : '#FFFFFF'}
              onClick={
                connected
                  ? async () => {
                      await room.current!.localParticipant.setMicrophoneEnabled(muted);
                      setMuted((m) => !m);
                    }
                  : undefined
              }
            />
            <Round icon={PhoneOff} label="End" size={76} background="var(--danger)" color="#FFFFFF" onClick={() => void hangUp()} />
          </div>
        ) : phase === 'finishing' || phase === 'starting' ? (
          <span
            className="spinner"
            style={{ borderColor: 'rgba(255,255,255,0.3)', borderTopColor: '#fff' }}
            role="status"
            aria-label="Please wait"
          />
        ) : phase === 'error' && needsCoach ? (
          <Button kind="white" label="Start free trial" block onClick={() => navigate('/subscription', { replace: true })} />
        ) : (
          <Button
            kind="white"
            label={kind === 'onboarding' && result?.profileDraft ? 'Review my details' : 'Done'}
            onClick={done}
            block
            style={{ minHeight: 56 }}
          />
        )}
      </div>
    </main>
  );
}

function Round({
  icon: Icon,
  label,
  background,
  color,
  onClick,
  size = 64,
}: {
  icon: IconType;
  label: string;
  background: string;
  color: string;
  onClick?: () => void;
  size?: number;
}) {
  return (
    <div className="stack" style={{ alignItems: 'center', width: 96 }}>
      {/* Same-height slot for every button, so the labels line up. */}
      <div style={{ height: 76, display: 'flex', alignItems: 'center' }}>
        <button
          type="button"
          className="round-button"
          aria-label={label}
          onClick={onClick}
          disabled={!onClick}
          style={{ width: size, height: size, background, color }}
        >
          <Icon size={size * 0.42} aria-hidden />
        </button>
      </div>
      <T v="label-medium" className="mt-s" aria-hidden>
        {label}
      </T>
    </div>
  );
}
