import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { applyFastingChanges, describeFasting } from '../src/coach/fasting';
import { CoachUnavailable } from '../src/coach/llm';
import { buildContext } from '../src/coach/prompt';
import { RED_FLAG_MESSAGE, containsRedFlag } from '../src/coach/safety';
import { PROFILE, onboard, plan, setup, signIn, type Harness } from './helpers';

let h: Harness;
beforeEach(async () => {
  h = await setup();
});
afterEach(() => h.close());

const chat = (auth: Record<string, string>, message: string) =>
  h.app.inject({ method: 'POST', url: '/coach/chat', headers: auth, payload: { message } });

describe('chat', () => {
  it('replies with the coach record as context and stores both messages', async () => {
    const u = await onboard(h);
    const r = await chat(u.auth, 'What should I eat today?');
    expect(r.statusCode).toBe(200);
    expect(r.json()).toMatchObject({ reply: 'Shabash!', redFlag: false, planChanged: false });
    expect(h.llm.calls[0].context).toContain('COACH RECORD');
    expect(h.llm.calls[0].context).toContain('- Name: Asha, 30 years');
    expect(h.llm.calls[0].history.at(-1)).toEqual({ role: 'user', content: 'What should I eat today?' });

    const hist = (await h.app.inject({ method: 'GET', url: '/coach/history', headers: u.auth })).json();
    expect(hist.map((m: { role: string }) => m.role)).toEqual(['user', 'coach']);
  });

  it('red flags never reach the model', async () => {
    const u = await onboard(h);
    const r = await chat(u.auth, 'I have chest pain after running');
    expect(r.json()).toMatchObject({ reply: RED_FLAG_MESSAGE, redFlag: true });
    expect(h.llm.calls).toHaveLength(0);
  });

  it('applies note and fasting changes and bumps the plan version', async () => {
    const u = await onboard(h);
    h.llm.next = {
      add_notes: ['Travelling until Sunday: hotel food'],
      set_fasting: [{ day: 'Tuesday', type: 'untilEvening', break_at: '25:99' }],
    };
    const r = (await chat(u.auth, 'I fast on Tuesdays until evening and travel this week')).json();
    expect(r.planChanged).toBe(true);
    expect(r.plan.version).toBe(2);
    expect(r.plan.notes).toEqual(['Travelling until Sunday: hotel food']);
    // An invalid break time falls back to 18:00.
    expect(r.plan.fasting).toEqual([{ weekday: 1, type: 'untilEvening', breakAt: '18:00' }]);

    // The phone's next write built on version 1 now conflicts.
    const stale = await h.app.inject({ method: 'PUT', url: '/me/plan', headers: { ...u.auth, 'if-match': '1' }, payload: plan() });
    expect(stale.statusCode).toBe(409);
  });

  it('503 when the model is unavailable, 409 before onboarding', async () => {
    const u = await onboard(h);
    h.llm.next = new CoachUnavailable('down');
    const r = await chat(u.auth, 'hi');
    expect(r.statusCode).toBe(503);
    expect(r.headers['retry-after']).toBe('30');

    const fresh = await signIn(h);
    expect((await chat(fresh.auth, 'hi')).statusCode).toBe(409);
  });

  it('402 when the paywall is on and there is no subscription', async () => {
    await h.close();
    h = await setup({ PAYWALL_ENABLED: 'true' });
    const u = await onboard(h);
    expect((await chat(u.auth, 'hi')).statusCode).toBe(402);
  });
});

describe('safety and fasting rules', () => {
  it('catches English and Hinglish red flags', () => {
    expect(containsRedFlag('Mujhe chakkar aa raha hai')).toBe(true);
    expect(containsRedFlag('I can’t breathe properly')).toBe(true);
    expect(containsRedFlag('My legs are sore after squats')).toBe(false);
  });

  it('sets, changes and clears fasting days', () => {
    const p: Record<string, unknown> = { fasting: [] };
    expect(applyFastingChanges(p, [{ day: 'Monday', type: 'vrat', break_at: null }], [])).toBe(true);
    expect(applyFastingChanges(p, [{ day: 'Monday', type: 'vrat', break_at: null }], [])).toBe(false);
    expect(applyFastingChanges(p, [{ day: 'Thursday', type: 'untilEvening', break_at: '17:30' }], ['Monday'])).toBe(true);
    expect(p.fasting).toEqual([{ weekday: 3, type: 'untilEvening', breakAt: '17:30' }]);
    expect(describeFasting({ weekday: 3, type: 'untilEvening', breakAt: '17:30' })).toBe(
      'Thursday: no food until 17:30, then break-fast and dinner',
    );
  });

  it("tells the model when today's meals are a fast", () => {
    const today = '2026-12-08'; // a Tuesday
    const ctx = buildContext({
      today,
      profile: PROFILE,
      plan: plan({ fasting: [{ weekday: 1, type: 'vrat', breakAt: null }] }),
      workouts: [],
      days: [],
    });
    expect(ctx).toContain("Today: Tuesday 2026-12-08");
    expect(ctx).toContain("- Today's meals: FASTING DAY. Tuesday: vrat");
    expect(ctx).not.toContain('Breakfast dish');
  });
});
