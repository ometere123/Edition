# Release verification

## Public Vercel release — December 8, 2026

- The verified Vercel alias is [edition-markets.vercel.app](https://edition-markets.vercel.app). Vercel reported READY for the application release at commit `028cdf1` and subsequently rebuilt unchanged application code from `main` with the explicit production variables.
- The canonical hostname and 1200 × 630 Open Graph image URLs were checked on the production homepage and a published edition. The exact Vercel origin passed Cloudflare preflight and the production smoke, including authentication with two unfunded wallets and real publication, forecast and thesis persistence.

## Production Worker — December 8, 2026

The five ES modules from [application commit 10baeab](https://github.com/ometere123/Edition/commit/10baeabead10bba64ff36229a4eef4817938e0b3) match the downloaded Cloudflare source. The Worker code upload returned `e0e840aaf2c54f3f85741df158bc917d`.

- The production API returned 50 live Jupiter markets in the release smoke. It verified matching market IDs, resolution rules, price units, exact-origin CORS, anonymous rejection, and genuine Ed25519 wallet sign-in with replay rejection and logout. [Production API health](https://edition-api.delealufejoel.workers.dev/v1/health)
- The configured standard Helius HTTPS binding returned the Solana mainnet genesis. A signed-in, unfunded wallet returned `0` lamports and `"0"` native USDC micro-units through both `/v1/portfolio` and the Worker’s Helius-only probe. The fix restored missing RPC constants and corrected the native USDC mint address. Separate fixtures covered exact summation of nonzero balances.
- Two newly generated unfunded wallets verified publication from live markets, immutable author snapshots, forecast locking and retrieval, leaderboard participation, private thesis persistence, wallet isolation, and version-conflict recovery in the existing D1. The temporary QA edition was hidden after verification. [Public editorial edition](https://edition-api.delealufejoel.workers.dev/v1/editions/a915a43761c14f14ac545bc40c2878e6?snapshot=1)
- The deployed Jupiter credential passed the authenticated trading-status request. A scoped, unsigned $5 USDC buy request from an authenticated empty QA wallet reached the real order endpoint and returned HTTP 400 with `unsupported_region`. Edition observed request country `NG`. Jupiter issued no executable quote or transaction. Quote-only access was removed afterward, and production execution stayed disabled throughout.
- A public chain sample independently established the observed Jupiter Prediction instruction program and keeper-order, payout and collateral account layouts. The unsigned inspection flow verifies the message, signer, fee payer, program, destination, collateral and simulated wallet deltas through Helius. These checks passed with fixtures. The public sample came from unrelated market activity and supplies no Edition transaction or fill evidence. [Public market-result transaction](https://solscan.io/tx/26KEemGh5tGUgHvVqwP6cAnRHZsvdonnpeWEGYRxAQCkCF7aA8WhxcqYYSYpM4uG8yMdecLBrAN7iAJGqvvfgFQ8)

## Automated and browser checks

The release workflow includes an unauthenticated Chromium walkthrough against the production Vercel origin. It uses a fresh Wallet Standard test adapter with an unfunded Ed25519 wallet and the real Worker, and records desktop and mobile screenshots. [Production browser evidence and CI results](https://github.com/ometere123/Edition/actions/runs/48129046867)

- Clean install, 11 automated checks, production Next.js build, and seven Chromium checks passed. Coverage includes configured Helius reads, versioned transaction address lookups, bad escrow rejection, unsigned quote-only isolation, expiry, duplicate-submit protection, and uncertain-acknowledgement recovery using explicitly labeled fixtures.
- The Cloud build was exercised against the production Worker at desktop and phone widths. The home page and wallet picker passed the checked axe WCAG A/AA rules. The homepage and the live edition served canonical metadata and 1200 × 630 Open Graph images. The browser also verified the four-scenario thesis matrix.
- [Desktop](screenshots/desktop.jpg) · [Mobile](screenshots/mobile.jpg) · [Thesis Lab](screenshots/mobile-thesis.jpg) · [Rendered edition share card](screenshots/share-card.png)

## Jupiter order eligibility

**Root cause (established).** Jupiter's request log for Edition's rejected `POST /prediction/v1/orders` recorded client IP `104.22.62.48`, ASN 13335 (Cloudflare), country `US`, with no firewall action and 3 ms latency. A Worker's outbound fetch leaves from a Cloudflare address, so Jupiter evaluated the Worker's datacenter, not the visitor. The `NG` value describes only the inbound visitor connection. The rejection is Jupiter's documented IP check for buy orders (United States, South Korea, Australia) and not an API key, permission or firewall rule. [Jupiter geographic restrictions](https://developers.jup.ag/docs/prediction/index.md#geographical-restrictions)

**Independent evidence.** A keyless `POST /orders` for a throwaway public key returned the same `unsupported_region` body (`type: invalid_request_error`, with a service `request-id`), so the key and its permissions are not involved. A firewall denial would be `{"code":403,"message":"Request blocked by firewall"}`. `POST /execute` is not region-gated: it returned schema validation, not `unsupported_region`, from the same network. Jupiter's full documentation (1.18 MB `llms-full.txt`) contains no "publishable key" product and no header for forwarding end-user geography. Its documented client-side model is an ordinary key limited by Prediction permission and gateway firewall rules. Its gateway answers browser preflight for `POST /orders` with the caller's origin, `x-api-key`, and an exposed `x-api-gateway-request-id`. [API keys](https://developers.jup.ag/docs/portal/api-keys.md) · [Firewall](https://developers.jup.ag/docs/portal/firewall.md) · [Request logs](https://developers.jup.ag/docs/portal/logs.md)

**Supported architecture (implemented, off by default).** With `CLIENT_ORDER_QUOTES=true` the visitor's browser requests the unsigned order from Jupiter directly, so Jupiter evaluates the visitor's own network. No location is forwarded, altered or asserted. The browser uses Jupiter's Publishable key (introduced in Jupiter's Developer Platform changelog), which behaves like keyless access and is safe in public clients. It sends the response to `/v1/trade/prepare` as untrusted input. Browser JSON is never trusted because a simulation succeeds. The Worker binds it to evidence it gathered itself:

- **Market and side** to its own provider market fetch and the quoted order identity.
- **Prices and amounts:** contracts equal payout. Cost does not exceed contracts at the protected price plus fee. The protected and average prices lie within a band of the provider's current price.
- **Settlement:** Helius simulation spend, escrow credit and escrow owner reconcile with the quoted cost, fee and budget.
- **Expiry:** the chain confirms the blockhash is valid and `lastValidBlockHeight` is within 300 blocks.
- **Execution context:** small plain data whose every address is an account of the decoded transaction.
- **Instruction arguments:** decoded and compared with side, contracts, protected price and deposit. Jupiter does not document this layout, so it is **unpinned**. Until it is pinned from genuine samples, browser quotes are limited to unsigned review and cannot become executable.

**Verified here.** 12/12 automated checks, production build, and a real Chromium run under Edition's production origin that completed the cross-origin POST and read the JSON error and gateway request ID. This build network is itself classified as a restricted region by Jupiter, so it correctly still receives `unsupported_region`. Acceptance from a permitted network is the one remaining check and is described in [Deployment](DEPLOYMENT.md#mainnet-acceptance).

Production execution and quote-only access remain disabled. Executable price, provider fees, simulation and exact settlement destination await a permitted Edition quote. A funded purchase and full exit each require separate owner approval. No purchase, fill, refund, sale or claim was performed. [Mainnet acceptance procedure](DEPLOYMENT.md#mainnet-acceptance)
