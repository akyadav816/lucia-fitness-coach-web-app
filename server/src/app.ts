/**
 * The HTTP API (Fastify). buildApp() wires routes to a database and services,
 * so tests can build an app on an in-memory database with fake services.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import cookie from '@fastify/cookie';
import cors from '@fastify/cors';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyServerOptions } from 'fastify';

import { razorpayEnabled, settings, useMockLlm } from './config';
import { defaultServices, type AppContext, type Services } from './context';
import type { Db } from './db/client';
import { installErrorHandler } from './http/errors';
import { authRoutes } from './routes/auth';
import { billingRoutes } from './routes/billing';
import { callRoutes } from './routes/calls';
import { coachRoutes } from './routes/coach';
import { eventRoutes } from './routes/events';
import { meRoutes } from './routes/me';
import { reportRoutes } from './routes/reports';
import { webBillingRoutes } from './routes/webBilling';

export const API_VERSION = '0.4.0';

/** TRUST_PROXY: unset = trust no proxy; "true"; a hop count ("1"); or addresses/CIDRs. */
function trustProxy(v: string | undefined): boolean | string | ((addr: string, hop: number) => boolean) {
  if (!v) return false;
  if (v === 'true') return true;
  if (/^\d+$/.test(v)) {
    const hops = Number(v);
    return (_addr, hop) => hop < hops;
  }
  return v;
}
const MEDIA = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../media');

export async function buildApp(opts: {
  db: Db;
  services?: Partial<Services>;
  logger?: FastifyServerOptions['logger'];
}) {
  const app = Fastify({
    logger: opts.logger ?? false,
    bodyLimit: 256 * 1024,
    trustProxy: trustProxy(settings().TRUST_PROXY),
  });
  installErrorHandler(app);
  // Per-IP request limit: stops scripts flooding public endpoints (events, sign-in).
  await app.register(rateLimit, {
    max: settings().RATE_LIMIT_PER_MINUTE,
    timeWindow: '1 minute',
    // Thrown as an error, so the shared handler replies {"detail": ...} like every other error.
    errorResponseBuilder: (_req, ctx) =>
      Object.assign(new Error(`Too many requests. Please try again in ${Math.ceil(ctx.ttl / 1000)} seconds.`), {
        statusCode: 429,
      }),
  });

  // The web app's sign-in cookie (routes/auth.ts).
  await app.register(cookie);
  // Browsers on the allowed web app origins may call the API with that cookie.
  // No origin listed = no cross-origin access (same-origin requests still work).
  const origins = settings().CORS_ORIGINS;
  if (origins.length) {
    await app.register(cors, {
      origin: origins,
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'DELETE'],
      allowedHeaders: ['Authorization', 'Content-Type', 'If-Match', 'X-Lucia-Client'],
      exposedHeaders: ['Retry-After'],
      maxAge: 600,
    });
  }

  const ctx: AppContext = {
    db: opts.db,
    services: { ...defaultServices(app.log), ...opts.services },
    log: app.log,
  };

  app.get('/health', async () => ({ status: 'ok', version: API_VERSION }));

  /** What the app needs to know before sign-in. In test mode this includes the
   * test numbers and code, so testers can sign in without SMS. */
  app.get('/config', async () => {
    const s = settings();
    const web = { webBilling: razorpayEnabled(s) };
    if (!s.TEST_MODE) return { testMode: false, ...web };
    return { ...web, testMode: true, testPhones: s.TEST_PHONE_NUMBERS, testOtpCode: s.TEST_OTP_CODE, mockCoach: useMockLlm() };
  });

  for (const routes of [authRoutes, meRoutes, coachRoutes, callRoutes, billingRoutes, webBillingRoutes, reportRoutes, eventRoutes]) {
    routes(app, ctx);
  }

  // Dev/test only: serve demo videos from server/media/ (e.g. media/exercises/squat.mp4)
  // so the app's MEDIA_BASE_URL can point at this server. Production uses a CDN.
  if (settings().ENV !== 'prod' && fs.existsSync(MEDIA)) {
    await app.register(fastifyStatic, { root: MEDIA, prefix: '/media/', decorateReply: false });
  }
  return app;
}
