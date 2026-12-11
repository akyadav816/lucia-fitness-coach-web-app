# Lucia API and voice worker

Node.js + TypeScript. Fastify for HTTP, Drizzle ORM on PostgreSQL, zod for
validation, the Anthropic SDK for Lucia, LiveKit for calls and Razorpay Subscriptions
for payments. Serves the web app in the parent folder.

## Run it

```bash
cd server
npm install
cp .env.example .env            # then fill in JWT_SECRET and OTP_PEPPER
createdb lucia_web              # Postgres 16+
npm run dev                     # applies migrations, then serves on :8000
```

- `npm test`: the full test suite on an in-memory Postgres (PGlite). No database
  server or API keys needed; `.env` is never read by tests.
- `npm run typecheck`: TypeScript, no emit.
- `npm run db:generate`: write a new migration after editing `src/db/schema.ts`.
- `npm run metrics [-- --days 7]`: closed-test metrics in the terminal.
- `npm run voice:dev`: the LiveKit voice worker (needs LiveKit, Claude and Sarvam keys).

## Layout

| Path | What it does |
| --- | --- |
| `src/main.ts`, `src/app.ts` | Entry point; builds the Fastify app with its routes |
| `src/config.ts` | Settings from the environment, prod safety checks, test mode |
| `src/db/` | Schema (tables) and connection; migrations in `drizzle/` |
| `src/auth/` | JWTs, OTP hashing, refresh tokens, OTP delivery |
| `src/routes/` | HTTP endpoints: auth, me, coach, calls, billing, reports, events |
| `src/coach/` | Lucia's chat: safety check, persona and context, Claude call, plan changes |
| `src/voice/` | Call tokens, call prompts, post-call analysis |
| `src/voice-agent/worker.ts` | The real-time voice agent (speech to text, Claude, text to speech) |
| `src/billing/` | Razorpay client and subscription rules (plus an unused Google Play client) |
| `src/reports/weekly.ts` | Weekly report numbers and Lucia's weekly note |
| `src/metrics.ts` | Funnel, retention, gate and conversion metrics |
| `src/testmode.ts` | Mock Lucia, simulated calls and fake billing |

## Endpoints

| Method and path | Purpose |
| --- | --- |
| `POST /auth/otp/request`, `/auth/otp/verify`, `/auth/refresh`, `/auth/logout` | Phone sign-in |
| `GET /me/record` | Profile, plan, plan version and the last 90 days of logs |
| `PUT /me/consent`, `/me/profile`, `/me/plan` (If-Match), `/me/days/:day` | Save the coach record |
| `POST /me/workouts` | Log a workout (idempotent) |
| `GET /me/export`, `DELETE /me` | Data export and account deletion |
| `POST /coach/chat`, `GET /coach/history` | Chat with Lucia |
| `GET/PUT /me/call-settings`, `POST /calls`, `GET /calls`, `GET /calls/:id` | Voice calls |
| `GET /billing/plans`, `GET /me/subscription`, `POST /me/subscription/play`, `/cancel`, `/test` | Subscription |
| `POST /me/subscription/razorpay`, `/razorpay/verify` | Start a Razorpay checkout, then verify it |
| `POST /billing/razorpay/webhook` | Razorpay subscription events (HMAC-checked) |
| `POST /billing/play/rtdn` | Google Play notifications (unused by the web app) |
| `GET /me/reports/weekly?weekStart=` | Weekly report |
| `POST /events`, `GET /admin/metrics` | Usage events and metrics |
| `GET /health`, `GET /config` | Health check; test-mode details for the sign-in screen |

Errors are always `{"detail": ...}` with the right status code (401, 402
paywall, 409 conflict, 422 validation, 429 limits with `Retry-After`, 503).
