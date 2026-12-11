import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { events, users, weeklyReports } from '../src/db/schema';
import { cleanProps } from '../src/routes/events';
import { addDays, istStart, mondayOf, todayIst } from '../src/time';
import { onboard, setup, type Harness } from './helpers';

let h: Harness;
beforeEach(async () => {
  h = await setup();
});
afterEach(() => h.close());

const lastMonday = () => addDays(mondayOf(todayIst()), -7);

async function backdateAccount(userId: string) {
  await h.db.update(users).set({ createdAt: new Date(Date.now() - 30 * 86_400_000) }).where(eq(users.id, userId));
}

describe('weekly report', () => {
  it('counts the week and asks Lucia for a note once', async () => {
    const u = await onboard(h);
    await backdateAccount(u.user_id);
    const mon = lastMonday();
    await h.app.inject({ method: 'PUT', url: `/me/days/${mon}`, headers: u.auth, payload: { steps: 7000, mealsDone: [0, 1, 2], waterGlasses: 7 } });
    await h.app.inject({ method: 'PUT', url: `/me/days/${addDays(mon, 2)}`, headers: u.auth, payload: { steps: 5000 } });
    await h.app.inject({
      method: 'POST',
      url: '/me/workouts',
      headers: u.auth,
      payload: { completedAt: new Date(istStart(mon).getTime() + 10 * 3_600_000).toISOString(), title: 'Full body', minutes: 30, setsDone: 9, setsPlanned: 12, rpe: 7 },
    });

    const r = (await h.app.inject({ method: 'GET', url: '/me/reports/weekly', headers: u.auth })).json();
    expect(r).toMatchObject({
      weekStart: mon,
      partial: false,
      workoutsDone: 1,
      workoutsPlanned: 4,
      stepsTotal: 12000,
      stepsAvg: 1714,
      daysStepGoalMet: 1,
      setsCompletionPct: 75,
      mealsTickedPct: 14,
      note: 'Great week!',
      noteSource: 'lucia',
    });
    expect(r.bestDay).toEqual({ day: mon, steps: 7000, workout: true });
    await h.app.inject({ method: 'GET', url: '/me/reports/weekly', headers: u.auth });
    expect(h.writer.calls).toBe(1);
    expect(await h.db.select().from(weeklyReports)).toHaveLength(1);
  });

  it('empty, partial and before-sign-up weeks never call the model', async () => {
    const u = await onboard(h);
    const before = (await h.app.inject({ method: 'GET', url: '/me/reports/weekly', headers: u.auth })).json();
    expect(before).toMatchObject({ beforeSignup: true, noteSource: 'auto' });
    expect(before.note).toContain('You joined after this week');

    await backdateAccount(u.user_id);
    const empty = (await h.app.inject({ method: 'GET', url: '/me/reports/weekly', headers: u.auth })).json();
    expect(empty.note).toContain('Nothing was tracked this week');
    const partial = (await h.app.inject({ method: 'GET', url: `/me/reports/weekly?weekStart=${mondayOf(todayIst())}`, headers: u.auth })).json();
    expect(partial.partial).toBe(true);
    expect(h.writer.calls).toBe(0);
  });

  it('falls back to a plain note when Lucia is unavailable, and validates weekStart', async () => {
    const u = await onboard(h);
    await backdateAccount(u.user_id);
    await h.app.inject({ method: 'PUT', url: `/me/days/${lastMonday()}`, headers: u.auth, payload: { steps: 4000 } });
    h.writer.fail = true;
    const r = (await h.app.inject({ method: 'GET', url: '/me/reports/weekly', headers: u.auth })).json();
    expect(r.noteSource).toBe('auto');
    expect(r.note).toContain('averaged 571 steps');
    const bad = await h.app.inject({ method: 'GET', url: `/me/reports/weekly?weekStart=${addDays(lastMonday(), 1)}`, headers: u.auth });
    expect(bad.statusCode).toBe(422);
  });
});

describe('usage events', () => {
  const installId = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';

  it('keeps only known names and small props, before and after sign-in', async () => {
    const now = new Date().toISOString();
    const r = await h.app.inject({
      method: 'POST',
      url: '/events',
      payload: {
        installId,
        appVersion: '1.0.0',
        events: [
          { name: 'app_open', at: now },
          { name: 'weight_entered', at: now, props: { kg: 80 } },
          { name: 'app_error', at: '2001-01-01T00:00:00Z', props: { message: 'x'.repeat(5000), obj: { a: 1 } } },
        ],
      },
    });
    expect(r.statusCode).toBe(202);
    expect(r.json()).toEqual({ accepted: 2 });
    const rows = await h.db.select().from(events);
    const err = rows.find((e) => e.name === 'app_error')!;
    expect(String(err.props.message)).toHaveLength(1500);
    expect(err.props).not.toHaveProperty('obj');
    expect(Date.now() - err.occurredAt.getTime()).toBeLessThan(60_000); // bad clock -> server time
    expect(rows.every((e) => e.userId === null)).toBe(true);
  });

  it('limits props to 8 short values', () => {
    const p = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`k${i}`, 'v'.repeat(500)]));
    const out = cleanProps('chat_sent', p);
    expect(Object.keys(out)).toHaveLength(8);
    expect(String(out.k0)).toHaveLength(120);
  });

  it('metrics need the admin token', async () => {
    expect((await h.app.inject({ method: 'GET', url: '/admin/metrics' })).statusCode).toBe(404);
    await h.close();
    const token = 'a'.repeat(40);
    h = await setup({ ADMIN_TOKEN: token });
    await onboard(h);
    expect((await h.app.inject({ method: 'GET', url: '/admin/metrics', headers: { 'x-admin-token': 'nope' } })).statusCode).toBe(401);
    const m = (await h.app.inject({ method: 'GET', url: '/admin/metrics', headers: { 'x-admin-token': token } })).json();
    expect(m.funnel).toMatchObject({ signups: 1, consented: 1, onboarded: 1 });
    expect(m.gate.target).toBe(60);
  });
});
