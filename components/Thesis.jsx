"use client";
import { useEffect, useRef, useState } from "react";
import { api, cents, usd } from "../lib/api";
import { allocate, scenarioTable, usdToMicros } from "../worker/domain.mjs";
import { useWallet, WalletGate } from "../lib/wallet";
import { LoadState, useResource } from "./common";

function SavedPerformance({ edition, token, revision }) {
  const state = useResource(
    "/v1/theses/" + edition.id + "/performance",
    token,
    revision,
  );
  const orders = state.data?.orders ?? [];
  const fills = orders.filter((order) => order.fill.state === "confirmed_fill");
  const notional = fills.reduce((sum, order) => sum + order.fill.notional, 0);
  const fees = fills.reduce((sum, order) => sum + order.fill.fee, 0);
  const ledger = state.data?.ledger ?? [];
  return (
    <div className="stack">
      <h3>Linked buy history</h3>
      <LoadState state={state}>
        {orders.length === 0 ? (
          <p className="empty">No orders submitted from this saved thesis.</p>
        ) : (
          <>
            <dl className="performance-totals">
              <div>
                <dt>Verified fill notional</dt>
                <dd>{fills.length ? usd(notional) : "—"}</dd>
              </div>
              <div>
                <dt>Verified provider fees</dt>
                <dd>{fills.length ? usd(fees) : "—"}</dd>
              </div>
              <div>
                <dt>Verified cash outlay</dt>
                <dd>{fills.length ? usd(notional + fees) : "—"}</dd>
              </div>
            </dl>
            {state.data?.incomplete && (
              <p className="notice">
                Some orders still need reconciliation. Totals cover verified
                fill records only.
              </p>
            )}
            <ul className="receipt-list">
              {orders.map((order) => (
                <li key={order.id}>
                  <strong>
                    {edition.questions.find(
                      (question) => question.marketId === order.marketId,
                    )?.title ?? order.marketId}
                  </strong>
                  <span>
                    Plan v{order.version} · chain{" "}
                    {order.chainState.replaceAll("_", " ")} ·{" "}
                    {order.fill.state.replaceAll("_", " ")}
                  </span>
                  {order.fill.partial === true && <span>Partially filled</span>}
                  {(order.fill.signature ?? order.signature) && (
                    <a
                      href={
                        "https://solscan.io/tx/" +
                        (order.fill.signature ?? order.signature)
                      }
                      target="_blank"
                      rel="noreferrer"
                    >
                      View on Solscan →
                    </a>
                  )}
                </li>
              ))}
            </ul>
            {ledger.length > 0 && (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Position</th>
                      <th>Valuation</th>
                      <th>Unrealized</th>
                      <th>Realized</th>
                    </tr>
                  </thead>
                  <tbody>
                    {ledger.map((entry) => (
                      <tr key={entry.positionPubkey}>
                        <td>
                          {edition.questions.find(
                            (question) => question.marketId === entry.marketId,
                          )?.title ?? entry.marketId}{" "}
                          · {entry.isYes ? "YES" : "NO"}
                        </td>
                        <td>
                          {entry.state === "closed"
                            ? usd(entry.proceeds) + " received"
                            : entry.state === "open"
                              ? usd(entry.value) + " indicative"
                              : entry.state === "mixed_position"
                                ? "Mixed with other orders"
                                : "Reconciliation pending"}
                        </td>
                        <td>
                          {entry.unrealized == null
                            ? "—"
                            : usd(entry.unrealized)}
                        </td>
                        <td>
                          {entry.realized == null ? "—" : usd(entry.realized)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <p className="muted">
              Valuations use Jupiter’s current position value. Realized P&L
              requires a fully reconciled exit or settlement. Solana transaction
              fees are excluded.
            </p>
          </>
        )}
      </LoadState>
    </div>
  );
}

export function Thesis({ edition, answers, onTrade, revision = 0 }) {
  const wallet = useWallet();
  const token = wallet.session?.token;
  const [reload, setReload] = useState(0);
  const guestDraft = useRef(null);
  const path = !edition.preview && token ? "/v1/theses/" + edition.id : null;
  const saved = useResource(path, token, reload);
  if (path && (saved.loading || saved.error)) {
    return (
      <section className="card stack">
        <h2>Thesis Lab</h2>
        <LoadState state={saved} onRetry={() => setReload((v) => v + 1)} />
      </section>
    );
  }
  return (
    <ThesisForm
      key={JSON.stringify([edition.id, wallet.session?.wallet, reload])}
      edition={edition}
      answers={answers}
      token={token}
      initial={saved.data?.thesis}
      guestDraft={guestDraft}
      onTrade={onTrade}
      reload={() => setReload((v) => v + 1)}
      revision={revision}
    />
  );
}

function ThesisForm({
  edition,
  answers,
  token,
  initial,
  guestDraft,
  onTrade,
  reload,
  revision,
}) {
  const [budget, setBudget] = useState(
    initial
      ? String(initial.budgetMicros / 1e6)
      : (guestDraft.current?.budget ?? "50"),
  );
  const [plan, setPlan] = useState(() =>
    (initial?.legs ?? guestDraft.current?.plan ?? edition.questions).map(
      ({ side, weight }) => ({ side, weight }),
    ),
  );
  const [probabilities, setProbabilities] = useState(() =>
    edition.questions.map(
      (_, i) =>
        initial?.legs[i]?.probability ??
        guestDraft.current?.probabilities[i] ??
        answers[i] ??
        "",
    ),
  );
  const [saved, setSaved] = useState(initial);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState(null);
  const [show, setShow] = useState(false);
  useEffect(() => {
    if (!token) guestDraft.current = { budget, plan, probabilities };
  }, [budget, plan, probabilities, guestDraft, token]);
  const total = plan.reduce((sum, leg) => sum + leg.weight, 0);
  const legs = edition.questions.map((question, i) => ({
    question,
    ...plan[i],
    price: question.live?.prices?.[plan[i].side] ?? null,
  }));
  let amounts = [],
    model = null,
    budgetMicros = null;
  try {
    const parsed = usdToMicros(budget);
    if (parsed > 0) {
      amounts = allocate(parsed, plan);
      budgetMicros = parsed;
      model = scenarioTable(
        legs.map((leg, i) => ({
          side: leg.side,
          amount: amounts[i],
          price: leg.price,
        })),
      );
    }
  } catch {}
  const dirty =
    !saved ||
    saved.budgetMicros !== budgetMicros ||
    plan.some(
      (leg, i) =>
        leg.side !== saved.legs[i]?.side ||
        leg.weight !== saved.legs[i]?.weight ||
        probabilities[i] !== saved.legs[i]?.probability,
    );
  const valid =
    Boolean(budgetMicros) &&
    probabilities.every(
      (probability) =>
        Number.isInteger(probability) && probability >= 0 && probability <= 100,
    );
  function update(i, patch) {
    setPlan((previous) =>
      previous.map((leg, j) => (i === j ? { ...leg, ...patch } : leg)),
    );
  }

  async function save() {
    if (saving || !valid) return;
    setSaving(true);
    setError(null);
    setNotice("");
    try {
      const result = await api("/v1/theses/" + edition.id, {
        method: "POST",
        token,
        body: {
          version: saved?.version ?? 0,
          budgetMicros,
          legs: edition.questions.map((question, i) => ({
            marketId: question.marketId,
            ...plan[i],
            probability: probabilities[i],
          })),
        },
      });
      setSaved(result.thesis);
      setNotice("Thesis saved to your wallet.");
    } catch (failure) {
      setError(failure);
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="card stack">
      <div>
        <p className="eyebrow">THE THESIS LAB</p>
        <h2>Turn an outlook into a plan.</h2>
        <p>
          Set a budget, pick a side for each question, and see what happens when
          the outcomes move together.
        </p>
      </div>
      <div>
        <label htmlFor="thesis-budget">
          Scenario budget in USD (up to $1,000)
        </label>
        <input
          id="thesis-budget"
          value={budget}
          inputMode="decimal"
          onChange={(event) => setBudget(event.target.value)}
        />
      </div>
      {legs.map((leg, i) => {
        const probability = probabilities[i];
        const sided =
          probability === ""
            ? null
            : leg.side === "yes"
              ? probability
              : 100 - probability;
        const gap =
          sided == null || leg.price == null ? null : sided - leg.price / 10000;
        return (
          <div key={leg.question.marketId} className="thesis-leg">
            <strong>{leg.question.title}</strong>
            {leg.question.eventTitle &&
              leg.question.eventTitle !== leg.question.title && (
                <p className="market-context">{leg.question.eventTitle}</p>
              )}
            <div className="thesis-controls">
              <div>
                <label htmlFor={"side-" + i}>Side</label>
                <select
                  id={"side-" + i}
                  value={leg.side}
                  onChange={(event) => update(i, { side: event.target.value })}
                >
                  <option value="yes">YES</option>
                  <option value="no">NO</option>
                </select>
              </div>
              <div>
                <label htmlFor={"weight-" + i}>Weight %</label>
                <input
                  id={"weight-" + i}
                  type="number"
                  min="1"
                  max="100"
                  value={leg.weight || ""}
                  onChange={(event) =>
                    update(i, { weight: Number(event.target.value) })
                  }
                />
              </div>
              <div>
                <label htmlFor={"belief-" + i}>Your YES %</label>
                <input
                  id={"belief-" + i}
                  type="number"
                  min="0"
                  max="100"
                  value={probability}
                  onChange={(event) =>
                    setProbabilities((values) =>
                      values.map((value, j) =>
                        j === i
                          ? event.target.value === ""
                            ? ""
                            : Number(event.target.value)
                          : value,
                      ),
                    )
                  }
                />
              </div>
            </div>
            <div className="odds">
              <small>
                {leg.side.toUpperCase()} ask {cents(leg.price)}
                {gap != null && Number.isFinite(gap)
                  ? " · conviction gap " +
                    (gap >= 0 ? "+" : "") +
                    gap.toFixed(1) +
                    " pp"
                  : ""}
              </small>
              <strong>{amounts.length ? usd(amounts[i]) : "—"}</strong>
            </div>
            {!edition.preview && (
              <button
                className="button secondary small"
                disabled={
                  !amounts.length ||
                  amounts[i] < 5_000_000 ||
                  amounts[i] > 100_000_000 ||
                  !leg.question.live?.tradable ||
                  leg.price === null
                }
                onClick={() =>
                  onTrade({
                    action: "buy",
                    market: leg.question.live,
                    side: leg.side,
                    amount: String(amounts[i] / 1e6),
                    probability: sided,
                    thesis:
                      !dirty && saved
                        ? { editionId: edition.id, version: saved.version }
                        : undefined,
                  })
                }
              >
                {!dirty && saved ? "Review linked order" : "Review order"} →
              </button>
            )}
          </div>
        );
      })}
      <p className={total === 100 ? "muted" : "error"}>
        Total weight {total}% of 100%. Ask comparisons and scenarios exclude
        fees, slippage, and available depth.
      </p>
      {model ? (
        <>
          <div className="metric-grid">
            <div className="metric">
              <span>Budget at risk</span>
              <strong>{usd(model.cost)}</strong>
            </div>
            <div className="metric">
              <span>Worst combination</span>
              <strong className="negative">{usd(model.min)}</strong>
            </div>
            <div className="metric">
              <span>Best combination</span>
              <strong className="positive">{usd(model.max)}</strong>
            </div>
          </div>
          <button
            className="button secondary"
            onClick={() => setShow((value) => !value)}
          >
            {show ? "Hide" : "Explore"} {model.rows.length} outcome combinations
          </button>
          {show && (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    {legs.map((_, i) => (
                      <th key={i}>Q{i + 1}</th>
                    ))}
                    <th>Payout</th>
                    <th>Net</th>
                  </tr>
                </thead>
                <tbody>
                  {model.rows.map((row, i) => (
                    <tr key={i}>
                      {row.outcomes.map((outcome, j) => (
                        <td key={j}>{outcome}</td>
                      ))}
                      <td>{usd(row.payout)}</td>
                      <td className={row.pnl < 0 ? "negative" : "positive"}>
                        {usd(row.pnl)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      ) : (
        <p className="notice">
          Enter a valid budget and weights. Combined scenarios require an ask
          price for every leg.
        </p>
      )}
      <small>
        Combinations may be mutually exclusive. Each order has a separate
        approval and can fill independently.
      </small>
      {!edition.preview && (
        <WalletGate reason="Verify your wallet to save your thesis.">
          <div className="actions">
            <button
              className="button accent"
              type="button"
              disabled={!dirty || !valid || saving}
              onClick={save}
            >
              {saving ? "Saving…" : "Save thesis"}
            </button>
            {saved && (
              <span className="muted">
                Saved v{saved.version} ·{" "}
                {new Date(saved.updated).toLocaleDateString()}
              </span>
            )}
          </div>
          {notice && <p role="status">{notice}</p>}
          {error && (
            <p role="alert" className="error">
              {error.message}{" "}
              {error.code === "thesis_conflict" && (
                <button className="pill" onClick={reload}>
                  Reload saved thesis
                </button>
              )}
            </p>
          )}
          {saved && (
            <SavedPerformance
              edition={edition}
              token={token}
              revision={revision}
            />
          )}
        </WalletGate>
      )}
    </section>
  );
}
