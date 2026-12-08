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

The order request reached Jupiter through an outbound Worker fetch. Jupiter returned HTTP 400 `unsupported_region`. The Worker’s `NG` value describes the incoming visitor request. Jupiter documents an IP-based buy check for the United States, South Korea and Australia. It does not publish the IP its gateway evaluated, the country assigned to Edition’s rejected request, or a trusted geographic header in the Create Order contract. Vercel hosts the frontend and does not send this order request. The regional denial is confirmed; provider-side classification of the exact request requires Jupiter support. [Jupiter geographic restrictions](https://developers.jup.ag/docs/prediction/index.md#geographical-restrictions) · [Create Order reference](https://developers.jup.ag/docs/api-reference/prediction/create-order.md) · [Cloudflare Worker request headers](https://developers.cloudflare.com/fundamentals/reference/http-headers/#cf-connecting-ip-in-worker-subrequests)

Production execution and quote-only access remain disabled. Executable price, provider fees, simulation and exact settlement destination await a permitted Edition quote. A funded purchase and full exit each require separate owner approval. No purchase, fill, refund, sale or claim was performed. [Mainnet acceptance procedure](DEPLOYMENT.md#mainnet-acceptance)
