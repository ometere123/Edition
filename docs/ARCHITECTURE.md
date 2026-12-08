# Architecture

## Request flow

- Next.js renders the public shell, editorial pages, and 1200 × 630 social images. Page metadata and images fetch the immutable edition snapshot. The browser fetches live data directly from Cloudflare.
- The ES module Worker owns validation, exact-origin CORS, request budgets, wallet session enforcement, and access to D1, Jupiter Prediction, and Solana RPC.
- Jupiter supplies event/market rules, indicative micro-dollar prices, reported resolutions, unsigned orders, and keeper order history. Market search hydrates a bounded page of event results. The Cloudflare edge cache retains the original retrieval timestamp.
- Standard Helius HTTPS supplies native balances, transaction inspection and signature status. The configured endpoint must return the mainnet genesis hash before use. Individual balance reads can fail independently.

## Durable records

| Record | Integrity |
| --- | --- |
| Edition | Publication rechecks market status. The result stores the original probability, side, weight, rules, quote snapshot, and earliest forecast deadline. |
| Forecast | D1 permits one row for each edition and wallet. Each write checks the deadline and current market status. |
| Resolution | Jupiter's binary result and observation time are recorded when a reader or leaderboard retrieves them. A contradictory result removes the question from scoring pending review. |
| Thesis | Private, wallet-scoped versioned allocation. Stale saves return a conflict. A linked order records the thesis version used during preparation. |
| Wallet session | Origin-bound, short-lived single-use challenge verified with Ed25519. D1 stores only the hash of the session token. |
| Submission | An expiring ticket binds the exact Solana message and wallet signature. The Worker atomically consumes the ticket before submission and records a known signature before contacting the provider. |

## Financial calculations

A scenario spends the planned budget on independent legs at the displayed ask and assumes $1 gross payout per winning contract. Integer allocation preserves the budget exactly. Each row is a possible assignment of outcomes. Related contracts can make combinations impossible.

A purchase review uses the provider's quoted contracts, notional, fees, protected price and expiry. It decodes the exact unsigned Solana message, resolves lookup tables and checks the Jupiter instruction, wallet and settlement roles. A read-only Helius simulation checks wallet and escrow effects. Quote-only mode leaves execution disabled and withholds transaction bytes and execution tickets. The fee-adjusted breakeven equals quoted cost plus provider fees divided by quoted winning payout. Network fees are separate.

Thesis reconciliation requires the wallet, order account, market, position account, and side to match the provider event. It separately verifies chain confirmation for the placement and fill signatures. Incomplete history, uncertain multi-fill semantics, and positions mixed with unrelated orders remain unresolved. Reported open position value is indicative. Realized P&L requires reconciled full exit or settlement with confirmed cash-flow evidence. Real money behavior still requires the [funded acceptance procedure](DEPLOYMENT.md#mainnet-acceptance).
