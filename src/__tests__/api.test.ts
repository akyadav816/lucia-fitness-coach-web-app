/**
 * The browser API client: the refresh token stays in the HttpOnly cookie (never
 * in page storage), the access token stays in memory, and sessions survive a
 * page reload through one cookie refresh.
 */
import { ApiClient, ApiError, SESSION_FLAG, browserTokenStore } from '../services/api';

type Call = { url: string; init: RequestInit };

function fakeFetch(routes: Record<string, (init: RequestInit) => [number, unknown]>) {
  const calls: Call[] = [];
  const fn = async (url: string | URL | Request, init: RequestInit = {}) => {
    const u = String(url);
    calls.push({ url: u, init });
    const key = `${init.method ?? 'GET'} ${u.replace('http://api', '')}`;
    const handler = routes[key];
    if (!handler) throw new TypeError('network');
    const [status, body] = handler(init);
    return new Response(body === undefined ? null : JSON.stringify(body), { status });
  };
  return { fn: fn as typeof fetch, calls };
}

const headers = (c: Call) => c.init.headers as Record<string, string>;

describe('web API client', () => {
  it('signs in: keeps the access token in memory, never the refresh token', async () => {
    const f = fakeFetch({ 'POST /auth/otp/verify': () => [200, { access_token: 'acc1', is_new_user: true }] });
    const api = new ApiClient(browserTokenStore(), f.fn, () => 'http://api');
    expect(await api.verifyOtp('+919876543210', '123456')).toBe(true);
    expect(await api.tokens.access()).toBe('acc1');
    expect(localStorage.getItem(SESSION_FLAG)).toBe('1');
    // Nothing token-like is in storage.
    for (const k of Object.keys(localStorage)) expect(localStorage.getItem(k)).not.toContain('acc1');
    expect(headers(f.calls[0])['X-Lucia-Client']).toBe('web');
    expect(f.calls[0].init.credentials).toBe('include');
  });

  it('after a reload, refreshes from the cookie before the first request', async () => {
    localStorage.setItem(SESSION_FLAG, '1');
    const f = fakeFetch({
      'POST /auth/refresh': () => [200, { access_token: 'fresh' }],
      'GET /me/record': () => [200, { userId: 'u1' }],
    });
    const api = new ApiClient(browserTokenStore(), f.fn, () => 'http://api');
    await api.getRecord();
    expect(f.calls.map((c) => `${c.init.method} ${c.url}`)).toEqual(['POST http://api/auth/refresh', 'GET http://api/me/record']);
    expect(f.calls[0].init.body).toBe('{}');
    expect(headers(f.calls[1]).Authorization).toBe('Bearer fresh');
  });

  it('on 401, refreshes once and retries; parallel 401s share one refresh', async () => {
    const store = browserTokenStore();
    await store.save('old');
    let refreshes = 0;
    const f = fakeFetch({
      'POST /auth/refresh': () => {
        refreshes++;
        return [200, { access_token: 'new' }];
      },
      'GET /me/record': (init) =>
        (init.headers as Record<string, string>).Authorization === 'Bearer new' ? [200, { ok: 1 }] : [401, { detail: 'expired' }],
    });
    const api = new ApiClient(store, f.fn, () => 'http://api');
    await Promise.all([api.getRecord(), api.getRecord()]);
    expect(refreshes).toBe(1);
  });

  it('ends the session when the cookie is rejected', async () => {
    const store = browserTokenStore();
    await store.save('old');
    const f = fakeFetch({
      'POST /auth/refresh': () => [401, { detail: 'Invalid refresh token' }],
      'GET /me/record': () => [401, { detail: 'expired' }],
    });
    const api = new ApiClient(store, f.fn, () => 'http://api');
    await expect(api.getRecord()).rejects.toMatchObject({ status: 401 });
    expect(await api.hasSession()).toBe(false);
    expect(localStorage.getItem(SESSION_FLAG)).toBeNull();
  });

  it('turns failures into ApiError with the server detail; network errors are status 0', async () => {
    const f = fakeFetch({ 'POST /auth/otp/request': () => [429, { detail: 'Please wait' }] });
    const api = new ApiClient(browserTokenStore(), f.fn, () => 'http://api');
    const e = await api.requestOtp('+919876543210').catch((x) => x);
    expect(e).toBeInstanceOf(ApiError);
    expect(e.message).toBe('Please wait');
    const off = await api.getConfig().catch((x) => x);
    expect(off.isNetwork).toBe(true);
  });

  it('logout clears the session even when offline', async () => {
    const store = browserTokenStore();
    await store.save('a');
    const api = new ApiClient(store, fakeFetch({}).fn, () => 'http://api');
    await api.logout();
    expect(await api.hasSession()).toBe(false);
    expect(await store.access()).toBeNull();
  });
});
