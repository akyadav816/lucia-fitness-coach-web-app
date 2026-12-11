/**
 * Tokens and OTP hashing.
 *
 * - Access tokens: short-lived (30 min) HS256 JWTs carrying only the user id.
 * - Refresh tokens: random 256-bit strings; only their SHA-256 hash is stored,
 *   so a database leak does not leak usable tokens. Rotated on every use.
 * - OTP codes: 6 digits from a CSPRNG; stored as HMAC-SHA256(pepper, phone:code)
 *   so codes can't be read from the database, and compared in constant time.
 */
import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';

import { eq } from 'drizzle-orm';
import type { FastifyRequest } from 'fastify';
import { SignJWT, jwtVerify, errors as joseErrors } from 'jose';

import { settings } from '../config';
import type { Db } from '../db/client';
import { users, type User } from '../db/schema';
import { HttpError } from '../http/errors';

const ALG = 'HS256';
const secret = () => new TextEncoder().encode(settings().JWT_SECRET);

export function generateOtp(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, '0');
}

export function hashOtp(phone: string, code: string): string {
  return createHmac('sha256', settings().OTP_PEPPER).update(`${phone}:${code}`).digest('hex');
}

export function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export function otpMatches(phone: string, code: string, storedHash: string): boolean {
  return safeEqual(hashOtp(phone, code), storedHash);
}

/** Returns [token, sha256 hash]. Only the hash is stored. */
export function newRefreshToken(): [string, string] {
  const token = randomBytes(32).toString('base64url');
  return [token, hashRefreshToken(token)];
}

export function hashRefreshToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export async function createAccessToken(userId: string): Promise<string> {
  return new SignJWT({ typ: 'access' })
    .setProtectedHeader({ alg: ALG })
    .setSubject(userId)
    .setIssuedAt()
    .setExpirationTime(`${settings().ACCESS_TOKEN_MINUTES}m`)
    .sign(secret());
}

const unauthorized = (detail = 'Not authenticated') =>
  new HttpError(401, detail, { 'WWW-Authenticate': 'Bearer' });

function bearer(req: FastifyRequest): string | null {
  const h = req.headers.authorization;
  return h && h.startsWith('Bearer ') ? h.slice(7).trim() : null;
}

/** The signed-in user, or 401. */
export async function currentUser(db: Db, req: FastifyRequest): Promise<User> {
  const token = bearer(req);
  if (!token) throw unauthorized();
  let sub: string | undefined;
  try {
    const { payload } = await jwtVerify(token, secret(), { algorithms: [ALG], requiredClaims: ['exp', 'sub'] });
    if (payload.typ !== 'access') throw unauthorized('Invalid token');
    sub = payload.sub;
  } catch (e) {
    if (e instanceof HttpError) throw e;
    throw unauthorized(e instanceof joseErrors.JWTExpired ? 'Token expired' : 'Invalid token');
  }
  const [user] = await db.select().from(users).where(eq(users.id, sub!)).limit(1);
  if (!user) throw unauthorized('User not found');
  return user;
}

/** The signed-in user, or null (no token, expired or invalid). For endpoints
 * that also accept anonymous calls, such as usage events before sign-in. */
export async function optionalUser(db: Db, req: FastifyRequest): Promise<User | null> {
  if (!bearer(req)) return null;
  try {
    return await currentUser(db, req);
  } catch {
    return null;
  }
}
