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
- Perform a multipart code upload to `PUT /accounts/{account_id}/workers/scripts/edition-api/content` with `main_module: index.mjs` and all five `worker/*.mjs` modules. Use the existing account and preserve Dashboard bindings. Check the live health and smoke after upload. [Cloudflare Worker content API](https://developers.cloudflare.com/api/resources/workers/subresources/scripts/methods/update_content/)

| Binding | Purpose |
| --- | --- |
| `ALLOWED_ORIGINS` | Comma-separated exact frontend origins |
| `JUPITER_API_KEY` | Managed Jupiter Prediction API key |
| `SOLANA_RPC_URL` | Standard Helius mainnet HTTPS endpoint in the form `https://mainnet.helius-rpc.com/?api-key=…`. Keep the full URL in a Worker secret. |
| `TRADING_ENABLED` | Execution switch. Keep it `false` during review and outside separately authorized acceptance windows. |
| `TRADING_QUOTE_ONLY` | Restricts an acceptance window to inspecting unsigned orders. It overrides execution and requires a designated wallet and allowed country. No transaction bytes or execution ticket are returned. |
| `ALLOWED_TRADE_COUNTRIES` | Explicit Jupiter-supported countries reviewed for the intended production setup |
| `TRADE_TEST_WALLET` | Public address authorized for the acceptance window. The Worker verifies control of this wallet. |

## Mainnet acceptance

1. **Resolve the provider’s regional denial.** Give Jupiter support the production Worker hostname, the authenticated `POST /prediction/v1/orders` route, and the observed HTTP 400 `unsupported_region` response for a $5 USDC quote. Edition observed the incoming request country `NG`. Give Jupiter the UTC test date and ask which IP or trusted signal its gateway classified, which region it assigned, and what edge-to-edge integration it supports. The public order schema documents API-key authentication and no trusted mechanism for forwarding user geography. Keep the existing path until Jupiter confirms a supported configuration. [Jupiter geographic restrictions](https://developers.jup.ag/docs/prediction/index.md#geographical-restrictions) · [Create Order reference](https://developers.jup.ag/docs/api-reference/prediction/create-order.md) Keep execution and quote-only access off while waiting.
2. **Review one unsigned $5 order.** After Jupiter confirms a supported setup, provide only the chosen wallet’s public address and the country of use. Set `TRADE_TEST_WALLET` to that address, `ALLOWED_TRADE_COUNTRIES` to the approved country, `TRADING_QUOTE_ONLY=true`, and leave `TRADING_ENABLED=false`. Open the public app, connect a wallet funded with the currently required USDC and SOL, and sign the Edition text challenge. Choose a liquid market with an open exit window and request the current provider minimum. At verification time the documented minimum was $5. [Jupiter open positions](https://developers.jup.ag/docs/prediction/open-positions.md)
3. **Approve the purchase separately.** Read the reviewed prices, provider and network fees, signer and instructions, escrow owner and mint, and simulated spend. Compare the actual wallet transaction preview before authorizing. Following explicit approval, briefly enable the owner-only execution window, request a fresh quote, sign it in the owner wallet and submit once. Record the transaction signature and verify Solana confirmation and Jupiter’s fill separately.
4. **Approve and reconcile the full exit separately.** Once the purchase has filled, read the exact provider position and request a full exit from Portfolio. Review the actual size, price floor, fees and verified wallet settlement account. Give separate approval and sign. Use the exact purchase and sale orders and their confirmed settlement transactions to reconcile contracts, net costs, fees, any refunds, cash returned and final position balance. If either submission is uncertain, inspect the stored signature and provider order before opening another order.
5. **Close the acceptance window.** Set `TRADING_ENABLED=false` and remove the temporary quote scope. An eligible winning position is required for a separately authorized payout test. The current release has no Edition-funded transaction evidence.

Release evidence and the remaining gates are recorded in [Verification](VERIFICATION.md).
