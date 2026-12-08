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

The [production Worker](https://edition-api.delealufejoel.workers.dev/v1/health) serves live Jupiter markets and has independently verified native SOL and USDC reads through standard Helius HTTPS. The [authenticated Cloud preview](https://a860743762ac8191ae7cd3aacd2f90d6--3000--preview.chatgpt.site/) uses that API. Public Vercel hosting is pending project access. Trading remains disabled after Jupiter returned `unsupported_region` to the production unsigned order request. The `/preview` route uses a labeled fictional scenario to demonstrate the reader without a wallet.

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
