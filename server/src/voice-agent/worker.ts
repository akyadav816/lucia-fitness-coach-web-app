/**
 * Lucia's real-time voice worker (LiveKit Agents for Node).
 *
 * Run:   npm run voice:dev      # local development
 *        npm run voice:start    # production
 *
 * How a call works
 * 1. The API (POST /calls) gives the phone a token for room `lucia-<call id>`;
 *    the token asks LiveKit to dispatch this agent ("lucia-voice") with
 *    metadata {callId, kind}.
 * 2. This worker loads the user's coach record from the database, builds
 *    Lucia's call instructions and talks to the user:
 *    speech-to-text (Sarvam or Deepgram) -> Claude -> text-to-speech (Sarvam).
 * 3. Hard time limit per call type (cost guard): 30 s before the limit Lucia is
 *    told to wrap up, then the session closes.
 * 4. On close, finishCall() writes the summary, plan changes and (onboarding)
 *    profile draft. The transcript is kept only with recording consent.
 *
 * Privacy: `record: false`, so LiveKit does not upload audio or transcripts to
 * its own observability storage, whatever the project default is.
 */
import 'dotenv/config';

import { fileURLToPath } from 'node:url';

import { type JobContext, type JobProcess, ServerOptions, cli, defineAgent, voice } from '@livekit/agents';
import * as anthropic from '@livekit/agents-plugin-anthropic';
import * as deepgram from '@livekit/agents-plugin-deepgram';
import * as sarvam from '@livekit/agents-plugin-sarvam';
import * as silero from '@livekit/agents-plugin-silero';
import { eq } from 'drizzle-orm';

import { recentActivity } from '../coach/brain';
import { buildContext } from '../coach/prompt';
import { configure, settings, useMockLlm } from '../config';
import { connect, type Db } from '../db/client';
import { callSessions, coachRecords, type CallSession, type TranscriptLine } from '../db/schema';
import { MockCallAnalyzer } from '../testmode';
import { todayIst } from '../time';
import { ClaudeCallAnalyzer, finishCall } from '../voice/postcall';
import { OPENING_DAILY, OPENING_ONBOARDING, WRAP_UP, callInstructions } from '../voice/prompts';

configure();
let database: Db | undefined;
const db = () => (database ??= connect(settings().DATABASE_URL).db);

const log = {
  info: (o: object, m: string) => console.log(JSON.stringify({ level: 'info', msg: m, ...o })),
  error: (o: object, m: string) => console.error(JSON.stringify({ level: 'error', msg: m, ...o })),
};

function key(value: string | undefined, name: string): string {
  if (!value) throw new Error(`${name} is not set`);
  return value;
}

/**
 * Claude for voice: same model as chat, lower effort for fast spoken turns.
 * The plugin has no effort option, so it is added to every request. The call
 * runs without tools, so no thinking blocks need carrying between turns.
 */
class LuciaVoiceLLM extends anthropic.LLM {
  override chat(opts: Parameters<anthropic.LLM['chat']>[0]) {
    const extra = { output_config: { effort: settings().VOICE_LLM_EFFORT }, ...(opts.extraKwargs ?? {}) };
    return super.chat({ ...opts, extraKwargs: extra });
  }
}

function buildLlm() {
  const s = settings();
  const apiKey = key(s.ANTHROPIC_API_KEY, 'ANTHROPIC_API_KEY');
  return new LuciaVoiceLLM({
    model: s.COACH_MODEL,
    apiKey,
    maxRetries: 0, // retries are left to the agent loop
    maxTokens: 2000, // spoken replies are short
  });
}

function buildStt() {
  const s = settings();
  if (s.VOICE_STT === 'deepgram') {
    return new deepgram.STT({ model: s.DEEPGRAM_MODEL, language: 'multi', apiKey: key(s.DEEPGRAM_API_KEY, 'DEEPGRAM_API_KEY') });
  }
  return new sarvam.STT({
    model: s.SARVAM_STT_MODEL as 'saaras:v3',
    languageCode: s.VOICE_LANGUAGE,
    mode: s.SARVAM_STT_MODE, // codemix: Hindi in Devanagari, English words kept in English
    apiKey: key(s.SARVAM_API_KEY, 'SARVAM_API_KEY'),
  });
}

function buildTts() {
  const s = settings();
  return new sarvam.TTS({
    model: s.SARVAM_TTS_MODEL as 'bulbul:v3',
    targetLanguageCode: s.VOICE_LANGUAGE,
    speaker: s.SARVAM_TTS_SPEAKER, // warm female voice for the Lucia persona
    apiKey: key(s.SARVAM_API_KEY, 'SARVAM_API_KEY'),
  });
}

/** Mark the call active and build its instructions. */
async function loadCall(callId: string): Promise<[CallSession, string]> {
  const [call] = await db().select().from(callSessions).where(eq(callSessions.id, callId)).limit(1);
  if (!call) throw new Error(`unknown call ${callId}`);
  let context: string | null = null;
  if (call.kind === 'daily') {
    const [record] = await db().select().from(coachRecords).where(eq(coachRecords.userId, call.userId)).limit(1);
    const today = todayIst();
    const { workouts, days } = await recentActivity(db(), call.userId, today);
    context = buildContext({ today, profile: record!.profile!, plan: record?.plan, workouts, days });
  }
  const [active] = await db()
    .update(callSessions)
    .set({ status: 'active', startedAt: new Date() })
    .where(eq(callSessions.id, callId))
    .returning();
  return [active, callInstructions(call.kind, context)];
}

async function markFailed(callId: string, reason: string) {
  const [call] = await db().select().from(callSessions).where(eq(callSessions.id, callId)).limit(1);
  if (!call || call.status === 'ended') return;
  await db()
    .update(callSessions)
    .set({ status: 'failed', endedAt: new Date(), summary: "The call couldn't connect. Please try again, or chat with Lucia." })
    .where(eq(callSessions.id, callId));
  log.error({ callId, reason }, 'call failed to start');
}

async function finish(callId: string, transcript: TranscriptLine[]) {
  const [call] = await db().select().from(callSessions).where(eq(callSessions.id, callId)).limit(1);
  if (!call || call.status === 'ended') return;
  const analyzer = useMockLlm() ? new MockCallAnalyzer() : new ClaudeCallAnalyzer();
  await finishCall(db(), call, transcript, analyzer, log);
}

export default defineAgent({
  // Load the voice-activity model once per worker process, not per call.
  prewarm: async (proc: JobProcess) => {
    proc.userData.vad = await silero.VAD.load();
  },

  entry: async (ctx: JobContext) => {
    const meta = JSON.parse(ctx.job.metadata || '{}') as { callId: string; kind: string };
    const callId = meta.callId;
    const s = settings();
    const [call, instructions] = await loadCall(callId);
    const maxSeconds = call.kind === 'onboarding' ? s.CALL_MAX_SECONDS_ONBOARDING : s.CALL_MAX_SECONDS_DAILY;

    const transcript: TranscriptLine[] = [];
    let finished = false;
    let started = false;
    const close = async () => {
      if (finished) return;
      finished = true;
      if (started) await finish(callId, [...transcript]);
      else await markFailed(callId, 'session never started');
    };
    // Registered first, so a crash below still closes the call record.
    ctx.addShutdownCallback(close);

    let session: voice.AgentSession;
    try {
      session = new voice.AgentSession({
        stt: buildStt(),
        llm: buildLlm(),
        tts: buildTts(),
        vad: ctx.proc.userData.vad as silero.VAD,
      });
    } catch (e) {
      await markFailed(callId, String(e));
      finished = true;
      ctx.shutdown('setup failed');
      return;
    }

    session.on(voice.AgentSessionEventTypes.ConversationItemAdded, (ev) => {
      const item = ev.item as { role?: string; textContent?: string };
      if ((item.role === 'user' || item.role === 'assistant') && item.textContent) {
        transcript.push({ role: item.role, text: item.textContent });
      }
    });

    await ctx.connect(); // join the call's room before starting the voice pipeline
    await session.start({
      agent: new voice.Agent({ instructions }),
      room: ctx.room,
      inputOptions: { participantIdentity: call.userId, closeOnDisconnect: true, deleteRoomOnClose: true },
      record: false,
    });
    started = true;
    session.generateReply({ instructions: call.kind === 'onboarding' ? OPENING_ONBOARDING : OPENING_DAILY });

    // Cost guard: ask Lucia to wrap up 30 s before the limit, then end the call.
    setTimeout(
      () => {
        if (finished) return;
        session.generateReply({ instructions: WRAP_UP });
        setTimeout(() => {
          if (finished) return;
          log.info({ callId, maxSeconds }, 'call reached its time limit');
          ctx.shutdown('time limit');
        }, 30_000);
      },
      Math.max(0, maxSeconds - 30) * 1000,
    );
  },
});

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  cli.runApp(new ServerOptions({ agent: fileURLToPath(import.meta.url), agentName: settings().VOICE_AGENT_NAME }));
}
