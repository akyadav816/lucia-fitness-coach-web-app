/**
 * Database tables (Drizzle ORM, PostgreSQL).
 *
 * The coach record (profile + current plan) is stored as validated JSON so its
 * shape matches the app's models exactly (app/src/models). Logs get their own
 * tables so they can be queried by date. Every user-owned row cascades on
 * user deletion (DPDP right to erasure); the delete endpoint also removes rows
 * explicitly.
 */
import { randomUUID } from 'node:crypto';
import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  varchar,
} from 'drizzle-orm/pg-core';

const id = () => varchar('id', { length: 36 }).primaryKey().$defaultFn(() => randomUUID());
const ts = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });
const created = () => ts('created_at').notNull().defaultNow();
const updated = () => ts('updated_at').notNull().defaultNow().$onUpdate(() => new Date());
const userRef = () => varchar('user_id', { length: 36 }).notNull().references(() => users.id, { onDelete: 'cascade' });

export const users = pgTable('users', {
  id: id(),
  phone: varchar('phone', { length: 16 }).notNull().unique(),
  createdAt: created(),
  consentAt: ts('consent_at'),
  consentVersion: varchar('consent_version', { length: 16 }),
});

export const otpChallenges = pgTable(
  'otp_challenges',
  {
    id: id(),
    phone: varchar('phone', { length: 16 }).notNull(),
    codeHash: varchar('code_hash', { length: 64 }).notNull(),
    createdAt: created(),
    expiresAt: ts('expires_at').notNull(),
    attempts: integer('attempts').notNull().default(0),
    consumed: boolean('consumed').notNull().default(false),
  },
  (t) => [index('otp_phone_created_idx').on(t.phone, t.createdAt)],
);

export const refreshTokens = pgTable(
  'refresh_tokens',
  {
    id: id(),
    userId: userRef(),
    tokenHash: varchar('token_hash', { length: 64 }).notNull().unique(),
    createdAt: created(),
    expiresAt: ts('expires_at').notNull(),
    revoked: boolean('revoked').notNull().default(false),
  },
  (t) => [index('refresh_user_idx').on(t.userId)],
);

/** The single source of truth the coach reads before every reply or call. */
export const coachRecords = pgTable('coach_records', {
  userId: varchar('user_id', { length: 36 })
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  profile: jsonb('profile').$type<Record<string, unknown>>(),
  plan: jsonb('plan').$type<Record<string, unknown>>(),
  planVersion: integer('plan_version').notNull().default(0),
  updatedAt: updated(),
});

export const workoutLogs = pgTable(
  'workout_logs',
  {
    id: id(),
    userId: userRef(),
    completedAt: ts('completed_at').notNull(),
    title: varchar('title', { length: 80 }).notNull(),
    minutes: integer('minutes').notNull(),
    setsDone: integer('sets_done').notNull(),
    setsPlanned: integer('sets_planned').notNull(),
    rpe: integer('rpe').notNull(),
  },
  (t) => [unique('workout_user_time_uq').on(t.userId, t.completedAt), index('workout_user_idx').on(t.userId, t.completedAt)],
);

export const dayLogs = pgTable(
  'day_logs',
  {
    userId: userRef(),
    day: varchar('day', { length: 10 }).notNull(), // yyyy-mm-dd, the user's local date
    steps: integer('steps').notNull().default(0),
    mealsDone: jsonb('meals_done').$type<number[]>().notNull().default([]),
    waterGlasses: integer('water_glasses').notNull().default(0),
    updatedAt: updated(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.day] })],
);

export const chatMessages = pgTable(
  'chat_messages',
  {
    id: id(),
    userId: userRef(),
    role: varchar('role', { length: 10 }).notNull().$type<'user' | 'coach'>(),
    content: text('content').notNull(),
    redFlag: boolean('red_flag').notNull().default(false),
    createdAt: created(),
  },
  (t) => [index('chat_user_created_idx').on(t.userId, t.createdAt)],
);

/** When Lucia calls, and whether call transcripts may be kept. */
export const callSettings = pgTable('call_settings', {
  userId: varchar('user_id', { length: 36 })
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  enabled: boolean('enabled').notNull().default(true),
  dailyTime: varchar('daily_time', { length: 5 }).notNull().default('19:00'), // HH:MM, user's local time
  recordConsent: boolean('record_consent').notNull().default(false),
  updatedAt: updated(),
});

export type CallKind = 'onboarding' | 'daily';
export type CallStatus = 'created' | 'active' | 'ended' | 'failed';
export type TranscriptLine = { role: 'user' | 'assistant'; text: string };

/** One voice call with Lucia (a LiveKit room). */
export const callSessions = pgTable(
  'call_sessions',
  {
    id: id(),
    userId: userRef(),
    kind: varchar('kind', { length: 12 }).notNull().$type<CallKind>(),
    room: varchar('room', { length: 64 }).notNull().unique(),
    status: varchar('status', { length: 10 }).notNull().default('created').$type<CallStatus>(),
    createdAt: created(),
    startedAt: ts('started_at'),
    endedAt: ts('ended_at'),
    durationSeconds: integer('duration_seconds'),
    summary: text('summary'),
    // Kept ONLY when the user consented to recording (call_settings.record_consent).
    transcript: jsonb('transcript').$type<TranscriptLine[]>(),
    planChanged: boolean('plan_changed').notNull().default(false),
    // Onboarding calls: profile fields Lucia heard, for the user to review in the app.
    profileDraft: jsonb('profile_draft').$type<Record<string, unknown>>(),
  },
  (t) => [index('call_user_created_idx').on(t.userId, t.createdAt)],
);

/**
 * A Google Play subscription purchase ("Lucia Coach"), mirrored from Play.
 * Play is the source of truth: rows are refreshed from the Play Developer API on
 * purchase, on every real-time developer notification and on cancel. The
 * purchase token is unique, so one Play purchase can only unlock one account.
 */
export const subscriptions = pgTable(
  'subscriptions',
  {
    id: id(),
    userId: userRef(),
    purchaseToken: varchar('purchase_token', { length: 1024 }).notNull().unique(),
    productId: varchar('product_id', { length: 100 }).notNull(),
    basePlanId: varchar('base_plan_id', { length: 100 }),
    offerId: varchar('offer_id', { length: 100 }),
    // Play's SubscriptionState without the prefix: ACTIVE, CANCELED, IN_GRACE_PERIOD,
    // ON_HOLD, PAUSED, EXPIRED, PENDING, PENDING_PURCHASE_CANCELED.
    state: varchar('state', { length: 40 }).notNull(),
    inTrial: boolean('in_trial').notNull().default(false),
    autoRenewing: boolean('auto_renewing').notNull().default(false),
    startedAt: ts('started_at'),
    expiresAt: ts('expires_at'),
    acknowledged: boolean('acknowledged').notNull().default(false),
    testPurchase: boolean('test_purchase').notNull().default(false),
    // Replaced by a newer purchase (plan change or resubscribe: Play's linkedPurchaseToken).
    superseded: boolean('superseded').notNull().default(false),
    createdAt: created(),
    updatedAt: updated(),
  },
  (t) => [index('subscription_user_idx').on(t.userId)],
);

/** Lucia's note for one user's week. The numbers are recomputed from the logs on
 * every request; only the generated note is stored. */
export const weeklyReports = pgTable(
  'weekly_reports',
  {
    userId: userRef(),
    weekStart: varchar('week_start', { length: 10 }).notNull(), // Monday, yyyy-mm-dd (IST)
    note: text('note').notNull(),
    createdAt: created(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.weekStart] })],
);

/**
 * A product-usage event from the app (screen funnel, feature use, crashes).
 * No health data: names come from a fixed list and properties are small,
 * whitelisted values (routes/events.ts). `installId` is a random ID the app
 * creates on first launch so the funnel before sign-in can be counted; events
 * are linked to the user after sign-in and deleted with the account.
 */
export const events = pgTable(
  'events',
  {
    id: id(),
    installId: varchar('install_id', { length: 36 }).notNull(),
    userId: varchar('user_id', { length: 36 }).references(() => users.id, { onDelete: 'cascade' }),
    name: varchar('name', { length: 48 }).notNull(),
    props: jsonb('props').$type<Record<string, string | number | boolean>>().notNull().default({}),
    appVersion: varchar('app_version', { length: 32 }),
    occurredAt: ts('occurred_at').notNull(),
    receivedAt: ts('received_at').notNull().defaultNow(),
  },
  (t) => [
    index('event_install_idx').on(t.installId),
    index('event_user_idx').on(t.userId),
    index('event_name_time_idx').on(t.name, t.occurredAt),
  ],
);

export type User = typeof users.$inferSelect;
export type CallSession = typeof callSessions.$inferSelect;
export type Subscription = typeof subscriptions.$inferSelect;
