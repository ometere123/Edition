# Edition Worker

The Worker is a dependency-free set of ES modules. Its deployed service is `edition-api`, backed by `edition-db` through binding `DB`. The existing deployment uses Cloudflare's multipart module upload. Deploy `index.mjs`, `domain.mjs`, `jupiter.mjs`, `theses.mjs`, and `trade-review.mjs` together. See the [deployment guide](../docs/DEPLOYMENT.md).

Use `schema.sql` for fresh local databases. For the existing production D1 database apply the files under `migrations/` in order. Keep the existing bindings and secrets. Expired challenges, sessions, and rate buckets are cleared in bounded batches. A scheduled cleanup handler is available.

## Routes

| Method | Route | Access |
| --- | --- | --- |
| GET | `/v1/health`, `/v1/status` | Public. Authenticated probes `?probe=provider` and `?probe=rpc` check Jupiter and standard Helius respectively. |
| GET | `/v1/markets?q=&category=&page=`, `/v1/market/:id` | Public, rate limited |
| GET | `/v1/editions`, `/v1/editions/:id`, `/v1/editions/:id/leaderboard` | Public |
| GET | `/v1/editions/:id?snapshot=1` | Public immutable metadata for sharing |
| POST | `/v1/auth/challenge`, `/v1/auth/verify` | Exact frontend origin |
| POST | `/v1/auth/logout`, `/v1/editions`, `/v1/editions/:id/forecasts` | Verified wallet |
| GET | `/v1/editions/:id/mine`, `/v1/theses`, `/v1/theses/:id`, `/v1/theses/:id/performance` | Verified wallet |
| POST | `/v1/theses/:id` | Verified wallet. Include the saved version, or 0 for a new thesis. |
| GET | `/v1/portfolio`, `/v1/order/:orderPubkey`, `/v1/receipts` | Verified wallet and order ownership |
| POST | `/v1/trade/prepare`, `/v1/trade/execute` | Verified eligible wallet, launch gate, provider access and inspected transaction. Quote-only preparation provides unsigned review without an execution ticket. With `CLIENT_ORDER_QUOTES=true` the browser supplies the provider quote (`providerQuote`), which the Worker treats as untrusted and re-verifies; see `quote-evidence.mjs`. |

Requests from the browser go directly to the Worker. Country permission comes from Cloudflare request metadata. Browser origins are matched exactly and sessions are kept in memory by the frontend.
