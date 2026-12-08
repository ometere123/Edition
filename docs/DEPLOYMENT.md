# Deployment

## Frontend on Vercel

1. In the existing Vercel team, open its Edition project or import `ometere123/Edition` if the team has no Edition project. Select Next.js, the repository root, Node 22 or 24, and `main` as the production branch. Use the current team plan.
2. Set `NEXT_PUBLIC_EDITION_API=https://edition-api.delealufejoel.workers.dev` and `NEXT_PUBLIC_SITE_URL` to the project's exact canonical HTTPS URL. Restrict provider credentials to the Worker. Vercel should install the checked-in lockfile and run `npm run build`.
3. Add that exact origin to Cloudflare `ALLOWED_ORIGINS`. Preserve the D1 binding, Worker secrets, and the disabled trading switch. Deploy and compare the production deployment's Git SHA with the intended release.
4. Retrieve the homepage, `/markets`, and a published edition. Verify the canonical and Open Graph URLs on the deployed HTML and fetch the social image. Run `EDITION_ORIGIN=https://YOUR-PRODUCTION-HOST node scripts/smoke-production.mjs` and exercise the published edition on a desktop and phone-width browser.

The deployment CLI requires the existing project's authorized session or a scoped token supplied through a secure runtime binding. The authenticated Cloud preview is useful for owner review while that access is pending.

## Worker and D1

- API service `edition-api` at [production health](https://edition-api.delealufejoel.workers.dev/v1/health)
- D1 `edition-db` / `DB` / `06286a19-6659-4d5b-803e-04068ec91988`
- [Cloudflare Workers API](https://developers.cloudflare.com/api/resources/workers/subresources/scripts/methods/update_content/) / [D1 database migrations](https://developers.cloudflare.com/d1/reference/migrations/)

Apply new, additive SQL changes under `worker/migrations/` to this database after confirming the target. In the Cloudflare admin session, use multipart Workers code upload to `PUT /accounts/{account_id}/workers/scripts/edition-api/content`. Set `main_module` to `index.mjs` in the metadata. Upload all four `worker/*.mjs` modules as `application/javascript+module`. Code-only upload keeps the existing bindings. Leave secrets in the managed secret store and check binding names, D1 health, and the trade switch after upload. Where a cron slot is available, configure `0 * * * *`; bounded cleanup also runs on a sample of write activity.

| Binding | Purpose |
| --- | --- |
| `ALLOWED_ORIGINS` | Comma-separated exact origins for trusted frontends |
| `JUPITER_API_KEY` | Authorized Prediction API credential for order building and execution |
| `SOLANA_RPC_URL` | HTTPS mainnet RPC with balance, signature status, transaction inspection and submission methods |
| `TRADING_ENABLED` | Keep `false` for public release until trade acceptance and policy review |
| `ALLOWED_TRADE_COUNTRIES` | Provider- and legally-approved countries for trade requests |
| `TRADE_TEST_WALLET` | Optional approved public address that restricts both trade endpoints during a funded acceptance window |

## Mainnet acceptance

1. Provision a Prediction-enabled Jupiter key in the existing Worker and independently verify the configured mainnet RPC can read native SOL and USDC. Run the Worker smoke with `--probe-provider --require-balances`. Confirm the provider's permitted jurisdictions, current $5 minimum, execution model, fee fields, and refund semantics. Keep trading off while doing these checks. [Jupiter open positions](https://developers.jup.ag/docs/prediction/open-positions.md)
2. After technical and jurisdictional review, authorize one controlled funded wallet and a permitted origin jurisdiction. Set `TRADE_TEST_WALLET` to that wallet and confirm all other accounts stay gated before starting the acceptance window. Use a Vercel build of the verified commit.
3. Prepare the smallest supported buy for a liquid Polymarket market. Compare the unsigned transaction with the reviewed owner, market, side, spend, settlement accounts, fee payer, program instructions, blockhash, and expiry. Decline once to verify recovery. Sign and send only after the owner explicitly authorizes that specific transaction.
4. Record the submitted signature, Solana confirmation, Jupiter order account and fill event, exact filled contracts, costs, fees, and any refund. Repeat for the full exit of the actual position with separate owner approval. Reconcile both events and the ending position. Verify the recovery path for an uncertain submission by loading receipts and checking chain and provider state before any retry.
5. If an eligible winning position exists, use separate approval for its claim. Verify the instruction and payout destination, then confirm the transfer and settled position. Record claim acceptance as pending if no eligible position exists.
6. Set `TRADING_ENABLED=false` again after the test window. Publish verified explorer and order evidence before considering broader rollout.

No funded transaction or fill was performed in this release. The fixture suite exercises the gates and safety logic, and the production smoke verifies the disabled gate.
