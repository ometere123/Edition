# Release verification

## Production Worker

Cloudflare upload `88fdaf7358fb49c084d3cd96ee6c5bd3` served the four Worker modules from [application commit ab62c03](https://github.com/ometere123/Edition/commit/ab62c030e9dc986e85a114ca5269b411e02ca6bb). The deployed source was compared to the committed files.

- [Cloudflare health](https://edition-api.delealufejoel.workers.dev/v1/health) reports a reachable D1 database, mainnet configuration, and disabled trading.
- Jupiter discovery returned 55 live markets in the verification run. The Bitcoin search returned 20 open markets after event hydration. Spot checks verified matching market IDs, micro-dollar prices, and resolution rules.
- Two newly generated, unfunded wallet identities authenticated with Ed25519 text signatures against the Worker. Verified replay and anonymous rejection, exact-origin CORS, logout, live Jupiter positions/orders reads for a new wallet, and live market rules. An earlier run returned native SOL; the final release probe did not obtain consistent native balances.
- The wallets verified live-market publication and reload, one forecast per wallet, the timestamped participant record, private thesis saving, cross-wallet refusal, and version-conflict recovery. The labeled QA publication was hidden after verification; the editorial edition remains public.
- Both thesis and resolution migrations were applied to the existing D1 database. Worker secrets and the original database binding were retained. Cloudflare's free account has no spare cron slot, so the app runs bounded cleanup during write traffic.

## Automated and browser checks

- `npm ci` and the production Next.js build completed.
- Ten passing checks from `npm run check` exercise the Worker, financial math, portfolio reconciliation, real Ed25519 verification, forecast scoring, wallet isolation and offline/failure behavior. Provider order fixtures cover expiry, quote limits, concurrent submission and uncertain acknowledgement.
- Six passing Chromium tests cover the public routes, mobile layout, signed-in publication, rejected signature recovery, forecast lock, saved thesis, account switch and disconnect, data-service errors, keyboard navigation, and the 1200 × 630 PNG from the publication’s Open Graph URL. The homepage and wallet dialog pass the tested axe WCAG A/AA rules.
- The browser captures use the production-backed editorial edition in a Cloud build. [Desktop](screenshots/desktop.jpg) · [Mobile](screenshots/mobile.jpg) · [Thesis Lab](screenshots/mobile-thesis.jpg) · [Rendered share card](screenshots/share-card.png)

## Outstanding verification

- Vercel production frontend deployment requires access to the owner's existing team/project. The Cloud build verifies the application and the production API together.
- The deployed Worker credential passed the authenticated Jupiter trading-status request. The separate Cloud runtime test key returned HTTP 401. Provider authorization for order construction, funded buy and sale, claims and payout destination, refunds, and actual keeper fills remain pending. The financial gate stays disabled.
- The configured RPC rejected the observed token-account request with JSON-RPC `-32602`. The public RPC returned HTTP 403 from Cloudflare for that request. A direct public RPC probe verified the mainnet genesis and both methods outside the Worker. Install a suitable existing mainnet RPC binding and run the Worker smoke with `--require-balances` before release of real-money execution.
