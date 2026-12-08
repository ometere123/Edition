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

**Independent evidence.** A keyless `POST /orders` for a throwaway public key returned the same `unsupported_region` body (`type: invalid_request_error`, with a service `request-id`), so the key and its permissions are not involved. A firewall denial would be `{"code":403,"message":"Request blocked by firewall"}`. `POST /execute` is not region-gated: it returned schema validation, not `unsupported_region`, from the same network. Jupiter's documentation has no header for forwarding end-user geography. Its Developer Platform changelog introduces Publishable keys (`jup_pub_…`), which are safe in public clients. Its gateway answers browser preflight for `POST /orders` with the caller's origin, `x-api-key`, and an exposed `x-api-gateway-request-id`. [API keys](https://developers.jup.ag/docs/portal/api-keys.md) · [Firewall](https://developers.jup.ag/docs/portal/firewall.md) · [Request logs](https://developers.jup.ag/docs/portal/logs.md)

**Supported architecture (implemented, off by default).** With `CLIENT_ORDER_QUOTES=true` the visitor's browser requests the unsigned order from Jupiter directly, so Jupiter evaluates the visitor's own network. No location is forwarded, altered or asserted. The browser uses Jupiter's Publishable key (introduced in Jupiter's Developer Platform changelog), which behaves like keyless access and is safe in public clients. It sends the response to `/v1/trade/prepare` as untrusted input. Browser JSON is never trusted because a simulation succeeds. The Worker binds it to evidence it gathered itself:

- **Market and side** to its own provider market fetch and the quoted order identity.
- **Prices and amounts:** contracts equal payout. Cost does not exceed contracts at the protected price plus fee. The protected and average prices lie within a band of the provider's current price.
- **Settlement:** Helius simulation spend, escrow credit and escrow owner reconcile with the quoted cost, fee and budget.
- **Expiry:** the chain confirms the blockhash is valid and `lastValidBlockHeight` is within 300 blocks.
- **Execution context:** small plain data whose every address is an account of the decoded transaction.
- **Instruction arguments:** the Worker decodes the 109-byte `create_order` instruction and requires side, contracts, protected price and deposit to equal the quote (see gate 1 below).
- **Market identity:** the on-chain market string must equal the provider's published `marketIdHash` for the quoted market (gate 2).
- **Execution context:** `type` must be `create_order`, and every address must be an account of the decoded transaction (gate 3, partly open).
- **Failure visibility:** the Jupiter HTTP status and request ID are shown from the browser's own response, independent of any later Worker rejection. The owner diagnostic also survives Worker failures after decoding, and never contains transaction bytes.

## Production evidence: owner quote request (Nigeria)

After the Worker was redeployed from commit `cd63f7b` with `CLIENT_ORDER_QUOTES=true`, `TRADING_QUOTE_ONLY=true`, `ALLOWED_TRADE_COUNTRIES=NG` and `TRADING_ENABLED=false`, the owner connected a wallet in Phantom on an ordinary Nigerian connection and requested a $5 unsigned quote from the public frontend.

| Field | Jupiter Portal log |
| --- | --- |
| Response | HTTP 400 `INSUFFICIENT_FUNDS` (not `unsupported_region`) |
| Country | NG |
| ASN | 29465 |
| User agent | Phantom iOS |
| Latency | 191 ms |
| API credits | 0 |
| Firewall | none |
| Request ID | `EN8qo4_BtXUUXzBKtDEqPGmhkFSAz_x-mvLpTnXMbt2gNYrbFakk1w==` |

The earlier rejected Worker request (`Op393Zdp…`, client `104.22.62.48`, ASN 13335, country `US`) and this one differ only in where the request leaves from. Jupiter's regional check is therefore passed for a permitted visitor, and `INSUFFICIENT_FUNDS` is the next check, the wallet balance. **The geographic blocker is resolved without any Cloudflare migration.** The owner wallet has no funds, so no executable quote, signature or transaction exists.

## Zero-cost verification of the three execution gates

Because no funded wallet is available, each gate was attacked with finalized public mainnet data, the program's own published data and local simulation. Reproduce with `NODE_USE_ENV_PROXY=1 node scripts/verify-chain-evidence.mjs 20` (public reads only; no wallet and no signature).

**Gate 1, instruction layout: verified.** Finalized Jupiter Prediction `create_order` transactions (program `3ZZuTbwC6aJbvteyVxXUS7gtFYdf7AuXeitx6VyvjvUp`, discriminator `96ed113d3bc07c34`) are 109 bytes: external order ID string at 12, market identity string at 48, `isYes` at 80, `isBuy` at 81, contracts (u64, micro) at 82, protected price (u64) at 90, deposit (u64) at 98, three zero bytes after. Jupiter's own `/history` records for the same orders give `externalOrderId`, `isYes`, `contractsMicro`, `maxFillPriceUsd` and `depositAmountUsd`. The decoder reproduced all of them in 52 finalized transactions (`tests/fixtures/chain-create-order.json` holds 8 redacted samples, without wallet addresses, that run in CI; the live script re-checks current ones). A second buy discriminator (`8d3625cfedd2fad7`, 12 accounts) also exists; the Worker rejects it as unknown rather than guess its layout.

**Live re-check (8 Dec 2026).** `NODE_USE_ENV_PROXY=1 node scripts/verify-chain-evidence.mjs 6` against the public RPC `api.mainnet-beta.solana.com` returned checked 6, matched 6, otherVariant 0, failures 0, publishedHashMatches 1. This is a separate, small, current run. It is distinct from the earlier 52-transaction analysis (earlier runs plus the 8 committed redacted fixtures). A 20-sample run exceeded its time limit on the rate-limited public RPC and produced no result, so it is not cited.

**Settlement facts found in the same data (23 USDC-funded pairs).** The escrow is credited in JupUSD. When the wallet pays USDC, the credit is 99.885–99.920% of the debit (a swap haircut); JupUSD payers are credited 100%. The Worker therefore requires spend ≥ cost, escrow ≤ spend, and a spend-to-escrow gap of at most the larger of the quoted fee or 0.5%.

**Gate 2, market identity: verified for resolvable markets, fail-closed otherwise.** The on-chain market string equals Jupiter's published `Position.marketIdHash` (`/positions`). The market account is `PDA(["market", hash], program)`, reproduced locally. The hash cannot be derived from public inputs (event ID, market ID, condition ID and outcome IDs were tried), so the Worker resolves it independently through Jupiter's public `/trades` and `/positions` and compares it with the instruction. A market with no recent public activity does not resolve, and the executable path is refused for it. Coverage is limited to recently traded markets.

**Gate 3, execution context: type only; still unverified.** Jupiter documents `execution.context` as opaque with a `type` (`create_order`) and validates it against the signed transaction at `/execute`. The key set cannot be observed without a real build response. Binding is limited to the type and to address membership, so **browser quotes stay non-executable (`layout_unverified`)**. No public data or simulation can provide this key set; it needs one genuine response from a funded wallet in a permitted region. **Field integrity requirement:** when `CONTEXT_KEYS` is pinned from a real funded response, matching key names is not enough. Each field's type and value must be bound to the decoded transaction and quote (addresses, amounts, market, side, expiry), not only key presence.

## Verified here

- 14 automated worker and domain checks, production build, and Chromium checks pass (counts are in CI).
- Unsigned quote-only mode returns no transaction bytes or ticket.
- `TRADING_ENABLED=false` throughout; nothing was signed or submitted.

## Remaining without funding

Executable trading is **disabled and must stay disabled** until (1) a real build response from a permitted, funded wallet pins the context key set, and (2) the chosen market resolves its identity. A funded purchase and full exit each need separate owner approval ([acceptance procedure](DEPLOYMENT.md#mainnet-acceptance)). No purchase, fill, refund, sale or claim was performed.
