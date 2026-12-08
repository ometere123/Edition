# Release verification

## Production Worker — December 8, 2026

The five ES modules from [application commit 10baeab](https://github.com/ometere123/Edition/commit/10baeabead10bba64ff36229a4eef4817938e0b3) match the downloaded Cloudflare source. The Worker code upload returned `e0e840aaf2c54f3f85741df158bc917d`.

- The production API returned 50 live Jupiter markets in the release smoke. It verified matching market IDs, resolution rules, price units, exact-origin CORS, anonymous rejection, and genuine Ed25519 wallet sign-in with replay rejection and logout. [Production API health](https://edition-api.delealufejoel.workers.dev/v1/health)
- The configured standard Helius HTTPS binding returned the Solana mainnet genesis. A signed-in, unfunded wallet returned `0` lamports and `"0"` native USDC micro-units through both `/v1/portfolio` and the Worker’s Helius-only probe. The fix restored missing RPC constants and corrected the native USDC mint address. Separate fixtures covered exact summation of nonzero balances.
- Two newly generated unfunded wallets verified publication from live markets, immutable author snapshots, forecast locking and retrieval, leaderboard participation, private thesis persistence, wallet isolation, and version-conflict recovery in the existing D1. The temporary QA edition was hidden after verification. [Public editorial edition](https://edition-api.delealufejoel.workers.dev/v1/editions/a915a43761c14f14ac545bc40c2878e6?snapshot=1)
- The deployed Jupiter credential passed the authenticated trading-status request. A scoped, unsigned $5 USDC buy request from an authenticated empty QA wallet reached the real order endpoint and returned HTTP 400 with `unsupported_region`. Edition observed request country `NG`. Jupiter issued no executable quote or transaction. Quote-only access was removed afterward, and production execution stayed disabled throughout.
- A public chain sample independently established the observed Jupiter Prediction instruction program and keeper-order, payout and collateral account layouts. The unsigned inspection flow verifies the message, signer, fee payer, program, destination, collateral and simulated wallet deltas through Helius. These checks passed with fixtures. The public sample came from unrelated market activity and supplies no Edition transaction or fill evidence. [Public market-result transaction](https://solscan.io/tx/26KEemGh5tGUgHvVqwP6cAnRHZsvdonnpeWEGYRxAQCkCF7aA8WhxcqYYSYpM4uG8yMdecLBrAN7iAJGqvvfgFQ8)

## Automated and browser checks

- Clean install, 11 automated checks, production Next.js build, and seven Chromium checks passed. Coverage includes configured Helius reads, versioned transaction address lookups, bad escrow rejection, unsigned quote-only isolation, expiry, duplicate-submit protection, and uncertain-acknowledgement recovery using explicitly labeled fixtures.
- The Cloud build was exercised against the production Worker at desktop and phone widths. The home page and wallet picker passed the checked axe WCAG A/AA rules. The homepage and the live edition served canonical metadata and 1200 × 630 Open Graph images. The browser also verified the four-scenario thesis matrix.
- [Desktop](screenshots/desktop.jpg) · [Mobile](screenshots/mobile.jpg) · [Thesis Lab](screenshots/mobile-thesis.jpg) · [Rendered edition share card](screenshots/share-card.png)

## Outstanding release gates

1. The public Vercel deployment is pending an authorized session or a GitHub connection to the existing project. The [Cloud preview](https://a860743762ac8191ae7cd3aacd2f90d6--3000--preview.chatgpt.site/) is authenticated. Its canonical URLs and Worker origin were independently checked.
2. Obtain a Jupiter-supported production configuration for this integration and the intended wallet jurisdiction before retrying the unsigned order. The provider response leaves executable prices, provider fees, simulation, and exact settlement destination unverified for an Edition quote.
3. Obtain separate approval for the smallest eligible purchase and the full exit on the owner’s wallet. No Edition purchase, fill, refund, sale or claim was performed. [Mainnet acceptance procedure](DEPLOYMENT.md#mainnet-acceptance)
