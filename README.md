# Lucia: AI Health And Fitness Coach (web)

Lucia in the browser: onboarding, Today, the plan, chat and voice calls with
Lucia, guided workouts, progress, the weekly report, settings and the
subscription.

Everything is JS/TS and lives in this repo:

```
web app (React 19 + Vite, this folder) ──/api──► server/ (Fastify + Postgres)
                                                    │
                                                    ├─ Claude (chat, plan changes), LiveKit (calls)
                                                    └─ Razorpay (subscriptions)
```

## Run it locally

Needs Node 22+ and Postgres 16+.

```bash
# 1. The API (terminal 1)
cd server
npm install
cp .env.example .env      # then fill in JWT_SECRET and OTP_PEPPER
createdb lucia_web
npm run dev               # http://localhost:8000

# 2. The web app (terminal 2, repo root)
npm install
npm run dev               # http://localhost:5173
```

The web dev server proxies `/api/*` to `LUCIA_API_URL` (default
`http://localhost:8000`), so the browser only ever talks to its own origin and
the API needs no CORS setup in development. Sign in with any Indian mobile
number; in development the server prints the code to its console
(`DEV OTP for ...`). See [server/README.md](server/README.md) for the API, its
settings, test mode and the voice worker.

| Command (repo root) | What it does |
|---|---|
| `npm run dev` | Web dev server with hot reload |
| `npm run build` | Typecheck, then production build into `dist/` |
| `npm run preview` | Serve the production build locally |
| `npm test` | Web tests (Vitest + Testing Library, jsdom) |
| `npm run lint` | ESLint (incl. React hooks rules) |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run server:install` | Install the API's dependencies |
| `npm run server:dev` | Run the API with reload |
| `npm run server:test` | API tests (in-memory Postgres, no keys needed) |
| `npm run test:all` | Web and API tests |

## Code layout

```
src/
  models/ engine/ content/   plan engine, fasting, safety, exercises, meals
  state/                     offline-first app state and sync (CoachState)
  services/                  API client, storage, billing (Razorpay), theme
  components/                UI kit, dialogs, pickers, layout (sidebar / bottom nav)
  pages/                     one file per screen
  __tests__/                 Vitest tests
server/                      the Lucia API and voice worker (own package.json)
```

The plan engine runs in the browser and works offline. Changes are saved at
once and synced to the API in the background. Platform pieces (storage, the API
client, billing) are injected into `CoachState`.

## Security model

- **No secrets in the web app.** Only `VITE_*` variables reach the browser, and
  none of them is secret. `.env*` files are git-ignored (except `.env.example`).
- **Sign-in tokens.** The client sends `X-Lucia-Client: web`. The API then puts
  the refresh token in an `HttpOnly; SameSite=Strict` cookie (`Secure` in prod)
  and never in the response body. The short-lived access token is kept in
  memory only, so script running in the page cannot read a long-lived credential.
  Refreshes are serialised across tabs with the Web Locks API, because refresh
  tokens rotate and reusing one signs every device out.
- **CSRF.** The custom header cannot be sent cross-origin without passing
  CORS. CORS allows exact origins only (`CORS_ORIGINS` on the API), and the
  cookie is SameSite=Strict.
- **Payments.** Razorpay Checkout runs in Razorpay's own frame. The API creates
  the subscription, verifies the checkout signature and trusts webhooks only
  after checking their HMAC. It then re-reads the subscription from Razorpay.
  The browser never decides whether someone has paid.

### Production headers

Serve `dist/` with at least:

```
Content-Security-Policy: default-src 'self'; script-src 'self' https://checkout.razorpay.com;
  frame-src https://api.razorpay.com https://checkout.razorpay.com;
  connect-src 'self' https://api.lucia.in wss://*.livekit.cloud https://*.livekit.cloud https://lumberjack.razorpay.com;
  img-src 'self' data: https:; media-src 'self' https: blob:; style-src 'self' 'unsafe-inline';
  font-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'
Strict-Transport-Security: max-age=31536000; includeSubDomains
X-Content-Type-Options: nosniff
Referrer-Policy: strict-origin-when-cross-origin
Permissions-Policy: camera=(), microphone=(self), geolocation=()
```

Change the API, media CDN and LiveKit hosts to your own. Single-page routing
needs a fallback that serves `index.html` for unknown paths.

## Deploying

1. Deploy `server/` (see its README) with `ENV=prod` and a managed Postgres.
2. Build the web app: `npm ci && npm run build`. Upload `dist/` to any static host or CDN.
3. Pick one way to reach the API:
   - **Same origin (simplest):** route `https://app.example.com/api/*` to the
     API (strip `/api`) with your reverse proxy or CDN. Keep the default
     `VITE_API_BASE_URL=/api`.
   - **Separate origin:** build with `VITE_API_BASE_URL=https://api.example.com`
     and set `CORS_ORIGINS=https://app.example.com` on the API. Both hosts must
     be on the same site (same registrable domain), or browsers won't send the
     SameSite=Strict cookie.
4. Set `VITE_MEDIA_BASE_URL` to the exercise video CDN.

## Subscriptions (Razorpay)

Checkout is turned on by the API's `RAZORPAY_*` settings (see
`server/.env.example`). Without them, the subscription page says checkout opens
soon, and everything free keeps working. In test mode the API fakes the
subscription, so the whole flow can be tried without Razorpay.

1. In the Razorpay Dashboard, create three plans: ₹499/month, ₹1,199/3 months
   and ₹3,999/year. Put their IDs in `RAZORPAY_PLAN_*`.
2. Create API keys and put them in `RAZORPAY_KEY_ID` / `RAZORPAY_KEY_SECRET`.
3. Add a webhook to `https://<api>/billing/razorpay/webhook` for the
   `subscription.*` events. Put its secret in `RAZORPAY_WEBHOOK_SECRET`.
4. Use test-mode keys until the full flow works: trial, first charge,
   cancellation and a failed payment.

Each account gets one free trial. Cancelling during the trial
stops the subscription at once, with no charge, and access lasts until the trial
ends. A cancelled paid period runs until its end.

## Browser support

The current versions of Chrome, Edge, Firefox and Safari. Voice calls need
microphone permission and HTTPS (or `localhost`).
