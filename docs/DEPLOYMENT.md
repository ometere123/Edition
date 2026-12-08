# Deployment

## Frontend on Vercel

The existing Vercel project deploys `ometere123/Edition` from `main`. Its verified public origin is [edition-markets.vercel.app](https://edition-markets.vercel.app).

1. Keep the Vercel production variables `NEXT_PUBLIC_SITE_URL=https://edition-markets.vercel.app` and `NEXT_PUBLIC_EDITION_API=https://edition-api.delealufejoel.workers.dev`. A fresh production build applies changes to these variables.
2. Keep `https://edition-markets.vercel.app` in the existing Worker’s `ALLOWED_ORIGINS` as an exact entry. Retain the D1 binding, provider secrets and disabled execution.
3. Confirm the deployment is READY and compare its Git SHA with the release revision. The release workflow exercises the unauthenticated public frontend in Chromium, and the API smoke verifies the live origin separately.

```sh
node scripts/verify-public-browser.mjs
EDITION_ORIGIN=https://edition-markets.vercel.app node scripts/smoke-production.mjs --probe-rpc --require-balances --probe-provider
```

## Worker and D1

- Worker `edition-api` and D1 `edition-db` / `DB` / `06286a19-6659-4d5b-803e-04068ec91988`. [Production health](https://edition-api.delealufejoel.workers.dev/v1/health)
- Apply new additive files under `worker/migrations/` to this D1 when a later release introduces them. The current release uses the existing schema.
- Perform a multipart code upload to `PUT /accounts/{account_id}/workers/scripts/edition-api/content` with `main_module: index.mjs` and all six `worker/*.mjs` modules. Use the existing account and preserve Dashboard bindings. Check the live health and smoke after upload. [Cloudflare Worker content API](https://developers.cloudflare.com/api/resources/workers/subresources/scripts/methods/update_content/)

| Binding | Purpose |
| --- | --- |
| `ALLOWED_ORIGINS` | Comma-separated exact frontend origins |
| `JUPITER_API_KEY` | Managed Jupiter Prediction API key |
| `SOLANA_RPC_URL` | Standard Helius mainnet HTTPS endpoint in the form `https://mainnet.helius-rpc.com/?api-key=…`. Keep the full URL in a Worker secret. |
| `TRADING_ENABLED` | Execution switch. Keep it `false` during review and outside separately authorized acceptance windows. |
| `TRADING_QUOTE_ONLY` | Restricts an acceptance window to inspecting unsigned orders. It overrides execution and requires a designated wallet and allowed country. No transaction bytes or execution ticket are returned. |
| `CLIENT_ORDER_QUOTES` | Set `true` to let the visitor’s browser request the buy order from Jupiter directly so Jupiter evaluates the visitor’s own network. The Worker still verifies and simulates the quote. Default off. |
| `ALLOWED_TRADE_COUNTRIES` | Explicit Jupiter-supported countries reviewed for the intended production setup |
| `TRADE_TEST_WALLET` | Public address authorized for the acceptance window. The Worker verifies control of this wallet. |

## Mainnet acceptance

1. **Enable the supported order path.** Jupiter evaluated the Worker's Cloudflare egress address (`104.22.62.48`, US), not the visitor. Set the Worker binding `CLIENT_ORDER_QUOTES=true`. The frontend sends the Jupiter **Publishable** key (`NEXT_PUBLIC_JUPITER_CLIENT_KEY`, `jup_pub_…`, configured for Vercel production, preview and development). A Publishable key is safe in public clients and behaves like keyless access, with attribution to the team. The client refuses to send any key not starting `jup_pub_`, so the server key cannot reach a browser. [Jupiter changelog: Publishable API keys](https://developers.jup.ag/changelog/developer-platform) Redeploy the frontend after changing the variable.
2. **Review one unsigned $5 order (owner-only).** Provide only the owner wallet's public address and country. Set `TRADE_TEST_WALLET` to it, `ALLOWED_TRADE_COUNTRIES` to the country, `TRADING_QUOTE_ONLY=true`, `CLIENT_ORDER_QUOTES=true`, and keep `TRADING_ENABLED=false`. Open the public app on the owner's own connection, connect the wallet and sign the Edition text challenge (a login message, never a transaction). Choose a liquid market and request the $5 minimum. No wallet transaction prompt appears. The review shows the **Jupiter request ID**. Find it in Developer Platform → Request Logs: confirm the client IP and country are the owner's own, status, and no firewall action. The Worker also returns instruction bytes under `evidence.dataHex`, with `verified:false`. [Jupiter open positions](https://developers.jup.ag/docs/prediction/open-positions.md)
   - **The diagnostic is shown even when review fails.** The Jupiter HTTP status and request ID are displayed from the browser's own response, before the Worker reviews anything. If the Worker then rejects the quote (simulation, expiry, settlement, context), the owner diagnostic is still returned. It holds the Prediction instruction data and account keys, the program-owned account state the simulation wrote, the execution context, and where the provider's own market identifiers occur. It carries no transaction bytes. Copy it with the button in the dialog.
   - **Controlled samples.** Capture each of these on the owner connection, changing exactly one thing from the baseline B (market M1, YES, $5), and save them as `[{label, diagnostic}]`: B; B again (separates per-order random bytes from stable bytes); M1 NO $5 (side); M1 YES $6 and M1 YES $10 (amount); M2 YES $5 (market, chosen to have a similar price). Run `node scripts/layout-diff.mjs samples.json`. It lists which instruction and program-account bytes changed for each differing parameter and warns when more than one parameter differs. Amount changes also move contracts, so confirm that those bytes scale with the quoted values and not only that they changed.
   - **Production evidence (owner, Nigeria).** The owner's $5 request returned Jupiter HTTP 400 `INSUFFICIENT_FUNDS` (country NG, ASN 29465, 0 credits, no firewall; request ID `EN8qo4_BtXUUXzBKtDEqPGmhkFSAz_x-mvLpTnXMbt2gNYrbFakk1w==`), so the regional check passes and a funded wallet is the next requirement.
   - **Gate status.** Instruction layout (`CREATE_ORDER_LAYOUT`) is pinned from 52 finalized mainnet transactions and unit-tested with real fixtures. Market identity is bound to Jupiter's published `marketIdHash` (resolved from `/trades` and `/positions`; markets without recent public activity do not resolve and are refused). The execution-context key set (`CONTEXT_KEYS`) is **still null**: only `type: "create_order"` is specified. It needs one genuine funded build response. Until then browser quotes stay non-executable (`layout_unverified`) and `TRADING_ENABLED` stays `false`.
   - **Funded step (separately authorized, not performed).** With the owner's explicit approval and a funded wallet, capture one quote diagnostic, record its context keys, pin `CONTEXT_KEYS` in `worker/quote-evidence.mjs` with a test, review and deploy that change, Pinning must establish field integrity, not merely expected key names: each context field's type and value must be bound to the decoded transaction and quote (addresses, amounts, market, side, expiry), with tests that fail when any one is altered. Only then continue to step 3.
3. **Approve the purchase separately.** Read the reviewed prices, provider and network fees, signer and instructions, escrow owner and mint, and simulated spend. Compare the actual wallet transaction preview before authorizing. Following explicit approval, briefly enable the owner-only execution window, request a fresh quote, sign it in the owner wallet and submit once. Record the transaction signature and verify Solana confirmation and Jupiter’s fill separately.
4. **Approve and reconcile the full exit separately.** Once the purchase has filled, read the exact provider position and request a full exit from Portfolio. Review the actual size, price floor, fees and verified wallet settlement account. Give separate approval and sign. Use the exact purchase and sale orders and their confirmed settlement transactions to reconcile contracts, net costs, fees, any refunds, cash returned and final position balance. If either submission is uncertain, inspect the stored signature and provider order before opening another order.
5. **Close the acceptance window.** Set `TRADING_ENABLED=false` and remove the temporary quote scope. An eligible winning position is required for a separately authorized payout test. The current release has no Edition-funded transaction evidence.

Release evidence and the remaining gates are recorded in [Verification](VERIFICATION.md).
