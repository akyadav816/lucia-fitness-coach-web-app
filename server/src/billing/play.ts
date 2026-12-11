/**
 * Google Play Developer API client for subscriptions.
 *
 * Only three calls are needed:
 * - get(token): purchases.subscriptionsv2.get, the full current state of a
 *   purchase (state, expiry, offer, account tag, acknowledgement).
 * - acknowledge(token): Play refunds purchases that are not acknowledged
 *   within 3 days, so the server does it right after verifying instead of
 *   trusting the app to.
 * - cancel(token): stops auto-renewal; access continues until the end of the
 *   paid (or trial) period. This is what makes "cancel in one tap" possible.
 *
 * Authentication uses a Play Console service account (JSON key file).
 * Tests pass a fake client through the app's services.
 */
import { GoogleAuth, OAuth2Client } from 'google-auth-library';

import { settings } from '../config';

const API = 'https://androidpublisher.googleapis.com/androidpublisher/v3/applications';
const SCOPE = 'https://www.googleapis.com/auth/androidpublisher';

export class PlayNotConfigured extends Error {}

/** Play API call failed. `status` is the HTTP status (0 = network). */
export class PlayError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(`${status}: ${message}`);
  }
}

/* eslint-disable @typescript-eslint/no-explicit-any */
export type PlayPurchase = Record<string, any>;

export interface PlayClient {
  get(token: string): Promise<PlayPurchase>;
  acknowledge(subscriptionId: string, token: string): Promise<void>;
  cancel(subscriptionId: string, token: string): Promise<void>;
}

export class GooglePlayClient implements PlayClient {
  private readonly auth: GoogleAuth;
  private readonly base: string;

  constructor() {
    const s = settings();
    if (!s.PLAY_SERVICE_ACCOUNT_FILE) throw new PlayNotConfigured('PLAY_SERVICE_ACCOUNT_FILE is not set');
    this.auth = new GoogleAuth({ keyFile: s.PLAY_SERVICE_ACCOUNT_FILE, scopes: [SCOPE] });
    this.base = `${API}/${encodeURIComponent(s.PLAY_PACKAGE_NAME)}/purchases`;
  }

  private async call(method: 'GET' | 'POST', url: string): Promise<PlayPurchase> {
    try {
      const client = await this.auth.getClient();
      const r = await client.request<PlayPurchase>({ url, method, data: method === 'POST' ? {} : undefined, timeout: 20_000 });
      return r.data ?? {};
    } catch (e: any) {
      const status = Number(e?.response?.status ?? e?.status ?? 0);
      throw new PlayError(status, String(e?.message ?? e).slice(0, 300));
    }
  }

  get(token: string) {
    return this.call('GET', `${this.base}/subscriptionsv2/tokens/${encodeURIComponent(token)}`);
  }

  async acknowledge(subscriptionId: string, token: string) {
    await this.call(
      'POST',
      `${this.base}/subscriptions/${encodeURIComponent(subscriptionId)}/tokens/${encodeURIComponent(token)}:acknowledge`,
    );
  }

  async cancel(subscriptionId: string, token: string) {
    await this.call(
      'POST',
      `${this.base}/subscriptions/${encodeURIComponent(subscriptionId)}/tokens/${encodeURIComponent(token)}:cancel`,
    );
  }
}

let client: PlayClient | undefined;

/** The real client, created on first use. Throws PlayNotConfigured in dev. */
export function googlePlay(): PlayClient {
  client ??= new GooglePlayClient();
  return client;
}

/** Claims of a Google-signed OIDC token (Pub/Sub push). */
export type PushClaims = { email?: string; email_verified?: boolean };

export async function verifyGoogleIdToken(token: string, audience: string): Promise<PushClaims> {
  const ticket = await new OAuth2Client().verifyIdToken({ idToken: token, audience });
  const p = ticket.getPayload();
  return { email: p?.email, email_verified: p?.email_verified };
}

/** Play timestamps are RFC 3339 with up to nanoseconds, e.g. 2026-12-08T10:00:00.123456789Z. */
export function parsePlayTime(v: string | null | undefined): Date | null {
  if (!v) return null;
  const d = new Date(v.replace(/(\.\d{3})\d+/, '$1'));
  return Number.isNaN(d.getTime()) ? null : d;
}
