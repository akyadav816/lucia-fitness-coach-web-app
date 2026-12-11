/**
 * The Claude call behind Lucia's chat replies.
 *
 * One Messages API request per user message: no agent loop, no tools. The
 * model returns structured output (CoachTurn) and our code decides what to do
 * with it. The model never touches the database: it can only *propose* plan
 * note and fasting changes, which brain.ts validates and applies.
 *
 * Request settings:
 * - model: COACH_MODEL (default claude-opus-5-5), effort: COACH_EFFORT (medium)
 * - output_config.format: CoachTurn (validated JSON via zod)
 * - system: [PERSONA (prompt-cached), per-user COACH RECORD]
 * - server-side fallback ("default"): if the model declines for policy
 *   reasons, the API retries on a fallback model inside the same call.
 */
import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { z } from 'zod';

import { settings } from '../config';
import { Day, FastingSet } from './fasting';
import { PERSONA } from './prompt';

export const CoachTurn = z.object({
  reply: z.string().describe('What Lucia says to the user.'),
  add_notes: z.array(z.string()).describe('Plan notes to add.'),
  remove_notes: z.array(z.string()).describe('Existing plan notes to remove, copied exactly.'),
  set_fasting: z.array(FastingSet).describe('Weekly fasting days to add or change.'),
  clear_fasting: z.array(Day).describe('Weekdays that are no longer fasting days.'),
});
export type CoachTurn = z.infer<typeof CoachTurn>;

export const emptyTurn = (reply: string): CoachTurn => ({
  reply,
  add_notes: [],
  remove_notes: [],
  set_fasting: [],
  clear_fasting: [],
});

export type ChatHistory = { role: 'user' | 'assistant'; content: string }[];

/** The model could not produce a reply (API error, refusal, unusable output). */
export class CoachUnavailable extends Error {}

export interface CoachLLM {
  respond(context: string, history: ChatHistory): Promise<CoachTurn>;
}

export const FALLBACK_BETA = 'server-side-fallback-2026-07-01';

export function anthropicClient(timeoutMs = 60_000): Anthropic | null {
  const key = settings().ANTHROPIC_API_KEY;
  return key ? new Anthropic({ apiKey: key, timeout: timeoutMs, maxRetries: 2 }) : null;
}

type Log = { info: (o: object, m: string) => void; warn: (o: object, m: string) => void; error: (o: object, m: string) => void };

export class ClaudeCoachLLM implements CoachLLM {
  constructor(
    private readonly log: Log,
    private readonly client: Anthropic | null = anthropicClient(),
  ) {}

  async respond(context: string, history: ChatHistory): Promise<CoachTurn> {
    const s = settings();
    if (!this.client) {
      this.log.error({}, 'ANTHROPIC_API_KEY is not set; Lucia chat is unavailable');
      throw new CoachUnavailable('not_configured');
    }
    let r;
    try {
      r = await this.client.beta.messages.parse({
        model: s.COACH_MODEL,
        max_tokens: 8000,
        betas: [FALLBACK_BETA],
        fallbacks: 'default',
        system: [
          { type: 'text', text: PERSONA, cache_control: { type: 'ephemeral' } },
          { type: 'text', text: context },
        ],
        messages: history,
        output_config: { effort: s.COACH_EFFORT, format: betaZodOutputFormat(CoachTurn) },
      });
    } catch (e) {
      if (e instanceof Anthropic.RateLimitError) this.log.warn({ status: 429 }, 'Claude rate limited');
      else if (e instanceof Anthropic.APIError) this.log.error({ status: e.status, err: e.message }, 'Claude API error');
      else this.log.error({ err: String(e) }, 'Claude request failed');
      throw new CoachUnavailable('api_error');
    }
    if (r.stop_reason === 'refusal') {
      this.log.warn({ category: r.stop_details?.category, requestId: r._request_id }, 'Claude refused');
      throw new CoachUnavailable('refusal');
    }
    if (r.stop_reason === 'max_tokens' || !r.parsed_output) {
      this.log.error({ stop: r.stop_reason, requestId: r._request_id }, 'Claude output unusable');
      throw new CoachUnavailable('bad_output');
    }
    const u = r.usage;
    this.log.info(
      { model: r.model, in: u.input_tokens, cacheRead: u.cache_read_input_tokens, out: u.output_tokens },
      'coach reply',
    );
    return r.parsed_output;
  }
}
