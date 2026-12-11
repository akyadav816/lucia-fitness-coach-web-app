import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { users } from '../src/db/schema';
import { todayIst } from '../src/time';
import { PROFILE, onboard, plan, setup, signIn, type Harness } from './helpers';

let h: Harness;
beforeEach(async () => {
  h = await setup();
});
afterEach(() => h.close());

describe('coach record', () => {
  it('needs consent before health data is stored', async () => {
    const u = await signIn(h);
    const r = await h.app.inject({ method: 'PUT', url: '/me/profile', headers: u.auth, payload: PROFILE });
    expect(r.statusCode).toBe(403);
  });

  it('rejects unknown fields and out-of-range values', async () => {
    const u = await signIn(h);
    await h.app.inject({ method: 'PUT', url: '/me/consent', headers: u.auth, payload: { version: '1.0' } });
    const extra = await h.app.inject({ method: 'PUT', url: '/me/profile', headers: u.auth, payload: { ...PROFILE, hacker: 1 } });
    expect(extra.statusCode).toBe(422);
    const old = await h.app.inject({ method: 'PUT', url: '/me/profile', headers: u.auth, payload: { ...PROFILE, age: 120 } });
    expect(old.statusCode).toBe(422);
  });

  it('round-trips profile, plan and logs', async () => {
    const u = await onboard(h);
    const today = todayIst();
    await h.app.inject({
      method: 'PUT',
      url: `/me/days/${today}`,
      headers: u.auth,
      payload: { steps: 4200, mealsDone: [2, 0, 2], waterGlasses: 5 },
    });
    const w = { completedAt: new Date().toISOString(), title: 'Full body', minutes: 25, setsDone: 10, setsPlanned: 12, rpe: 6 };
    expect((await h.app.inject({ method: 'POST', url: '/me/workouts', headers: u.auth, payload: w })).statusCode).toBe(201);
    // Retrying the same workout is idempotent.
    expect((await h.app.inject({ method: 'POST', url: '/me/workouts', headers: u.auth, payload: w })).statusCode).toBe(200);

    const r = (await h.app.inject({ method: 'GET', url: '/me/record', headers: u.auth })).json();
    expect(r.profile.name).toBe('Asha');
    expect(r.planVersion).toBe(1);
    expect(r.plan.version).toBe(1);
    expect(r.days).toEqual([{ day: today, steps: 4200, mealsDone: [0, 2], waterGlasses: 5 }]);
    expect(r.workouts).toHaveLength(1);
    expect(r.consentAt).not.toBeNull();
  });

  it('rejects days far in the future and invalid dates', async () => {
    const u = await onboard(h);
    for (const day of ['2999-01-01', '2026-02-30', 'yesterday']) {
      const r = await h.app.inject({ method: 'PUT', url: `/me/days/${day}`, headers: u.auth, payload: { steps: 1 } });
      expect(r.statusCode).toBe(422);
    }
  });
});

describe('plan versioning', () => {
  it('a write built on an old version gets 409 with the current plan', async () => {
    const u = await onboard(h);
    const ok = await h.app.inject({
      method: 'PUT',
      url: '/me/plan',
      headers: { ...u.auth, 'if-match': '1' },
      payload: plan({ notes: ['from phone A'] }),
    });
    expect(ok.statusCode).toBe(200);
    expect(ok.json().version).toBe(2);
    expect(ok.headers.etag).toBe('2');

    const stale = await h.app.inject({
      method: 'PUT',
      url: '/me/plan',
      headers: { ...u.auth, 'if-match': '1' },
      payload: plan({ notes: ['from phone B'] }),
    });
    expect(stale.statusCode).toBe(409);
    expect(stale.json().detail.planVersion).toBe(2);
    expect(stale.json().detail.plan.notes).toEqual(['from phone A']);
  });

  it('needs the profile first and an If-Match header', async () => {
    const u = await signIn(h);
    await h.app.inject({ method: 'PUT', url: '/me/consent', headers: u.auth, payload: { version: '1.0' } });
    const noProfile = await h.app.inject({ method: 'PUT', url: '/me/plan', headers: { ...u.auth, 'if-match': '0' }, payload: plan() });
    expect(noProfile.statusCode).toBe(409);
    const noHeader = await h.app.inject({ method: 'PUT', url: '/me/plan', headers: u.auth, payload: plan() });
    expect(noHeader.statusCode).toBe(428);
  });

  it('allows only one fasting rule per weekday', async () => {
    const u = await onboard(h);
    const r = await h.app.inject({
      method: 'PUT',
      url: '/me/plan',
      headers: { ...u.auth, 'if-match': '1' },
      payload: plan({
        fasting: [
          { weekday: 1, type: 'vrat', breakAt: null },
          { weekday: 1, type: 'untilEvening', breakAt: '18:00' },
        ],
      }),
    });
    expect(r.statusCode).toBe(422);
  });
});

describe('export and delete', () => {
  it('exports everything, then deletes the account and its data', async () => {
    const u = await onboard(h);
    await h.app.inject({
      method: 'POST',
      url: '/events',
      headers: u.auth,
      payload: { installId: '11111111-2222-4333-8444-555555555555', events: [{ name: 'app_open', at: new Date().toISOString() }] },
    });
    const ex = (await h.app.inject({ method: 'GET', url: '/me/export', headers: u.auth })).json();
    expect(ex.account.phone).toBe(u.phone);
    expect(ex.profile.name).toBe('Asha');
    expect(ex.usageEvents).toHaveLength(1);

    expect((await h.app.inject({ method: 'DELETE', url: '/me', headers: u.auth })).statusCode).toBe(204);
    expect(await h.db.select().from(users)).toHaveLength(0);
    expect((await h.app.inject({ method: 'GET', url: '/me/record', headers: u.auth })).statusCode).toBe(401);
  });
});
