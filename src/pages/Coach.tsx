/**
 * Chat with Lucia. Replies come from the server's coach brain, which reads the
 * user's current coach record before every answer. Red flags get the safety
 * reply at once, even offline.
 */
import { ArrowUp, Phone, ShieldAlert } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';

import { TopBar } from '../components/layout';
import { Button, Loading, LuciaAvatar, T } from '../components/ui';
import { RED_FLAG_MESSAGE, containsRedFlag } from '../engine/safety';
import { addDays, dayKey } from '../models/logs';
import { analytics } from '../services/analytics';
import { ApiError } from '../services/api';
import { useCoach } from '../state/hooks';
import { COACH_NAME } from '../theme';

type Msg = { text: string; fromUser?: boolean; alert?: boolean; info?: boolean; upsell?: boolean };
const CALL_PREFIX = 'Call summary: ';

export default function CoachChat() {
  const s = useCoach();
  const navigate = useNavigate();
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [loading, setLoading] = useState(true);
  const [waiting, setWaiting] = useState(false);
  const [text, setText] = useState('');
  const scroller = useRef<HTMLDivElement>(null);

  const opening = useCallback((): string => {
    const ySteps = s.days[dayKey(addDays(new Date(), -1))]?.steps ?? 0;
    const target = s.plan!.stepTarget;
    const name = s.profile!.name;
    const w = s.todayWorkout!;
    if (ySteps === 0) {
      return (
        `Hi ${name}! I'm ${COACH_NAME}, your coach. Today's goal is ${target} steps and ` +
        `${w.isRest ? 'a rest-day walk' : `your ${w.title} workout`}. Ask me anything about food, workouts or motivation.`
      );
    }
    return `Hi ${name}! You did ${ySteps} steps yesterday. ${ySteps >= target ? 'Great job!' : `Let's try for ${target} today.`} How are you feeling?`;
  }, [s]);

  useEffect(() => {
    let live = true;
    (async () => {
      let lines: Msg[] = [];
      try {
        lines = (await s.api.chatHistory()).map((l) => ({ text: l.content, fromUser: l.role === 'user', alert: l.redFlag }));
      } catch {
        // Offline: start with the opening line.
      }
      if (!live) return;
      setMsgs(lines.length ? lines : [{ text: opening() }]);
      setLoading(false);
    })();
    return () => {
      live = false;
    };
  }, [s, opening]);

  // Keep the newest message in view.
  useEffect(() => {
    const el = scroller.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [msgs, waiting, loading]);

  const add = (m: Msg) => setMsgs((x) => [...x, m]);

  const send = async () => {
    const t = text.trim();
    if (!t || waiting) return;
    setText('');
    add({ text: t, fromUser: true });
    setWaiting(true);

    if (containsRedFlag(t)) {
      add({ text: RED_FLAG_MESSAGE, alert: true });
      setWaiting(false);
      s.api.chat(t).catch(() => {}); // still recorded on the server
      return;
    }
    analytics.track('chat_sent');
    try {
      const r = await s.api.chat(t);
      add({ text: r.reply, alert: r.redFlag });
      if (r.planChanged && r.plan) {
        await s.adoptServerPlan(r.plan);
        add({ text: `${COACH_NAME} updated your plan. See it on the Today and Plan pages.`, info: true });
      }
    } catch (e) {
      const err = e instanceof ApiError ? e : new ApiError(0, 'No internet connection.');
      add({
        text: err.isNetwork ? "You're offline. I'll be here when you're back online." : err.message,
        info: true,
        upsell: err.needsCoach,
      });
      if (err.needsCoach) analytics.track('paywall_shown', { from: 'chat' });
    }
    setWaiting(false);
  };

  return (
    <>
      <TopBar title={COACH_NAME} settings />
      <div className="chat" style={{ maxWidth: 820, margin: '0 auto' }}>
        <div className="gradient row-flex gap-m" style={{ margin: '0 16px 8px', borderRadius: 20, padding: 12 }}>
          <LuciaAvatar size={44} ring />
          <div className="grow">
            <T v="title-medium">Talk to {COACH_NAME}</T>
            <T v="small" color="rgba(255,255,255,0.85)">
              5-minute check-in call
            </T>
          </div>
          <Button kind="white" compact icon={Phone} label="Call" onClick={() => navigate('/call?kind=daily')} />
        </div>
        {loading ? (
          <Loading />
        ) : (
          <div ref={scroller} className="chat-scroll" role="log" aria-live="polite" aria-label={`Conversation with ${COACH_NAME}`}>
            {msgs.map((m, i) => {
              if (m.info) return <InfoLine key={i} m={m} onUpsell={() => navigate('/subscription')} />;
              const prev = msgs[i - 1];
              const showAvatar = !m.fromUser && !(prev && !prev.fromUser && !prev.info);
              return <Bubble key={i} m={m} showAvatar={showAvatar} />;
            })}
            {waiting && <Typing />}
          </div>
        )}
        <form
          className="chat-input"
          onSubmit={(e) => {
            e.preventDefault();
            void send();
          }}
        >
          <textarea
            value={text}
            rows={1}
            maxLength={2000}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              // Enter sends; Shift+Enter starts a new line.
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                void send();
              }
            }}
            placeholder={`Message ${COACH_NAME}`}
            aria-label={`Message ${COACH_NAME}`}
          />
          <button type="submit" className="send-button" aria-label="Send" disabled={waiting || !text.trim()}>
            <ArrowUp size={24} aria-hidden />
          </button>
        </form>
      </div>
    </>
  );
}

function InfoLine({ m, onUpsell }: { m: Msg; onUpsell: () => void }) {
  return (
    <div className="info-line">
      <span>{m.text}</span>
      {m.upsell && <Button kind="text" compact label={`See ${COACH_NAME} Coach`} onClick={onUpsell} />}
    </div>
  );
}

/** One message: Lucia's on the left with her avatar (once per group), the user's
 * on the right in saffron. Safety replies are highlighted; call summaries get a label. */
function Bubble({ m, showAvatar }: { m: Msg; showAvatar: boolean }) {
  const user = !!m.fromUser;
  const alert = !user && !!m.alert; // only Lucia's safety reply is highlighted
  const isCall = !user && m.text.startsWith(CALL_PREFIX);
  const text = isCall ? m.text.slice(CALL_PREFIX.length) : m.text;
  return (
    <div className="bubble-row" style={{ marginTop: showAvatar || user ? 8 : 2 }}>
      {!user && (showAvatar ? <LuciaAvatar size={28} /> : <span style={{ width: 28, flexShrink: 0 }} />)}
      <div className={`bubble ${user ? 'user' : 'coach'}${alert ? ' alert' : ''}`}>
        <span className="sr-only">{user ? 'You: ' : `${COACH_NAME}: `}</span>
        {(isCall || alert) && (
          <span className="row-flex gap-xs t-label-medium" style={{ marginBottom: 4 }}>
            {alert ? <ShieldAlert size={14} aria-hidden /> : <Phone size={14} aria-hidden />}
            {alert ? 'Safety first' : 'Call summary'}
          </span>
        )}
        {text}
      </div>
    </div>
  );
}

function Typing() {
  return (
    <div className="bubble-row" style={{ marginTop: 8 }}>
      <LuciaAvatar size={28} />
      <div className="bubble coach">
        <T v="small" as="span" style={{ fontStyle: 'italic' }}>
          {COACH_NAME} is typing…
        </T>
      </div>
    </div>
  );
}
