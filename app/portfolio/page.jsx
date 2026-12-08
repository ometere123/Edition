"use client";
import { useState } from "react";
import Link from "next/link";
import { api, short, usd } from "../../lib/api";
import { useWallet, WalletGate } from "../../lib/wallet";
import { LoadState, PageIntro, useResource } from "../../components/common";
import { Trade } from "../../components/Trade";
function Position({ p, onTrade }) {
  const claim = p.claimable === true && !p.claimed,
    open =
      p.marketMetadata?.status === "open" &&
      !p.claimed &&
      Number(p.contractsDecimal ?? p.contracts) > 0 &&
      p.openOrders != null &&
      Number(p.openOrders) === 0;
  return (
    <article className="card stack">
      <div>
        <span className="chip">{p.isYes ? "YES" : "NO"}</span>{" "}
        <span className="chip neutral">
          {p.claimed
            ? "Claimed"
            : claim
              ? "Claimable"
              : (p.marketMetadata?.status ?? "Unknown state")}
        </span>
      </div>
      <h3>{p.marketMetadata?.title ?? p.eventMetadata?.title ?? p.marketId}</h3>
      <div className="metric-grid">
        <div className="metric">
          <span>Contracts</span>
          <strong>{p.contractsDecimal ?? p.contracts ?? "—"}</strong>
        </div>
        <div className="metric">
          <span>Current value</span>
          <strong>{usd(p.valueUsd)}</strong>
        </div>
        <div className="metric">
          <span>P&amp;L after fees</span>
          <strong>{usd(p.pnlUsdAfterFees)}</strong>
        </div>
      </div>
      <p className="muted">
        Cost {usd(p.totalCostUsd)} · Payout {usd(p.payoutUsd)} · Open orders{" "}
        {p.openOrders ?? "Unknown"}
      </p>
      <div className="actions">
        {claim && (
          <button
            className="button accent"
            onClick={() => onTrade({ action: "claim", position: p })}
          >
            Review claim
          </button>
        )}
        {open && (
          <button
            className="button secondary"
            onClick={() => onTrade({ action: "sell", position: p })}
          >
            Review full exit
          </button>
        )}
      </div>
    </article>
  );
}
function Portfolio() {
  const w = useWallet();
  const [revision, setRevision] = useState(0),
    [page, setPage] = useState(0),
    [trade, setTrade] = useState(null);
  const state = useResource(
      "/v1/portfolio?page=" + page,
      w.session.token,
      revision,
    ),
    receipts = useResource("/v1/receipts", w.session.token, revision);
  const [checking, setChecking] = useState(null),
    [order, setOrder] = useState(null),
    [error, setError] = useState("");
  const d = state.data;
  const theses = useResource("/v1/theses", w.session.token, revision);
  async function status(key) {
    setChecking(key);
    setError("");
    try {
      setOrder({
        key,
        data: await api("/v1/order/" + key, { token: w.session.token }),
      });
    } catch (e) {
      setError(e.message);
    } finally {
      setChecking(null);
    }
  }
  const bump = () => setRevision((v) => v + 1);
  return (
    <>
      <div className="actions">
        <span className="chip">Mainnet</span>
        <strong>{short(w.session.wallet)}</strong>
        <button className="button secondary small" onClick={bump}>
          Refresh positions
        </button>
      </div>
      <section className="section">
        <h2>Saved theses</h2>
        <LoadState state={theses} onRetry={bump}>
          {theses.data?.theses.length ? (
            <div className="grid">
              {theses.data.theses.map((thesis) => (
                <Link
                  className="card edition-card"
                  key={thesis.editionId}
                  href={"/edition/" + thesis.editionId + "?view=thesis#thesis"}
                >
                  <h3>{thesis.title}</h3>
                  <p>
                    {usd(thesis.budgetMicros)} planned · {thesis.legs.length}{" "}
                    legs
                  </p>
                  <span className="text-link">Open thesis →</span>
                </Link>
              ))}
            </div>
          ) : (
            <p className="empty">
              Save a thesis from an edition to find it here.{" "}
              <Link href="/" className="text-link">
                Discover editions →
              </Link>
            </p>
          )}
        </LoadState>
      </section>
      <LoadState state={state} onRetry={bump}>
        {d && (
          <>
            <section className="section">
              <div className="metric-grid">
                <div className="metric">
                  <span>Native USDC balance</span>
                  <strong>{usd(d.usdcMicros)}</strong>
                </div>
                <div className="metric">
                  <span>Native SOL</span>
                  <strong>
                    {d.solLamports == null
                      ? "Unavailable"
                      : (d.solLamports / 1e9).toFixed(4)}
                  </strong>
                </div>
                <div className="metric">
                  <span>Positions on this page</span>
                  <strong>{d.positions?.length ?? "Unavailable"}</strong>
                </div>
              </div>
              <p className="muted">
                Observed {new Date(d.observedAt).toLocaleString()}. A missing
                provider response is not a zero balance.
              </p>
            </section>
            <section className="section">
              <h2>Your positions</h2>
              {d.positions === null ? (
                <p className="error">Positions are temporarily unavailable.</p>
              ) : d.positions.length ? (
                <div className="grid">
                  {d.positions.map((p) => (
                    <Position key={p.pubkey} p={p} onTrade={setTrade} />
                  ))}
                </div>
              ) : (
                <p className="empty">
                  No positions returned on this page.{" "}
                  <Link href="/markets" className="text-link">
                    Explore markets.
                  </Link>
                </p>
              )}
              <div className="actions">
                <button
                  className="button secondary small"
                  disabled={page === 0}
                  onClick={() => setPage((v) => v - 1)}
                >
                  Previous
                </button>
                <span>Page {page + 1}</span>
                <button
                  className="button secondary small"
                  disabled={
                    (d.positions?.length !== 30 && d.orders?.length !== 30) ||
                    page >= 20
                  }
                  onClick={() => setPage((v) => v + 1)}
                >
                  Next
                </button>
              </div>
            </section>
            <section className="section">
              <h2>Provider orders</h2>
              {d.orders === null ? (
                <p className="error">Orders unavailable.</p>
              ) : d.orders.length ? (
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Order</th>
                        <th>State</th>
                        <th>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {d.orders.map((o, i) => (
                        <tr key={o.orderPubkey ?? o.pubkey ?? i}>
                          <td>{short(o.orderPubkey ?? o.pubkey)}</td>
                          <td>{String(o.status ?? "Unknown")}</td>
                          <td>
                            <button
                              className="button small secondary"
                              disabled={
                                (!o.orderPubkey && !o.pubkey) ||
                                checking !== null
                              }
                              onClick={() => status(o.orderPubkey ?? o.pubkey)}
                            >
                              Check status
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="empty">No orders returned on this page.</p>
              )}
            </section>
          </>
        )}
      </LoadState>
      <section className="section">
        <h2>Edition submissions</h2>
        <p className="muted">
          Submission records are not promises of settlement. Verify against
          provider orders and wallet positions.
        </p>
        <LoadState state={receipts} onRetry={bump}>
          {receipts.data &&
            (receipts.data.receipts.length ? (
              <div className="stack">
                {receipts.data.receipts.map((r) => (
                  <div className="card" key={r.id}>
                    <strong>
                      {r.action.toUpperCase()} · {r.state}
                    </strong>
                    <p className="muted">
                      Chain {r.chainState ?? "unverified"}
                    </p>
                    <p>{JSON.parse(r.quote).title}</p>
                    {r.signature && (
                      <a
                        className="text-link"
                        href={"https://solscan.io/tx/" + r.signature}
                        target="_blank"
                        rel="noreferrer"
                      >
                        View transaction →
                      </a>
                    )}
                    {r.order_key && (
                      <div className="actions">
                        <button
                          className="button small secondary"
                          disabled={checking !== null}
                          onClick={() => status(r.order_key)}
                        >
                          Check order status
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <p className="empty">No Edition order submissions yet.</p>
            ))}
        </LoadState>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        {order && (
          <details open>
            <summary>
              Order {short(order.key)} ·{" "}
              {String(
                order.data.status ?? order.data.data?.status ?? "Unknown",
              )}
            </summary>
            <p>
              Provider status is separate from confirmation of your signed
              transaction.
            </p>
            {(order.data.history ?? order.data.data?.history ?? []).map(
              (entry, index) => (
                <p key={index}>
                  {entry.eventType} · {entry.status}{" "}
                  {entry.signature && (
                    <a
                      className="text-link"
                      href={"https://solscan.io/tx/" + entry.signature}
                      target="_blank"
                      rel="noreferrer"
                    >
                      Solscan →
                    </a>
                  )}
                </p>
              ),
            )}
          </details>
        )}
      </section>
      {trade && (
        <Trade
          request={trade}
          onClose={() => setTrade(null)}
          onSubmitted={bump}
        />
      )}
    </>
  );
}
export default function Page() {
  const w = useWallet();
  return (
    <div className="shell page">
      <PageIntro
        eyebrow="YOUR FINANCIAL RECORD"
        title="Your positions, in view."
        description="Inspect your actual Solana prediction-market positions, pending orders, claims and submissions. A signed message verifies wallet ownership; each financial action requires a separate transaction signature."
      />
      <WalletGate>
        <Portfolio key={w.session?.wallet} />
      </WalletGate>
    </div>
  );
}
