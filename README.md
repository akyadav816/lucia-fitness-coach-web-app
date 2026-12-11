# Lucia: AI Health And Fitness Coach (web)

The browser version of Lucia. It covers everything the Android app does
except Health Connect: onboarding, Today, the plan, chat and voice calls with
Lucia, guided workouts, progress, the weekly report, settings and the
subscription.

React 19 + TypeScript + Vite. No backend lives in this repo: the web app talks
to the **same Lucia API** as the Android app
([lucia-fitness-coach](https://github.com/akyadav816/lucia-fitness-coach), `server/`),
so one account, plan and subscription work on both.

```
Browser ──/api──► Lucia API (Fastify + Postgres) ◄── Android app
                     │
                     ├─ OpenAI (chat, plan changes), LiveKit (calls)
                     └─ Google Play + Razorpay (subscriptions)
```

## Run it locally

Needs Node 22+ and the Lucia API running locally (see the server README; it
listens on `http://localhost:8001`).

```bash
npm install
cp .env.example .env      # optional, the defaults work for local development
npm run dev               # http://localhost:5173
```

The dev server proxies `/api/*` to `LUCIA_API_URL`, so the browser only ever
talks to its own origin and the API needs no CORS setup in development.
Sign in with any Indian number; in dev the server logs the OTP to its console.

| Command | What it does |
|---|---|
| `npm run dev` | Dev server with hot reload |
| `npm run build` | Typecheck, then production build into `dist/` |
| `npm run preview` | Serve the production build locally |
| `npm test` | Unit and page tests (Vitest + Testing Library, jsdom) |
| `npm run lint` | ESLint (incl. React hooks rules) |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run sync-core` | Copy the shared core from the Android app |
| `npm run check-core` | Fail if the shared core has drifted from the Android app |

## Code layout

```
src/
  models/ engine/ content/   shared core: plan engine, fasting, safety, exercises, meals
  state/coach.ts             shared core: offline-first app state and sync
  services/                  web: API client, storage, billing (Razorpay), theme
  components/                UI kit, dialogs, pickers, layout (sidebar / bottom nav)
  pages/                     one file per screen
  __tests__/                 Vitest tests
scripts/sync-core.mjs        keeps the shared core identical to the Android app
```

### Shared core

The plan engine, models, content and `CoachState` are the Android app's files,
copied verbatim by `npm run sync-core` (from `LUCIA_APP_SRC`, default
`../Fitness-Health-App-React-Native/app/src`). Never edit them here: change them in
the Android app, then sync. `npm run check-core` (run it in CI) fails when the
copies differ. Platform pieces (storage, API client, billing, health data) are
written separately for each platform and injected into `CoachState`.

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

1. Build: `npm ci && npm run build`. Upload `dist/` to any static host or CDN.
2. Pick one way to reach the API:
   - **Same origin (simplest):** route `https://app.example.com/api/*` to the
     API (strip `/api`) with your reverse proxy or CDN. Keep the default
     `VITE_API_BASE_URL=/api`.
   - **Separate origin:** build with `VITE_API_BASE_URL=https://api.example.com`
     and set `CORS_ORIGINS=https://app.example.com` on the API. Both hosts must
     be on the same site (same registrable domain), or browsers won't send the
     SameSite=Strict cookie.
3. Set `VITE_MEDIA_BASE_URL` to the exercise video CDN.

## Web subscriptions (Razorpay)

Web checkout is turned on by the API's `RAZORPAY_*` settings (see
`server/.env.example`). Without them, the subscription page asks people to
subscribe in the Android app, and a Play subscription still unlocks Lucia Coach
on the web.

1. In the Razorpay Dashboard, create three plans: ₹499/month, ₹1,199/3 months
   and ₹3,999/year. Put their IDs in `RAZORPAY_PLAN_*`.
2. Create API keys and put them in `RAZORPAY_KEY_ID` / `RAZORPAY_KEY_SECRET`.
3. Add a webhook to `https://<api>/billing/razorpay/webhook` for the
   `subscription.*` events. Put its secret in `RAZORPAY_WEBHOOK_SECRET`.
4. Use test-mode keys until the full flow works: trial, first charge,
   cancellation and a failed payment.

Each account gets one free trial across Play and Razorpay. Cancelling during the trial
stops the subscription at once, with no charge, and access lasts until the trial
ends. A cancelled paid period runs until its end.

## Browser support

The current versions of Chrome, Edge, Firefox and Safari. Voice calls need
microphone permission and HTTPS (or `localhost`).
