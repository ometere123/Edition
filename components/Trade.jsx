"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { api, usd, cents } from "../lib/api";
import { useWallet, WalletGate } from "../lib/wallet";
import { requestBuyQuote } from "../lib/jupiter-client";
import { useResource } from "./common";
import { Dialog } from "./Dialog";
import { usdToMicros } from "../worker/domain.mjs";
import { feeAdjustedBreakeven } from "../worker/theses.mjs";

export function Trade({ request, onClose, onSubmitted }) {
  const wallet = useWallet();
  const status = useResource("/v1/status", wallet.session?.token);
  const [amount, setAmount] = useState(String(request.amount ?? "5"));
  const [ticket, setTicket] = useState(null),
    [receipt, setReceipt] = useState(null);
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [accepted, setAccepted] = useState(false);
  // What Jupiter itself answered to the browser. Kept apart from the Worker's
  // later review, so it stays visible if simulation or validation then fails.
  const [call, setCall] = useState(null),
    [diag, setDiag] = useState(null);
  const [orderStatus, setOrderStatus] = useState(null),
    [remaining, setRemaining] = useState(0);
  const lock = useRef(false);
  const buy = request.action === "buy";
  const activeTicket =
    ticket?.wallet === wallet.session?.wallet ? ticket : null;
  const quote = activeTicket?.summary;
  const quoteOnly = activeTicket?.quoteOnly || status.data?.canQuote;
  const inspection = quote?.inspection;

  useEffect(() => {
    if (!ticket) return;
    const tick = () =>
      setRemaining(
        Math.max(0, Math.ceil((ticket.expires - Date.now()) / 1000)),
      );
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [ticket]);

  async function prepare() {
    if (lock.current || !wallet.session) return;
    lock.current = true;
    setBusy(true);
    setError("");
    setAccepted(false);
    setCall(null);
    setDiag(null);
    try {
      const body = buy
        ? {
            action: "buy",
            marketId: request.market.id,
            isYes: request.side === "yes",
            depositAmount: usdToMicros(amount),
            ...(request.thesis
              ? {
                  thesisEdition: request.thesis.editionId,
                  thesisVersion: request.thesis.version,
                }
              : {}),
          }
        : { action: request.action, positionPubkey: request.position.pubkey };
      if (buy && status.data?.clientQuotes) {
        let direct;
        try {
          direct = await requestBuyQuote({
            owner: wallet.session.wallet,
            marketId: body.marketId,
            isYes: body.isYes,
            depositAmount: body.depositAmount,
          });
        } catch (failure) {
          setCall({
            status: failure.status ?? null,
            code: failure.code ?? "unreachable",
            requestId: failure.requestId ?? null,
          });
          throw failure;
        }
        setCall({ status: direct.status, code: "ok", requestId: direct.requestId });
        body.providerQuote = direct.quote;
        body.providerRequestId = direct.requestId;
      }
      const review = await api("/v1/trade/prepare", {
        method: "POST",
        token: wallet.session.token,
        body,
      });
      setTicket({ ...review, wallet: wallet.session.wallet });
      setDiag(review.evidence?.diagnostic ?? null);
    } catch (failure) {
      setDiag(failure.details?.diagnostic ?? null);
      setError(
        failure.requestId
          ? failure.message + " (Jupiter request " + failure.requestId + ")"
          : failure.message,
      );
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  async function execute() {
    if (
      lock.current ||
      !activeTicket ||
      quoteOnly ||
      !accepted ||
      !wallet.session
    )
      return;
    if (activeTicket.expires <= Date.now()) {
      setTicket(null);
      setError("Review expired. Request a fresh quote.");
      return;
    }
    lock.current = true;
    setBusy(true);
    setError("");
    let signed;
    try {
      signed = await wallet.signTransaction(activeTicket.transaction);
      setReceipt(
        await api("/v1/trade/execute", {
          method: "POST",
          token: wallet.session.token,
          body: {
            ticket: activeTicket.ticket,
            signedTransaction: signed,
            accepted: true,
          },
        }),
      );
      setTicket(null);
      onSubmitted?.();
    } catch (failure) {
      setError(failure.message || "Wallet signature declined.");
      if (
        signed &&
        (!failure.status ||
          failure.code === "submission_unknown" ||
          failure.status >= 500)
      ) {
        setTicket(null);
        setReceipt({ state: "unknown", orderKey: activeTicket.orderKey });
        onSubmitted?.();
      } else if (failure.status === 409) {
        setTicket(null);
      }
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  async function checkOrder() {
    if (!receipt?.orderKey || !wallet.session) return;
    setBusy(true);
    setError("");
    try {
      setOrderStatus(
        await api("/v1/order/" + receipt.orderKey, {
          token: wallet.session.token,
        }),
      );
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }

  const breakeven = buy && quote ? feeAdjustedBreakeven(quote) : null;
  const gap =
    breakeven != null && request.probability != null
      ? request.probability - breakeven * 100
      : null;
  return (
    <Dialog
      labelledBy="trade-title"
      close="Close trade"
      onClose={onClose}
      locked={busy}
    >
      <p className="eyebrow">Solana mainnet · Jupiter Prediction</p>
      <h2 id="trade-title">
        {buy
          ? "Review " + request.side.toUpperCase() + " purchase"
          : request.action === "claim"
            ? "Claim payout"
            : "Sell full position"}
      </h2>
      <p>
        {buy
          ? request.market.title
          : request.position.marketMetadata?.title || request.position.marketId}
      </p>
      {buy && request.thesis && (
        <p className="muted">
          Linked to your saved thesis v{request.thesis.version}.
        </p>
      )}
      {receipt ? (
        <div className="notice stack">
          <strong>
            {receipt.state === "submitted"
              ? "Transaction submitted"
              : "Submission outcome unknown"}
          </strong>
          <p>
            Check your portfolio for chain confirmation and the provider’s order
            status before placing another order.
          </p>
          {receipt.signature && (
            <a
              target="_blank"
              rel="noreferrer"
              href={"https://solscan.io/tx/" + receipt.signature}
            >
              View on Solscan →
            </a>
          )}
          {receipt.orderKey && (
            <button
              className="button secondary"
              onClick={checkOrder}
              disabled={busy}
            >
              Refresh order status
            </button>
          )}
          {orderStatus && (
            <p>
              Provider order status:{" "}
              <strong>
                {String(
                  orderStatus.status ??
                    orderStatus.data?.status ??
                    "Unavailable",
                )}
              </strong>
            </p>
          )}
          <Link className="button" href="/portfolio" onClick={onClose}>
            Open portfolio
          </Link>
        </div>
      ) : status.loading ? (
        <p role="status">Checking trading availability…</p>
      ) : status.data?.requiresTestWallet ? (
        <WalletGate reason="Verify the wallet approved for this mainnet acceptance test." />
      ) : !status.data?.canTrade && !status.data?.canQuote ? (
        <div className="notice">
          <strong>Trading is currently unavailable.</strong>
          <p>
            {status.error ||
              "You can still compare prices, forecast for free, and save a thesis."}
          </p>
        </div>
      ) : (
        <WalletGate reason="Connect and verify a mainnet wallet.">
          {!activeTicket ? (
            <div className="stack">
              {buy && (
                <div>
                  <label htmlFor="amount">USDC budget ($5–$100)</label>
                  <input
                    id="amount"
                    inputMode="decimal"
                    value={amount}
                    onChange={(event) => setAmount(event.target.value)}
                  />
                </div>
              )}
              <button
                className="button accent"
                disabled={busy}
                onClick={prepare}
              >
                {busy ? "Preparing…" : "Request live quote"}
              </button>
            </div>
          ) : (
            <div className="stack">
              <dl className="performance-totals">
                {buy && (
                  <div>
                    <dt>Maximum budget</dt>
                    <dd>{usd(quote.depositAmount)}</dd>
                  </div>
                )}
                <div>
                  <dt>Estimated provider fees</dt>
                  <dd>{usd(quote.fee)}</dd>
                </div>
                <div>
                  <dt>Quoted contracts</dt>
                  <dd>{quote.contracts ?? "Unavailable"}</dd>
                </div>
              </dl>
              {buy ? (
                <p>
                  Quoted cost {usd(quote.cost)} · protected buy ceiling{" "}
                  {cents(quote.maxPrice)} · winning payout {usd(quote.payout)}
                </p>
              ) : request.action === "claim" ? (
                <p>Quoted payout {usd(quote.payout)}</p>
              ) : (
                <p>
                  Indicative position value {usd(quote.estimatedValue)} ·
                  protected sale floor {cents(quote.minPrice)}
                </p>
              )}
              {buy && quote.averagePrice != null && (
                <p>Estimated average price {cents(quote.averagePrice)}.</p>
              )}
              {inspection && (
                <details>
                  <summary>Transaction and settlement details</summary>
                  <dl className="receipt-list">
                    <dt>Jupiter instruction</dt>
                    <dd className="rules">
                      {inspection.instruction} · {inspection.program}
                    </dd>
                    <dt>Wallet fee payer</dt>
                    <dd className="rules">{inspection.feePayer}</dd>
                    <dt>Network fee / total simulated SOL debit</dt>
                    <dd>
                      {inspection.networkFeeLamports} /{" "}
                      {inspection.simulatedSolDebitLamports} lamports
                    </dd>
                    {buy && (
                      <>
                        <dt>Simulated USDC spend</dt>
                        <dd>{usd(inspection.simulatedUsdcSpendMicros)}</dd>
                      </>
                    )}
                    <dt>
                      {buy ? "Order escrow" : "Wallet settlement account"}
                    </dt>
                    <dd className="rules">{inspection.destination}</dd>
                    <dt>Settlement account owner and mint</dt>
                    <dd className="rules">
                      {inspection.destinationOwner} ·{" "}
                      {inspection.settlementMint}
                    </dd>
                  </dl>
                  {inspection.settlesLater && (
                    <p>
                      The keeper settles sale proceeds after a fill. The quote
                      identifies the wallet token account.
                    </p>
                  )}
                </details>
              )}
              {quoteOnly && (
                <p className="notice">
                  Unsigned review only. Submission is disabled.
                  {quote.providerRequestId && (
                    <>
                      {" "}
                      Jupiter request ID{" "}
                      <code className="rules">{quote.providerRequestId}</code>
                    </>
                  )}
                </p>
              )}
              {breakeven != null && (
                <p>
                  Fee-adjusted breakeven {(breakeven * 100).toFixed(2)}%
                  {gap != null
                    ? " · conviction gap " +
                      (gap >= 0 ? "+" : "") +
                      gap.toFixed(2) +
                      " pp"
                    : ""}
                  . Uses the quoted cost and provider fees. Solana fees are
                  additional.
                </p>
              )}
              <p className="notice">
                Orders may fill partially or fail. A purchase can lose the full
                amount. Review the resolution rules and your wallet’s
                transaction preview.
              </p>
              {!quoteOnly && (
                <label className="trade-accept">
                  <input
                    type="checkbox"
                    checked={accepted}
                    onChange={(event) => setAccepted(event.target.checked)}
                  />{" "}
                  I am eligible to trade and authorize this specific
                  transaction.
                </label>
              )}
              <p>
                {remaining
                  ? "Quote expires in " + remaining + " seconds."
                  : "Quote expired."}
              </p>
              <div className="actions">
                {!quoteOnly && (
                  <button
                    className="button accent"
                    disabled={!accepted || !remaining || busy}
                    onClick={execute}
                  >
                    {busy ? "Waiting for wallet…" : "Sign and submit"}
                  </button>
                )}
                <button
                  className="button secondary"
                  disabled={busy}
                  onClick={() => setTicket(null)}
                >
                  {remaining ? "Discard quote" : "Request a new review"}
                </button>
              </div>
            </div>
          )}
        </WalletGate>
      )}
      {call && (
        <p className="notice">
          Jupiter responded {call.status ? "HTTP " + call.status : "with no status"}
          {call.code !== "ok" ? " (" + call.code + ")" : ""}
          {call.requestId && (
            <>
              {" "}
              · request ID <code className="rules">{call.requestId}</code>
            </>
          )}
        </p>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {diag && (status.data?.canQuote || activeTicket?.quoteOnly) && (
        <details>
          <summary>Owner diagnostic (no transaction included)</summary>
          <button
            className="button secondary"
            onClick={() =>
              navigator.clipboard?.writeText(JSON.stringify(diag, null, 2))
            }
          >
            Copy diagnostic JSON
          </button>
          <pre className="rules">{JSON.stringify(diag, null, 2)}</pre>
        </details>
      )}
    </Dialog>
  );
}
