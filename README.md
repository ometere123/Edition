# Edition

**Trade your worldview.**

Edition is a consumer prediction-market journal on Solana: creators publish a thesis made of existing markets, readers make probability forecasts before revealing the author's views and displayed market prices, and eligible wallet users can review and sign individual mainnet trades. Thesis Lab explores combined outcomes across the questions without pooled custody or a new exchange.

## Start here

- [HANDOVER.md](HANDOVER.md) — exact current state, deployment and acceptance checklist.
- [worker/README.md](worker/README.md) — Worker and D1 API.
- [Live Cloudflare health](https://edition-api.delealufejoel.workers.dev/v1/health).
- [Verification runs](https://github.com/ometere123/Edition/actions).
- [Jupiter Prediction API docs](https://developers.jup.ag/docs/prediction).

## Development

Use Node.js 22 or later. Copy .env.example to .env.local; keep secrets out of the frontend.

```sh
npm install
npm run check
npm run dev
npm run build
npx playwright install chromium
npm run e2e
node scripts/smoke-production.mjs
```

Playwright starts the production build; run npm run build first. The production smoke uses an ephemeral unfunded wallet only for a signed text challenge and session; it never sends transactions. The preview route is explicitly fictional and never trades.

## Status

Implemented: Next.js frontend, live-data adapter, editorial publication and forecast flows, scenario allocation lab, local saved editions, social preview, wallet-authenticated positions/orders and transaction review, Cloudflare Worker/D1. Six domain tests and four browser checks plus the deployed API smoke passed at commit 91dbb04514cc907185b9376fe1dd4313f300649e (CI run 48074685587).

The Worker is deployed. Frontend production hosting is not yet deployed. A Jupiter API key is not configured in the Worker; therefore live market availability, publication using real markets and financial execution are NOT verified. The trading switch is deliberately off. No funds have been spent. Do not describe a submitted transaction as a fill or a simulated scenario as financial performance.

## Architecture

Next.js 16 / React 19 frontend, Vercel intended hosting; Cloudflare Workers API with D1 persistence; Wallet Standard and Ed25519 ownership verification; Jupiter Prediction API for data and mainnet transactions; Solana RPC for balances and confirmation. No private-key custody, AI dependency, custom onchain program, autonomous trades, or pooled funds.

Use an approved provider-supported jurisdiction and respect applicable law, market rules and wallet approval requirements. The user must explicitly authorize any real transaction.
