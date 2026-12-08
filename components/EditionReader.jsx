"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { api, cents, date, short, usd } from "../lib/api";
import { useWallet, WalletGate } from "../lib/wallet";
import { LoadState, Odds, useResource } from "./common";
import { Trade } from "./Trade";
import { Thesis } from "./Thesis";

function Comparison({ q, p, participant }) {
  const yes = q.live?.prices?.yes,
    no = q.live?.prices?.no;
  const edge = yes == null || p == null ? null : p / 100 - yes / 1000000;
  return (
    <>
      <div className="metric-grid">
        <div className="metric">
          <span>Your YES call</span>
          <strong>{p == null ? "—" : p + "%"}</strong>
        </div>
        <div className="metric">
          <span>Author's YES call</span>
          <strong>{q.probability}%</strong>
        </div>
        <div className="metric">
          <span>YES ask now</span>
          <strong>{cents(yes)}</strong>
        </div>
        {participant != null && (
          <div className="metric">
            <span>Participant mean YES</span>
            <strong>{participant.toFixed(1)}%</strong>
          </div>
        )}
      </div>
      <p style={{ marginTop: 12 }}>{q.note || "No additional commentary."}</p>
      <Odds market={q.live} />
      {edge !== null && (
        <p className="muted">
          Your YES estimate is {Math.abs(edge * 100).toFixed(1)} percentage
          points {edge >= 0 ? "above" : "below"} the displayed ask. This is a
          comparison, not an expected-return calculation or trade
          recommendation.
        </p>
      )}
      {q.entryPrices && (
        <p className="muted">
          Published YES ask: {cents(q.entryPrices.yes)} ·{" "}
          {q.observedAt
            ? new Date(q.observedAt).toLocaleString()
            : "time unknown"}
        </p>
      )}
    </>
  );
}
export function Reader({
  edition: ed,
  revision = 0,
  refresh,
  showThesis = false,
}) {
  const w = useWallet(),
    [answers, setAnswers] = useState(() => ed.questions.map(() => 50)),
    [touched, setTouched] = useState(() => ed.questions.map(() => false)),
    [revealed, setRevealed] = useState(showThesis),
    [message, setMessage] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [trade, setTrade] = useState(null),
    [saved, setSaved] = useState(false),
    [recorded, setRecorded] = useState(null);
  const leader = useResource(
    ed.preview ? null : "/v1/editions/" + ed.id + "/leaderboard",
    null,
    revision,
  );
  const mine = useResource(
    ed.preview || !w.session ? null : "/v1/editions/" + ed.id + "/mine",
    w.session?.token,
    revision,
  );
  const forecast =
    mine.data?.forecast ??
    (recorded?.wallet === w.session?.wallet ? recorded : null);
  const closed =
    ed.closes <= Date.now() ||
    ed.questions.some(
      (q) =>
        q.resolution?.outcome ||
        q.live?.result ||
        ["closed", "resolved"].includes(q.live?.status),
    );
  const locked = Boolean(forecast) || closed,
    actual = forecast?.answers ?? answers,
    see = revealed || locked;
  const personal =
    forecast?.answers ?? answers.map((p, i) => (touched[i] ? p : null));
  useEffect(() => {
    try {
      setSaved(
        JSON.parse(localStorage.getItem("edition-saved") || "[]").includes(
          ed.id,
        ),
      );
    } catch {}
  }, [ed.id]);
  function toggleSaved() {
    try {
      const old = JSON.parse(localStorage.getItem("edition-saved") || "[]");
      const next = old.includes(ed.id)
        ? old.filter((x) => x !== ed.id)
        : [...old, ed.id];
      localStorage.setItem("edition-saved", JSON.stringify(next));
      setSaved(next.includes(ed.id));
    } catch {
      setMessage("Local storage unavailable.");
    }
  }
  async function share() {
    try {
      const url =
        window.location.origin +
        (ed.preview ? "/preview" : "/edition/" + ed.id);
      if (navigator.share)
        await navigator.share({ title: ed.title, text: ed.deck, url });
      else {
        await navigator.clipboard.writeText(url);
        setMessage("Edition link copied.");
      }
    } catch {
      setMessage("Copy the address from your browser to share.");
    }
  }
  async function record() {
    if (!w.session || busy) return;
    setBusy(true);
    setError("");
    try {
      const result = await api("/v1/editions/" + ed.id + "/forecasts", {
        method: "POST",
        token: w.session.token,
        body: { answers },
      });
      setRecorded(result);
      setMessage("Your forecast was recorded and locked.");
      refresh?.();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="shell page">
      <article className="article">
        <header className="article-head">
          <p className="eyebrow">
            {ed.preview
              ? "ILLUSTRATIVE PREVIEW — NOT A LIVE EDITION"
              : ed.category.toUpperCase() + " / A PUBLISHED EDITION"}
          </p>
          <h1>{ed.title}</h1>
          <p className="lede">{ed.deck}</p>
          <div className="byline">
            <span>
              {ed.preview
                ? "Edition editorial example"
                : "By " + short(ed.owner)}
            </span>
            <span>{ed.preview ? "Example content" : date(ed.created)}</span>
            <span>{ed.questions.length} questions</span>
          </div>
          <div className="actions">
            <button className="button secondary small" onClick={share}>
              Share edition →
            </button>
            {!ed.preview && (
              <button className="button secondary small" onClick={toggleSaved}>
                {saved ? "✓ Following" : "Follow this edition"}
              </button>
            )}
            {refresh && (
              <button className="button secondary small" onClick={refresh}>
                Refresh data
              </button>
            )}
          </div>
          {message && (
            <p role="status" className="notice">
              {message}
            </p>
          )}
        </header>
        <p className="eyebrow">01 / FORM YOUR VIEW</p>
        <h2>Before you see the market, what do you think?</h2>
        <p className="muted">
          Choose a YES probability for each question. Free participation has no
          financial stake or prize. Prices are hidden in this view, not secret.
        </p>
        {ed.dataIncomplete && (
          <p className="notice">
            Some live market data is unavailable. We do not substitute example
            odds for live data.
          </p>
        )}
        <div className="stack">
          {ed.questions.map((q, i) => (
            <section className="card question" key={q.marketId}>
              <span className="article-number">
                {String(i + 1).padStart(2, "0")}
              </span>
              <div>
                <h3>{q.title}</h3>
                {q.eventTitle && q.eventTitle !== q.title && (
                  <p className="market-context">{q.eventTitle}</p>
                )}
                <small>
                  {q.resolution?.status === "conflict"
                    ? "Outcome under review"
                    : q.resolution?.outcome
                      ? "Jupiter outcome: " + q.resolution.outcome.toUpperCase()
                      : (q.live?.status ?? "Live status unavailable")}{" "}
                  · {date(q.closeAt)}
                </small>
                {!see && (
                  <div className="field" style={{ marginTop: 14 }}>
                    <label htmlFor={"prob-" + i}>
                      Your probability of YES{" "}
                      <strong className="probability">{actual[i]}%</strong>
                    </label>
                    <input
                      type="range"
                      min="0"
                      max="100"
                      step="1"
                      id={"prob-" + i}
                      value={actual[i]}
                      disabled={see}
                      onChange={(e) => {
                        setAnswers((a) =>
                          a.map((p, j) =>
                            i === j ? Number(e.target.value) : p,
                          ),
                        );
                        setTouched((a) =>
                          a.map((v, j) => (i === j ? true : v)),
                        );
                      }}
                    />
                    <div className="range-labels">
                      <span>Impossible</span>
                      <button
                        className="pill"
                        disabled={see}
                        onClick={() =>
                          setTouched((a) =>
                            a.map((v, j) => (i === j ? true : v)),
                          )
                        }
                      >
                        {touched[i]
                          ? "✓ Confirmed"
                          : "Confirm " + answers[i] + "%"}
                      </button>
                      <span>Certain</span>
                    </div>
                  </div>
                )}
                {see && (
                  <>
                    <Comparison
                      q={q}
                      p={personal[i]}
                      participant={leader.data?.participantMeans?.[i]}
                    />
                    {!ed.preview && q.live?.tradable && (
                      <div className="actions">
                        <button
                          className="button accent small"
                          disabled={q.live.prices.yes == null}
                          onClick={() =>
                            setTrade({
                              action: "buy",
                              market: q.live,
                              side: "yes",
                            })
                          }
                        >
                          Review YES
                        </button>
                        <button
                          className="button secondary small"
                          disabled={q.live.prices.no == null}
                          onClick={() =>
                            setTrade({
                              action: "buy",
                              market: q.live,
                              side: "no",
                            })
                          }
                        >
                          Review NO
                        </button>
                      </div>
                    )}
                  </>
                )}
                {q.resolution?.outcome && (
                  <p className="muted">
                    Outcome observed {date(q.resolution.observedAt)}.{" "}
                    {q.resolution.resultPubkey && (
                      <a
                        href={
                          "https://solscan.io/account/" +
                          q.resolution.resultPubkey
                        }
                        target="_blank"
                        rel="noreferrer"
                      >
                        View result account →
                      </a>
                    )}
                  </p>
                )}
                <details>
                  <summary>Question and resolution rules</summary>
                  <p className="rules">
                    {q.live?.rules || q.marketRules || "Rules unavailable."}
                  </p>
                  {(q.live?.secondaryRules || q.secondaryRules) && (
                    <p className="rules">
                      {q.live?.secondaryRules || q.secondaryRules}
                    </p>
                  )}
                </details>
              </div>
            </section>
          ))}
        </div>
        {!see && (
          <section className="card" style={{ marginTop: 16 }}>
            <p>
              {touched.filter(Boolean).length} / {answers.length} calls
              confirmed
            </p>
            <div className="actions">
              <button
                className="button accent"
                disabled={!touched.every(Boolean)}
                onClick={() => setRevealed(true)}
              >
                Reveal perspectives
              </button>
            </div>
            <small>
              Revealing alone is private, unranked exploration. Lock your
              answers first for a timestamped record.
            </small>
            {!ed.preview && (
              <div style={{ marginTop: 14 }}>
                <WalletGate reason="Join the free forecast record.">
                  <button
                    className="button secondary"
                    disabled={!touched.every(Boolean) || busy || mine.loading}
                    onClick={record}
                  >
                    {busy ? "Recording…" : "Lock forecast and reveal"}
                  </button>
                </WalletGate>
              </div>
            )}
          </section>
        )}
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        {see && (
          <>
            <section className="section" id="thesis">
              <p className="eyebrow">02 / INSPECT THE THESIS</p>
              <Thesis
                edition={ed}
                answers={personal}
                onTrade={setTrade}
                revision={revision}
              />
            </section>
            <section className="section">
              <p className="eyebrow">03 / THE RECORD</p>
              <h2>How did the calls hold up?</h2>
              {ed.preview ? (
                <p className="notice">
                  This preview has no real outcomes or recorded participants.
                  Publish an edition with actual markets to create a forecast
                  record.
                </p>
              ) : (
                <LoadState state={leader}>
                  {leader.data && (
                    <>
                      <p>
                        {leader.data.resolvedCount} /{" "}
                        {leader.data.totalQuestions} questions resolved.{" "}
                        {leader.data.authorScore == null
                          ? "Author not scored yet."
                          : "Author mean Brier score: " +
                            leader.data.authorScore.toFixed(3)}
                      </p>
                      {leader.data.marketScore != null && (
                        <p>
                          Published market ask benchmark (rounded):{" "}
                          {leader.data.marketScore.toFixed(3)}
                        </p>
                      )}
                      <p className="muted">
                        Lower Brier scores indicate better probability
                        forecasts. Scores are provisional while questions remain
                        open.
                      </p>
                      {forecast && (
                        <p role="status">
                          Your forecast locked{" "}
                          {new Date(forecast.created).toLocaleString()}.
                        </p>
                      )}
                      {leader.data.participantCount >
                        leader.data.entries.length && (
                        <p className="muted">
                          Comparisons use the first {leader.data.entries.length}{" "}
                          of {leader.data.participantCount} participants.
                        </p>
                      )}
                      {leader.data.entries.length ? (
                        <div className="table-wrap">
                          <table>
                            <thead>
                              <tr>
                                <th>Wallet</th>
                                <th>Locked</th>
                                <th>Brier score</th>
                              </tr>
                            </thead>
                            <tbody>
                              {leader.data.entries.map((e) => (
                                <tr key={e.wallet}>
                                  <td>{short(e.wallet)}</td>
                                  <td>{date(e.created)}</td>
                                  <td>
                                    {e.score == null
                                      ? "Awaiting results"
                                      : e.score.toFixed(3)}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      ) : (
                        <p className="empty">
                          No verified forecasts recorded yet.
                        </p>
                      )}
                    </>
                  )}
                </LoadState>
              )}
            </section>
          </>
        )}
        {ed.sources?.length > 0 && (
          <section className="section">
            <h2>Read the sources.</h2>
            {ed.sources.map((s, i) => (
              <p key={i}>
                <a
                  className="text-link"
                  href={s.url}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {s.label} →
                </a>
              </p>
            ))}
            <small>Independent author links are not endorsed by Edition.</small>
          </section>
        )}
        <div className="actions">
          <Link className="button secondary" href="/markets">
            Browse markets
          </Link>
          <Link className="button" href="/publish">
            Write your own edition
          </Link>
        </div>
      </article>
      {trade && (
        <Trade
          request={trade}
          onClose={() => setTrade(null)}
          onSubmitted={refresh}
        />
      )}
    </div>
  );
}
export function EditionReader({ id, snapshot, showThesis = false }) {
  const [revision, setRevision] = useState(0);
  const state = useResource("/v1/editions/" + id, null, revision);
  const [last, setLast] = useState(snapshot);
  useEffect(() => {
    if (state.data) setLast(state.data);
  }, [state.data]);
  const refresh = () => setRevision((v) => v + 1);
  if (last?.id === id)
    return (
      <>
        <Reader
          key={id}
          edition={state.data ?? last}
          revision={revision}
          refresh={refresh}
          showThesis={showThesis}
        />
        {state.loading && (
          <p className="muted shell" role="status">
            Refreshing market data…
          </p>
        )}
        {state.error && (
          <p className="error shell" role="alert">
            Live data unavailable. {state.error}
          </p>
        )}
      </>
    );
  return (
    <div className="shell page">
      <LoadState state={state} onRetry={refresh}>
        {state.data && (
          <Reader
            key={id}
            edition={state.data}
            revision={revision}
            refresh={refresh}
            showThesis={showThesis}
          />
        )}
      </LoadState>
    </div>
  );
}
