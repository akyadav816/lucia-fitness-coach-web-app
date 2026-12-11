/**
 * Usage events from the app, and the metrics dashboard.
 *
 * POST /events: batches of events (screen funnel, feature use, crashes).
 * - Event names come from a fixed list; unknown names are dropped.
 * - Properties are small and whitelisted: at most 8 keys of short strings,
 *   numbers or booleans. Health details (weight, answers, chat text) are never
 *   sent; the app only sends things like {"kind": "daily"} or {"plan": "monthly"}.
 * - Works before sign-in (installId only) and after (also linked to the user).
 *
 * GET /admin/metrics: the closed-test numbers (src/metrics.ts), protected by the
 * X-Admin-Token header. Disabled (404) when ADMIN_TOKEN isn't set.
 */
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';

import { optionalUser, safeEqual } from '../auth/security';
import { settings } from '../config';
import type { AppContext } from '../context';
import { events } from '../db/schema';
import { HttpError, notFound, parse } from '../http/errors';
import { computeMetrics } from '../metrics';

export const EVENT_NAMES = new Set([
  // funnel
  'app_open', 'otp_requested', 'signed_in', 'consent_given',
  'onboarding_call_started', 'onboarding_call_finished', 'onboarding_completed',
  // engagement
  'workout_started', 'workout_completed', 'chat_sent', 'daily_call_started', 'daily_call_finished',
  'weekly_report_opened', 'health_connected', 'fasting_changed', 'reminder_opened',
  // money
  'paywall_shown', 'purchase_started', 'trial_started', 'subscribed', 'subscription_cancelled',
  // quality
  'app_error',
]);
export const MAX_PROPS = 8;
export const MAX_VALUE_CHARS = 120;
export const MAX_ERROR_CHARS = 1500; // app_error "message"/"stack" only

const EventIn = z.strictObject({
  name: z.string().max(48),
  at: z.iso.datetime({ offset: true }),
  props: z.record(z.string(), z.unknown()).default({}),
});
const EventBatch = z.strictObject({
  installId: z.string().regex(/^[0-9a-f-]{36}$/),
  appVersion: z.string().max(32).nullish(),
  events: z.array(EventIn).max(50),
});
const MetricsQuery = z.object({ days: z.coerce.number().int().min(1).max(365).default(30) });

export function cleanProps(name: string, props: Record<string, unknown>): Record<string, string | number | boolean> {
  const out: Record<string, string | number | boolean> = {};
  for (const [k, v] of Object.entries(props).slice(0, MAX_PROPS)) {
    if (k.length > 32) continue;
    if (typeof v === 'boolean' || (typeof v === 'number' && Number.isFinite(v))) out[k] = v;
    else if (typeof v === 'string') {
      const limit = name === 'app_error' && (k === 'message' || k === 'stack') ? MAX_ERROR_CHARS : MAX_VALUE_CHARS;
      out[k] = v.slice(0, limit);
    }
  }
  return out;
}

export function eventRoutes(app: FastifyInstance, { db }: AppContext): void {
  app.post('/events', async (req, reply) => {
    const body = parse(EventBatch, req.body);
    const user = await optionalUser(db, req);
    const now = Date.now();
    const rows = body.events
      .filter((e) => EVENT_NAMES.has(e.name))
      .map((e) => {
        let at = new Date(e.at);
        // Phone clock is off: keep the event, trust the server time.
        if (!(at.getTime() >= now - 30 * 86_400_000 && at.getTime() <= now + 10 * 60_000)) at = new Date(now);
        return {
          installId: body.installId,
          userId: user?.id ?? null,
          name: e.name,
          props: cleanProps(e.name, e.props),
          appVersion: body.appVersion ?? null,
          occurredAt: at,
        };
      });
    if (rows.length) await db.insert(events).values(rows);
    return reply.status(202).send({ accepted: rows.length });
  });

  app.get('/admin/metrics', async (req) => {
    const token = settings().ADMIN_TOKEN;
    if (!token) throw notFound();
    const given = req.headers['x-admin-token'];
    if (typeof given !== 'string' || !safeEqual(given, token)) throw new HttpError(401, 'Admin token required');
    const { days } = parse(MetricsQuery, req.query);
    return computeMetrics(db, days);
  });
}
