# Edition Worker

Dependency-free ES module Worker; D1 stores immutable editions, forecast entries, wallet challenges, sessions, one-time trade tickets and receipt metadata. No user signing keys are stored. Requests from browsers must arrive at the Worker directly (not through a Vercel proxy) so the Worker can enforce the original request country via request.cf.country.

Production trade enablement is deliberately fail closed. Required: JUPITER_API_KEY secret, SOLANA_RPC_URL secret (optional for read-only/public fallback), ALLOWED_ORIGINS exact frontend URL(s), TRADING_ENABLED=true only after acceptance, ALLOWED_TRADE_COUNTRIES explicitly reviewed with provider terms and local laws. US/KR/AU are denied in code; other locations require the configured allowlist. Unknown location is denied. This list is not a legal determination. Never bypass provider restrictions, including with proxies.

Worker deployment uses Cloudflare REST multipart module upload or current cf CLI (see https://developers.cloudflare.com/cf/). Apply schema.sql to a dedicated D1 database, bind DB, upload index.mjs and domain.mjs as ES modules. Use a free-tier account and set a cron for expired session/challenge/rate-window cleanup (hourly). Configure exact CORS origin and an additional edge rate limit for public discovery endpoints. Trading is off by default. Verify provider schemas and current market eligibility before enabling. No secrets belong in git.

## Routes
GET /v1/health, /v1/status, /v1/markets?q=&category=, /v1/market/:id, /v1/editions, /v1/editions/:id, /v1/editions/:id/leaderboard.
POST /v1/auth/challenge, /v1/auth/verify, /v1/auth/logout, /v1/editions, /v1/editions/:id/forecasts.
GET authenticated /v1/portfolio, /v1/order/:orderPubkey, /v1/receipts.
POST authenticated /v1/trade/prepare and /v1/trade/execute: unsigned build, explicit wallet signing, exact-message and Ed25519 check, atomic one-time ticket consumption, Jupiter execute or claim RPC. An uncertain submission is never auto-retried. Refresh wallet and orders.
