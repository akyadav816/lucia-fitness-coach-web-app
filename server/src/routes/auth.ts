/**
 * Phone + OTP sign-in with rotating refresh tokens.
 *
 * Flow: POST /auth/otp/request -> SMS with a 6-digit code -> POST /auth/otp/verify
 * -> {access_token (30 min), refresh_token (60 days)}. The app refreshes with
 * POST /auth/refresh; each refresh token works once (rotation). Re-use of an
 * already-rotated token is treated as theft: all of that user's sessions are
 * revoked.
 *
 * Abuse controls: resend cooldown (30 s), max OTP requests per phone per hour
 * (5), max wrong attempts per code (5), codes expire after 5 minutes. The
 * request endpoint answers the same way whether or not the number has an
 * account, so it can't be used to discover users.
 *
 * Test mode: the test numbers get the fixed test code, no SMS and no limits.
 *
 * Web app (requests with header `X-Lucia-Client: web`): the refresh token is
 * never given to page scripts. It travels in an HttpOnly, SameSite=Strict
 * cookie, and the response body carries only the short-lived access token,
 * which the page keeps in memory. The custom header is also the CSRF guard:
 * browsers only send it from origins allowed by CORS_ORIGINS (or the same origin).
 */
import { and, count, desc, eq, gte } from 'drizzle-orm';

import { isTestPhone, settings } from '../config';
import type { AppContext } from '../context';
import type { Db } from '../db/client';
import { otpChallenges, refreshTokens, users, type User } from '../db/schema';
import { HttpError, parse } from '../http/errors';
import { OtpRequest, OtpVerify, RefreshRequest } from '../schemas';
import {
  createAccessToken,
  generateOtp,
  hashOtp,
  hashRefreshToken,
  newRefreshToken,
  otpMatches,
} from '../auth/security';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';

export const WEB_CLIENT_HEADER = 'x-lucia-client';
export const REFRESH_COOKIE = 'lucia_rt';

const isWeb = (req: FastifyRequest) => req.headers[WEB_CLIENT_HEADER] === 'web';

function setRefreshCookie(reply: FastifyReply, token: string) {
  const s = settings();
  reply.setCookie(REFRESH_COOKIE, token, {
    httpOnly: true,
    sameSite: 'strict',
    secure: s.ENV === 'prod',
    path: '/',
    maxAge: s.REFRESH_TOKEN_DAYS * 86_400,
  });
}

const clearRefreshCookie = (reply: FastifyReply) =>
  reply.clearCookie(REFRESH_COOKIE, { httpOnly: true, sameSite: 'strict', secure: settings().ENV === 'prod', path: '/' });

/** Web: move the refresh token from the body into the cookie. */
function respond(req: FastifyRequest, reply: FastifyReply, tokens: Awaited<ReturnType<typeof issueTokens>>) {
  if (!isWeb(req)) return tokens;
  setRefreshCookie(reply, tokens.refresh_token);
  const { refresh_token: _hidden, ...rest } = tokens;
  return rest;
}

/** The refresh token of this request: the web cookie, or the app's JSON body. */
function refreshTokenOf(req: FastifyRequest): string {
  if (!isWeb(req)) return parse(RefreshRequest, req.body).refresh_token;
  const t = req.cookies[REFRESH_COOKIE];
  if (!t || t.length < 20 || t.length > 200) throw new HttpError(401, 'Invalid refresh token');
  return t;
}

async function issueTokens(db: Db, user: User, isNew: boolean) {
  const s = settings();
  const [token, tokenHash] = newRefreshToken();
  await db.insert(refreshTokens).values({
    userId: user.id,
    tokenHash,
    expiresAt: new Date(Date.now() + s.REFRESH_TOKEN_DAYS * 86_400_000),
  });
  return {
    access_token: await createAccessToken(user.id),
    refresh_token: token,
    token_type: 'bearer',
    expires_in: s.ACCESS_TOKEN_MINUTES * 60,
    user_id: user.id,
    is_new_user: isNew,
  };
}

export function authRoutes(app: FastifyInstance, { db, services }: AppContext): void {
  app.post('/auth/otp/request', async (req) => {
    const { phone } = parse(OtpRequest, req.body);
    const s = settings();
    const now = new Date();
    const testPhone = isTestPhone(phone);

    if (!testPhone) {
      const [last] = await db
        .select({ createdAt: otpChallenges.createdAt })
        .from(otpChallenges)
        .where(eq(otpChallenges.phone, phone))
        .orderBy(desc(otpChallenges.createdAt))
        .limit(1);
      if (last) {
        const wait = s.OTP_RESEND_COOLDOWN_SECONDS - (now.getTime() - last.createdAt.getTime()) / 1000;
        if (wait > 0) {
          throw new HttpError(429, 'Please wait before requesting another code', {
            'Retry-After': String(Math.floor(wait) + 1),
          });
        }
      }
      const [{ n }] = await db
        .select({ n: count() })
        .from(otpChallenges)
        .where(and(eq(otpChallenges.phone, phone), gte(otpChallenges.createdAt, new Date(now.getTime() - 3_600_000))));
      if (n >= s.OTP_MAX_REQUESTS_PER_HOUR) {
        throw new HttpError(429, 'Too many codes requested. Try again later.', { 'Retry-After': '3600' });
      }
    }

    // Only the newest code is valid.
    await db
      .update(otpChallenges)
      .set({ consumed: true })
      .where(and(eq(otpChallenges.phone, phone), eq(otpChallenges.consumed, false)));
    const code = testPhone ? s.TEST_OTP_CODE : generateOtp();
    await db.insert(otpChallenges).values({
      phone,
      codeHash: hashOtp(phone, code),
      createdAt: now,
      expiresAt: new Date(now.getTime() + s.OTP_TTL_SECONDS * 1000),
    });
    if (!testPhone) await services.otpSender.sendOtp(phone, code);
    return { sent: true, expires_in: s.OTP_TTL_SECONDS, resend_in: testPhone ? 0 : s.OTP_RESEND_COOLDOWN_SECONDS };
  });

  app.post('/auth/otp/verify', async (req, reply) => {
    const body = parse(OtpVerify, req.body);
    const s = settings();
    const invalid = new HttpError(400, 'Invalid or expired code');

    const [ch] = await db
      .select()
      .from(otpChallenges)
      .where(and(eq(otpChallenges.phone, body.phone), eq(otpChallenges.consumed, false)))
      .orderBy(desc(otpChallenges.createdAt))
      .limit(1);
    if (!ch || ch.expiresAt < new Date()) throw invalid;
    if (ch.attempts >= s.OTP_MAX_ATTEMPTS) {
      await db.update(otpChallenges).set({ consumed: true }).where(eq(otpChallenges.id, ch.id));
      throw invalid;
    }
    if (!otpMatches(body.phone, body.code, ch.codeHash)) {
      const attempts = ch.attempts + 1;
      await db
        .update(otpChallenges)
        .set({ attempts, consumed: attempts >= s.OTP_MAX_ATTEMPTS })
        .where(eq(otpChallenges.id, ch.id));
      throw invalid;
    }

    // Consume the code atomically, so two parallel verifies can't both succeed.
    const used = await db
      .update(otpChallenges)
      .set({ consumed: true })
      .where(and(eq(otpChallenges.id, ch.id), eq(otpChallenges.consumed, false)))
      .returning({ id: otpChallenges.id });
    if (used.length === 0) throw invalid;

    let [user] = await db.select().from(users).where(eq(users.phone, body.phone)).limit(1);
    const isNew = !user;
    if (!user) {
      [user] = await db.insert(users).values({ phone: body.phone }).onConflictDoNothing().returning();
      user ??= (await db.select().from(users).where(eq(users.phone, body.phone)).limit(1))[0];
    }
    return respond(req, reply, await issueTokens(db, user, isNew));
  });

  app.post('/auth/refresh', async (req, reply) => {
    const token = refreshTokenOf(req);
    const invalid = new HttpError(401, 'Invalid refresh token');
    if (isWeb(req)) clearRefreshCookie(reply); // replaced below on success
    const [rt] = await db
      .select()
      .from(refreshTokens)
      .where(eq(refreshTokens.tokenHash, hashRefreshToken(token)))
      .limit(1);
    if (!rt) throw invalid;
    if (rt.revoked) {
      // A rotated token was used again: assume it was stolen, end every session.
      await db.update(refreshTokens).set({ revoked: true }).where(eq(refreshTokens.userId, rt.userId));
      throw invalid;
    }
    if (rt.expiresAt < new Date()) throw invalid;
    // Rotate atomically: only one of two parallel refreshes wins.
    const rotated = await db
      .update(refreshTokens)
      .set({ revoked: true })
      .where(and(eq(refreshTokens.id, rt.id), eq(refreshTokens.revoked, false)))
      .returning({ id: refreshTokens.id });
    if (rotated.length === 0) throw invalid;
    const [user] = await db.select().from(users).where(eq(users.id, rt.userId)).limit(1);
    if (!user) throw invalid;
    return respond(req, reply, await issueTokens(db, user, false));
  });

  app.post('/auth/logout', async (req, reply) => {
    if (isWeb(req)) {
      const t = req.cookies[REFRESH_COOKIE];
      clearRefreshCookie(reply);
      if (t) await db.update(refreshTokens).set({ revoked: true }).where(eq(refreshTokens.tokenHash, hashRefreshToken(t)));
      return reply.status(204).send();
    }
    const body = parse(RefreshRequest, req.body);
    await db
      .update(refreshTokens)
      .set({ revoked: true })
      .where(eq(refreshTokens.tokenHash, hashRefreshToken(body.refresh_token)));
    return reply.status(204).send();
  });
}
