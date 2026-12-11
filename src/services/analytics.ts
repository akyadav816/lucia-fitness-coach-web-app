/**
 * Product-usage events and crash reports, sent to our own API (POST /events),
 * never to a third party.
 *
 * - Only event names and tiny properties (e.g. {kind: "daily"}); never health
 *   details, chat text, names or phone numbers.
 * - A random install ID (created on first launch) lets the server count the
 *   funnel before sign-in; after sign-in events are linked to the account and
 *   deleted with it.
 * - Events are queued on the phone (kept across restarts) and sent in batches
 *   every 30 seconds or when 20 are waiting; crashes are sent at once. When
 *   offline they wait for the next attempt.
 */
import type { ApiClient } from './api';
import { APP_VERSION } from './env';
import { loadJson, saveJson, type KeyValue } from './storage';

type Props = Record<string, string | number | boolean>;
type QueuedEvent = { name: string; at: string; props: Props };

const INSTALL_KEY = 'install_id';
const QUEUE_KEY = 'event_queue';
const MAX_QUEUE = 500; // oldest are dropped beyond this (e.g. weeks offline)

function uuid4(): string {
  const b = new Uint8Array(16);
  // Hermes provides crypto.getRandomValues; fall back to Math.random in tests.
  const c = (globalThis as { crypto?: { getRandomValues?: (a: Uint8Array) => void } }).crypto;
  if (c?.getRandomValues) c.getRandomValues(b);
  else for (let i = 0; i < 16; i++) b[i] = Math.floor(Math.random() * 256);
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

export class Analytics {
  installId: string | null = null;
  private api: ApiClient | null = null;
  private kv: KeyValue | null = null;
  private queue: QueuedEvent[] = [];
  private timer: ReturnType<typeof setTimeout> | null = null;
  private sending = false;

  async init(api: ApiClient, kv: KeyValue): Promise<void> {
    this.api = api;
    this.kv = kv;
    this.installId = await kv.get(INSTALL_KEY);
    if (!this.installId) {
      this.installId = uuid4();
      await kv.set(INSTALL_KEY, this.installId);
    }
    const saved = await loadJson<QueuedEvent[]>(kv, QUEUE_KEY);
    if (saved) this.queue = [...saved, ...this.queue];
  }

  /** Record an event. props: a few short strings, numbers or booleans. */
  track(name: string, props: Props = {}): void {
    this.queue.push({ name, at: new Date().toISOString(), props });
    if (this.queue.length > MAX_QUEUE) this.queue.splice(0, this.queue.length - MAX_QUEUE);
    void this.persist();
    if (this.queue.length >= 20) void this.flush();
    else this.timer ??= setTimeout(() => void this.flush(), 30_000);
  }

  /** Report an uncaught error (sent at once). */
  trackError(error: unknown, where = 'js'): void {
    const e = error instanceof Error ? error : new Error(String(error));
    this.track('app_error', {
      where,
      type: e.name,
      message: e.message,
      stack: (e.stack ?? '').split('\n').slice(0, 15).join('\n'),
    });
    void this.flush();
  }

  async flush(): Promise<void> {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if (!this.api || !this.installId || this.sending || this.queue.length === 0) return;
    this.sending = true;
    const batch = this.queue.slice(0, 50);
    try {
      await this.api.postEvents(this.installId, APP_VERSION, batch);
      this.queue.splice(0, batch.length);
      await this.persist();
    } catch {
      // Kept for the next attempt.
    } finally {
      this.sending = false;
    }
    if (this.queue.length) this.timer ??= setTimeout(() => void this.flush(), 30_000);
  }

  get queued(): readonly QueuedEvent[] {
    return this.queue;
  }

  /** Sign-out and account deletion: forget events not sent yet. */
  async dropQueue(): Promise<void> {
    this.queue = [];
    await this.persist();
  }

  reset(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.queue = [];
    this.api = null;
    this.installId = null;
  }

  private async persist(): Promise<void> {
    if (this.kv) await saveJson(this.kv, QUEUE_KEY, this.queue);
  }
}

export const analytics = new Analytics();
