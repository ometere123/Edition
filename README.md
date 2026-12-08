# Edition

**Trade your worldview.**

Edition is a prediction-market journal on Solana. Creators publish arguments built from real markets. Readers make their own probability calls, then compare their forecasts with the author, participants, and Jupiter prices. The Thesis Lab turns those calls into a saved set of allocations and shows the downside for each combination of outcomes.

[Submission and demo](docs/SUBMISSION.md) · [Architecture](docs/ARCHITECTURE.md) · [Deployment and mainnet acceptance](docs/DEPLOYMENT.md) · [Verification](docs/VERIFICATION.md)

![Edition editorial homepage with a live market edition](docs/screenshots/desktop.jpg)

## What you can try

- Browse live Jupiter markets by topic or search, and read their resolution rules with the indicative YES and NO asks.
- Publish an immutable edition from two to five real questions. A Solana wallet verifies authorship with a signed text challenge.
- Record one forecast per edition and wallet before the earliest close. Compare your probabilities, follow provider-reported outcomes, and track Brier scores.
- Save a private thesis, choose weights and sides, and inspect each conditional payout. Review linked orders and reconciled costs from Portfolio as settlement evidence becomes available.

[Edition is live on Vercel](https://edition-markets.vercel.app). The production Worker serves live Jupiter markets and verifies native SOL and USDC through standard Helius HTTPS. Trading is disabled. Jupiter's regional check passes from a permitted visitor's own connection through the browser-direct quote path (an owner request from Nigeria returned `INSUFFICIENT_FUNDS`, not `unsupported_region`), but executable trading stays off until one funded, separately authorized quote pins the remaining execution-context check. See [Verification](docs/VERIFICATION.md). The `/preview` route offers a labeled fictional walkthrough. [Production API health](https://edition-api.delealufejoel.workers.dev/v1/health)

## Local development

Use Node 22 or newer. Copy `.env.example` to `.env.local` for host settings. The application defaults to the production Worker for public reads.

```sh
npm ci
npm run dev
```

Run the release checks from a clean install.

```sh
npm run check
npm run build
npx playwright install chromium
npm run e2e
node scripts/smoke-production.mjs --probe-rpc --require-balances --probe-provider
```

Playwright starts a local Next.js build and a disposable SQLite Worker fixture for connected-wallet tests. The default production smoke uses real signatures from an ephemeral unfunded wallet and logs out after checking the API. It sends no mainnet transactions.

[GitHub Actions](https://github.com/ometere123/Edition/actions) · [Jupiter Prediction documentation](https://developers.jup.ag/docs/prediction)
