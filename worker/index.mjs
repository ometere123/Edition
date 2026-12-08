import {
  fail,
  asText,
  marketId,
  address,
  micros,
  openMarket,
  safeUrl,
  validateThesis,
  brier,
  from64,
  encode58,
  wireTransaction,
  checkSignedTransaction,
  verifyEd25519,
  allowedTrade,
} from "./domain.mjs";

import {
  bindContextSchema,
  bindIdentity,
  bindInstruction,
  checkContext,
  checkEconomics,
  checkExpiry,
  checkSettlement,
  diagnostic,
  providerRequestId,
} from "./quote-evidence.mjs";
import {
  categories,
  discover,
  getMarket,
  marketIdentityHash,
  publicationMarket,
  publicWalletRead,
  upstream,
} from "./jupiter.mjs";
import {
  fromThesisRow,
  linkedFill,
  reconcilePositions,
  thesisDraft,
} from "./theses.mjs";
import {
  inspectTradeTransaction,
  TOKEN_PROGRAM,
  USDC_MINT as USDC,
} from "./trade-review.mjs";

const MAINNET_GENESIS = "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d";
const PUBLIC_MAINNET_RPC = "https://api.mainnet-beta.solana.com";
let rpcNetworkCheck;
const encoder = new TextEncoder();
const json = (v, status = 200) =>
  Response.json(v, {
    status,
    headers: {
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
const db = (env, sql, ...args) => env.DB.prepare(sql).bind(...args);
const first = (env, sql, ...args) => db(env, sql, ...args).first();
const all = async (env, sql, ...args) =>
  (await db(env, sql, ...args).all()).results || [];
const run = (env, sql, ...args) => db(env, sql, ...args).run();
const now = () => Date.now();
const random = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(32)), (x) =>
    x.toString(16).padStart(2, "0"),
  ).join("");
const hash = async (s) =>
  Array.from(
    new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(s))),
    (x) => x.toString(16).padStart(2, "0"),
  ).join("");
const changes = (r) => r.meta?.changes ?? 0;
const contractsMicroValue = (quote) => micros(quote.order?.contractsMicro, { min: 1 });
function validId(s) {
  if (typeof s !== "string" || !/^[a-f0-9]{32}$/.test(s))
    fail("Invalid identifier.");
  return s;
}
function country(req) {
  return req.cf?.country || "XX";
}
function tradeAvailable(req, env) {
  return (
    env.TRADING_QUOTE_ONLY !== "true" &&
    Boolean(env.JUPITER_API_KEY) &&
    allowedTrade(env.TRADING_ENABLED, env.ALLOWED_TRADE_COUNTRIES, country(req))
  );
}
function quoteOnlyAvailable(req, env) {
  return (
    env.TRADING_QUOTE_ONLY === "true" &&
    Boolean(env.TRADE_TEST_WALLET) &&
    Boolean(env.JUPITER_API_KEY) &&
    allowedTrade("true", env.ALLOWED_TRADE_COUNTRIES, country(req))
  );
}
function requireTrade(req, env) {
  if (!tradeAvailable(req, env))
    fail(
      "Mainnet trading is not enabled for this location. Browse and forecast for free.",
      403,
      "trading_unavailable",
    );
}
function requireTradeWallet(env, wallet) {
  if (env.TRADE_TEST_WALLET && wallet !== env.TRADE_TEST_WALLET)
    fail(
      "This wallet is outside of the approved mainnet acceptance test.",
      403,
      "trading_unavailable",
    );
}
async function body(req) {
  if (
    req.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !==
    "application/json"
  )
    fail("JSON required.", 415);
  if (Number(req.headers.get("content-length")) > 32000)
    fail("Request too large.", 413);
  const reader = req.body?.getReader();
  if (!reader) fail("JSON required.", 400);
  const decoder = new TextDecoder();
  let t = "",
    size = 0;
  while (true) {
    const chunk = await reader.read();
    if (chunk.done) break;
    size += chunk.value.byteLength;
    if (size > 32000) {
      await reader.cancel();
      fail("Request too large.", 413);
    }
    t += decoder.decode(chunk.value, { stream: true });
  }
  t += decoder.decode();
  let j;
  try {
    j = JSON.parse(t);
  } catch {
    fail("Invalid JSON.");
  }
  if (!j || typeof j !== "object" || Array.isArray(j))
    fail("JSON object required.");
  return j;
}
async function throttle(req, env, kind, max) {
  const ip = req.headers.get("CF-Connecting-IP") || "unknown";
  const bucket = Math.floor(now() / 60000);
  const key = await hash(kind + "|" + ip + "|" + bucket);
  const r = await first(
    env,
    "INSERT INTO rate_windows(k,hits,expires) VALUES(?,1,?) ON CONFLICT(k) DO UPDATE SET hits=hits+1 RETURNING hits",
    key,
    now() + 120000,
  );
  if (!r || r.hits > max)
    fail("Too many requests. Try again shortly.", 429, "rate_limit");
}
async function user(req, env) {
  const t = req.headers
    .get("Authorization")
    ?.match(/^Bearer ([a-f0-9]{64})$/)?.[1];
  if (!t) fail("Connect and authenticate your wallet.", 401, "auth_required");
  const row = await first(
    env,
    "SELECT wallet FROM sessions WHERE token_hash=? AND expires>?",
    await hash(t),
    now(),
  );
  if (!row)
    fail("Wallet session expired. Sign in again.", 401, "session_expired");
  return row.wallet;
}
function publicEdition(row) {
  return {
    id: row.id,
    owner: row.owner,
    title: row.title,
    deck: row.deck,
    category: row.category,
    questions: JSON.parse(row.questions),
    sources: JSON.parse(row.sources),
    created: row.created,
    closes: row.closes,
  };
}
async function edition(env, id) {
  const row = await first(
    env,
    "SELECT * FROM editions WHERE id=? AND hidden=0",
    validId(id),
  );
  if (!row) fail("Edition not found.", 404);
  return publicEdition(row);
}
async function enrich(env, ed, ctx) {
  const marketIds = ed.questions.map((q) => q.marketId);
  const [settled, stored] = await Promise.all([
    Promise.allSettled(marketIds.map((id) => getMarket(env, id, ctx))),
    all(
      env,
      "SELECT * FROM market_resolutions WHERE market_id IN (" +
        marketIds.map(() => "?").join(",") +
        ")",
      ...marketIds,
    ),
  ]);
  const records = new Map(stored.map((row) => [row.market_id, row]));
  const updates = [];
  const questions = ed.questions.map((question, i) => {
    const live = settled[i].status === "fulfilled" ? settled[i].value : null;
    const previous = records.get(question.marketId);
    const report =
      ["closed", "resolved"].includes(live?.status) && live.result
        ? live
        : null;
    const conflict = Boolean(
      previous?.conflict ||
      (report && previous && previous.outcome !== report.result),
    );
    if (
      report &&
      (!previous ||
        (conflict && !previous.conflict) ||
        (report.resultPubkey && !previous.result_pubkey))
    ) {
      updates.push(
        db(
          env,
          `INSERT INTO market_resolutions(market_id,outcome,observed,result_pubkey) VALUES(?,?,?,?)
        ON CONFLICT(market_id) DO UPDATE SET conflict=CASE WHEN outcome<>excluded.outcome THEN 1 ELSE conflict END,
        result_pubkey=CASE WHEN outcome=excluded.outcome THEN coalesce(result_pubkey,excluded.result_pubkey) ELSE result_pubkey END`,
          question.marketId,
          report.result,
          report.fetchedAt,
          report.resultPubkey,
        ),
      );
    }
    const resolution = conflict
      ? { status: "conflict" }
      : report || previous
        ? {
            status: "reported",
            outcome: report?.result ?? previous.outcome,
            observedAt: previous?.observed ?? report.fetchedAt,
            resultPubkey:
              report?.resultPubkey ?? previous?.result_pubkey ?? null,
          }
        : null;
    return { ...question, live, resolution };
  });
  if (updates.length) ctx.waitUntil(env.DB.batch(updates).catch(() => {}));
  return {
    ...ed,
    questions,
    dataIncomplete: settled.some((r) => r.status === "rejected"),
  };
}
async function publish(req, env, ctx) {
  const wallet = await user(req, env),
    b = await body(req);
  const title = asText(b.title, 100, 5),
    deck = asText(b.deck, 1600, 20);
  const category = asText(b.category, 24);
  if (!categories.includes(category) || category === "all")
    fail("Choose a category.");
  const legs = validateThesis(b.questions);
  if (!Array.isArray(b.sources) || b.sources.length > 5)
    fail("Up to five sources.");
  const sources = b.sources.map((s) => {
    const href = safeUrl(asText(s.url, 1000));
    if (!href) fail("Sources must be HTTPS links.");
    return { url: href, label: asText(s.label, 100) };
  });
  const questions = [];
  for (const leg of legs) {
    const m = await publicationMarket(env, leg.marketId, ctx);
    if (!openMarket(m) || m.prices[leg.side] === null)
      fail("Each market must be open and have an available price.");
    questions.push({
      ...leg,
      title: m.title,
      eventTitle: m.eventTitle,
      closeAt: m.closeAt,
      entryPrices: m.prices,
      marketRules: m.rules,
      secondaryRules: m.secondaryRules,
      observedAt: m.fetchedAt,
    });
  }
  const closes = Math.min(...questions.map((q) => q.closeAt));
  if (closes <= now()) fail("An included market has closed.");
  const id = crypto.randomUUID().replace(/-/g, "");
  await run(
    env,
    "INSERT INTO editions(id,owner,title,deck,category,questions,sources,created,closes) VALUES(?,?,?,?,?,?,?,?,?)",
    id,
    wallet,
    title,
    deck,
    category,
    JSON.stringify(questions),
    JSON.stringify(sources),
    now(),
    closes,
  );
  return edition(env, id);
}
async function submitForecast(req, env, id, ctx) {
  const wallet = await user(req, env),
    ed = await edition(env, id),
    b = await body(req);
  if (ed.closes <= now()) fail("Forecasts are locked.", 409);
  if (
    await first(
      env,
      "SELECT 1 AS resolved FROM market_resolutions WHERE market_id IN (" +
        ed.questions.map(() => "?").join(",") +
        ") LIMIT 1",
      ...ed.questions.map((q) => q.marketId),
    )
  )
    fail("Forecasts are locked because a market resolved.", 409);
  if (
    !Array.isArray(b.answers) ||
    b.answers.length !== ed.questions.length ||
    b.answers.some((x) => !Number.isInteger(x) || x < 0 || x > 100)
  )
    fail("Provide one 0–100 probability for each question.");
  for (const q of ed.questions) {
    const m = await getMarket(env, q.marketId, ctx, 0);
    if (!openMarket(m))
      fail("Forecasts are locked because a market closed.", 409);
  }
  const recordedAt = now();
  const result = await run(
    env,
    "INSERT INTO forecasts(edition,wallet,answers,created) SELECT id,?,?,? FROM editions WHERE id=? AND hidden=0 AND closes>? ON CONFLICT(edition,wallet) DO NOTHING",
    wallet,
    JSON.stringify(b.answers),
    recordedAt,
    ed.id,
    recordedAt,
  );
  if (changes(result) !== 1)
    fail("Forecast already locked or edition closed.", 409, "forecast_locked");
  return { wallet, answers: b.answers, created: recordedAt, locked: true };
}
async function leaderboard(env, id, ctx) {
  const ed = await enrich(env, await edition(env, id), ctx);
  const rows = await all(
    env,
    "SELECT wallet,answers,created FROM forecasts WHERE edition=? ORDER BY created LIMIT 200",
    id,
  );
  const resolved = ed.questions.map((q) => q.resolution?.outcome ?? null);
  const resolvedCount = resolved.filter(
    (x) => x === "yes" || x === "no",
  ).length;
  const score = (answers) => {
    let scores = answers
      .map((p, i) => brier(p, resolved[i]))
      .filter((x) => x !== null);
    return scores.length
      ? scores.reduce((s, x) => s + x, 0) / scores.length
      : null;
  };
  const entries = rows.map((r) => ({
    wallet: r.wallet,
    created: r.created,
    score: score(JSON.parse(r.answers)),
  }));
  if (resolvedCount)
    entries.sort((a, b) => a.score - b.score || a.created - b.created);
  const participantMeans = ed.questions.map((_, i) =>
    rows.length
      ? rows.reduce((sum, row) => sum + JSON.parse(row.answers)[i], 0) /
        rows.length
      : null,
  );
  return {
    resolvedCount,
    totalQuestions: ed.questions.length,
    entries,
    participantMeans,
    participantCount:
      (
        await first(
          env,
          "SELECT COUNT(*) AS n FROM forecasts WHERE edition=?",
          id,
        )
      )?.n ?? rows.length,
    authorScore: score(ed.questions.map((q) => q.probability)),
    marketScore: score(
      ed.questions.map((q) =>
        q.entryPrices?.yes == null
          ? null
          : Math.round(q.entryPrices.yes / 10000),
      ),
    ),
    dataIncomplete: ed.dataIncomplete,
    limit: 200,
  };
}
async function getThesis(env, wallet, id) {
  const row = await first(
    env,
    "SELECT * FROM theses WHERE wallet=? AND edition=?",
    wallet,
    id,
  );
  return row ? fromThesisRow(row) : null;
}

async function saveThesis(req, env, id) {
  const wallet = await user(req, env),
    ed = await edition(env, id),
    input = await body(req);
  const draft = thesisDraft(input, ed),
    time = now();
  if (!Number.isSafeInteger(input.version) || input.version < 0)
    fail("Invalid thesis version.");
  const result =
    input.version === 0
      ? await run(
          env,
          "INSERT INTO theses(wallet,edition,budget_micros,legs,created,updated) VALUES(?,?,?,?,?,?) ON CONFLICT(wallet,edition) DO NOTHING",
          wallet,
          id,
          draft.budgetMicros,
          JSON.stringify(draft.legs),
          time,
          time,
        )
      : await run(
          env,
          "UPDATE theses SET budget_micros=?,legs=?,version=version+1,updated=? WHERE wallet=? AND edition=? AND version=?",
          draft.budgetMicros,
          JSON.stringify(draft.legs),
          time,
          wallet,
          id,
          input.version,
        );
  if (changes(result) !== 1)
    fail(
      "This thesis changed in another session. Reload it before saving.",
      409,
      "thesis_conflict",
    );
  return { thesis: await getThesis(env, wallet, id) };
}

async function thesisPerformance(env, wallet, id) {
  const tickets = await all(
    env,
    "SELECT t.id,t.order_key,t.state,t.signature,t.quote,l.thesis_version FROM thesis_orders l JOIN trade_tickets t ON t.id=l.ticket WHERE l.wallet=? AND l.edition=? AND t.wallet=l.wallet AND t.used=1 ORDER BY t.expires DESC LIMIT 31",
    wallet,
    id,
  );
  if (!tickets.length) return { orders: [], incomplete: false };
  const [history, chain, portfolio] = await Promise.allSettled([
    publicWalletRead("/history?ownerPubkey=" + wallet + "&start=0&end=100"),
    tickets.some((t) => t.signature)
      ? rpc(env, "getSignatureStatuses", [
          tickets.map((t) => t.signature).filter(Boolean),
          { searchTransactionHistory: true },
        ])
      : null,
    publicWalletRead("/positions?ownerPubkey=" + wallet + "&start=0&end=50"),
  ]);
  const events =
    history.status === "fulfilled" && Array.isArray(history.value.data)
      ? history.value.data
      : null;
  const submitted = new Map(
    tickets
      .filter((t) => t.signature)
      .map((t, i) => [
        t.signature,
        chain.status === "fulfilled" ? chain.value?.value?.[i] : null,
      ]),
  );
  const visible = tickets.slice(0, 30);
  const candidates = visible.map((ticket) =>
    events
      ? linkedFill(events, ticket, wallet)
      : { state: "history_unavailable" },
  );
  const positionKeys = new Set(
    candidates.map((fill) => fill.positionPubkey).filter(Boolean),
  );
  const relatedExits = (events ?? []).filter(
    (event) =>
      positionKeys.has(event.positionPubkey) &&
      (["payout_claimed", "position_lost"].includes(event.eventType) ||
        (event.eventType === "order_filled" && event.isBuy === false)),
  );
  const signatures = [
    ...new Set(
      [...candidates, ...relatedExits]
        .map((event) => event.signature)
        .filter(
          (signature) =>
            typeof signature === "string" &&
            /^[1-9A-HJ-NP-Za-km-z]{80,90}$/.test(signature),
        ),
    ),
  ];
  const confirmations = signatures.length
    ? await rpc(env, "getSignatureStatuses", [
        signatures,
        { searchTransactionHistory: true },
      ]).catch(() => null)
    : null;
  const confirmed = (entry) =>
    !!entry &&
    entry.err === null &&
    ["confirmed", "finalized"].includes(entry.confirmationStatus);
  const orders = visible.map((ticket, i) => {
    const entry = submitted.get(ticket.signature),
      fill = candidates[i];
    const chainState = entry?.err
      ? "failed"
      : confirmed(entry)
        ? "confirmed"
        : entry
          ? "processed"
          : "unverified";
    const verified =
      chainState === "confirmed" &&
      confirmed(confirmations?.value?.[signatures.indexOf(fill.signature)]);
    return {
      id: ticket.id,
      orderKey: ticket.order_key,
      signature: ticket.signature,
      state: ticket.state,
      chainState,
      marketId: JSON.parse(ticket.quote).marketId,
      version: ticket.thesis_version,
      fill: verified
        ? { ...fill, state: "confirmed_fill" }
        : { state: fill.state },
    };
  });
  const historyComplete = Boolean(
    events &&
    events.length < 100 &&
    history.value?.pagination?.hasNext !== true &&
    tickets.length === visible.length,
  );
  const positions =
    portfolio.status === "fulfilled" && Array.isArray(portfolio.value.data)
      ? portfolio.value.data
      : null;
  const ledger = reconcilePositions({
    orders,
    events: events ?? [],
    positions,
    wallet,
    historyComplete,
    confirmed: new Set(
      signatures.filter((_, i) => confirmed(confirmations?.value?.[i])),
    ),
  });
  return {
    orders,
    ledger,
    incomplete:
      !historyComplete ||
      ledger.some((entry) => !["open", "closed"].includes(entry.state)) ||
      orders.some(
        (order) =>
          order.fill.state !== "confirmed_fill" &&
          order.chainState !== "failed",
      ),
  };
}

async function rpcRequest(url, method, params, source) {
  const controller = new AbortController(),
    timeout = setTimeout(() => controller.abort(), 10000);
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      signal: controller.signal,
      redirect: "manual",
    });
    const result = await response.json().catch(() => null);
    if (response.ok && result && !result.error && "result" in result)
      return { value: result.result };
    console.warn(
      "Solana RPC rejection",
      method,
      source,
      response.status,
      Number(result?.error?.code) || 0,
    );
  } catch (error) {
    console.warn("Solana RPC transport", method, source, error.name);
  } finally {
    clearTimeout(timeout);
  }
  return null;
}

function standardHeliusUrl(value) {
  try {
    const url = new URL(value);
    if (
      url.origin === "https://mainnet.helius-rpc.com" &&
      url.pathname === "/" &&
      !url.username &&
      !url.password &&
      !url.hash &&
      url.searchParams.getAll("api-key").length === 1 &&
      url.searchParams.get("api-key")?.trim()
    ) {
      return url.href;
    }
  } catch {}
  return null;
}

async function configuredMainnetRpc(value) {
  const url = standardHeliusUrl(value);
  if (!url) return null;
  if (rpcNetworkCheck?.href === url && rpcNetworkCheck.expires > now())
    return rpcNetworkCheck.value;
  const result = await rpcRequest(url, "getGenesisHash", [], "helius");
  const mainnet = result?.value === MAINNET_GENESIS;
  if (!mainnet)
    console.warn(
      "Configured Solana RPC mainnet genesis could not be confirmed",
    );
  const resolved = mainnet ? url : null;
  rpcNetworkCheck = {
    href: url,
    expires: now() + (mainnet ? 3600000 : 60000),
    value: resolved,
  };
  return resolved;
}

async function rpc(env, method, params) {
  const configured = await configuredMainnetRpc(env.SOLANA_RPC_URL);
  const urls =
    method === "sendTransaction"
      ? [configured].filter(Boolean)
      : [configured, PUBLIC_MAINNET_RPC].filter(Boolean);
  for (const url of urls) {
    const result = await rpcRequest(
      url,
      method,
      params,
      url === PUBLIC_MAINNET_RPC ? "public" : "helius",
    );
    if (result) return result.value;
  }
  if (method === "sendTransaction") {
    fail(
      "Submission outcome is unknown. Check your wallet before retrying.",
      502,
      "submission_unknown",
    );
  }
  fail("Solana RPC unavailable.", 503, "rpc_unavailable");
}

function nativeLamports(result) {
  return Number.isSafeInteger(result?.value) && result.value >= 0
    ? result.value
    : null;
}

function usdcFromTokenAccounts(result, wallet) {
  if (!Array.isArray(result?.value)) return null;
  const keys = new Set();
  let sum = 0n;
  for (const entry of result.value) {
    const token = entry.account?.data?.parsed?.info;
    if (
      typeof entry.pubkey !== "string" ||
      keys.has(entry.pubkey) ||
      entry.account?.owner !== TOKEN_PROGRAM ||
      token?.owner !== wallet ||
      typeof token.mint !== "string"
    )
      return null;
    keys.add(entry.pubkey);
    if (token.mint !== USDC) continue;
    const amount = token.tokenAmount;
    if (
      amount?.decimals !== 6 ||
      typeof amount.amount !== "string" ||
      !/^\d{1,20}$/.test(amount.amount)
    )
      return null;
    sum += BigInt(amount.amount);
  }
  return sum.toString();
}

async function probeNativeWallet(url, wallet, source) {
  const options = { commitment: "confirmed", encoding: "jsonParsed" };
  const [sol, token] = await Promise.all([
    rpcRequest(
      url,
      "getBalance",
      [wallet, { commitment: "confirmed" }],
      source,
    ),
    rpcRequest(
      url,
      "getTokenAccountsByOwner",
      [wallet, { mint: USDC }, options],
      source,
    ),
  ]);
  const solLamports = nativeLamports(sol?.value);
  let usdcMicros = usdcFromTokenAccounts(token?.value, wallet);
  if (usdcMicros === null) {
    const program = await rpcRequest(
      url,
      "getTokenAccountsByOwner",
      [wallet, { programId: TOKEN_PROGRAM }, options],
      source,
    );
    usdcMicros = usdcFromTokenAccounts(program?.value, wallet);
  }
  return { solLamports, usdcMicros };
}

async function nativeWalletBalances(env, wallet) {
  const configured = await configuredMainnetRpc(env.SOLANA_RPC_URL);
  const preferred = configured
    ? await probeNativeWallet(configured, wallet, "helius")
    : null;
  if (preferred?.solLamports != null && preferred.usdcMicros != null)
    return preferred;
  const fallback = await probeNativeWallet(
    PUBLIC_MAINNET_RPC,
    wallet,
    "public",
  );
  return {
    solLamports: preferred?.solLamports ?? fallback.solLamports,
    usdcMicros: preferred?.usdcMicros ?? fallback.usdcMicros,
  };
}
async function prepareTrade(req, env, ctx) {
  const quoteOnly = quoteOnlyAvailable(req, env) && !tradeAvailable(req, env);
  if (!quoteOnly) requireTrade(req, env);
  const wallet = await user(req, env);
  requireTradeWallet(env, wallet);
  const b = await body(req);
  let action = b.action,
    d,
    summary,
    context = null,
    thesis = null,
    clientQuote = false,
    requestId = null,
    chosen = null,
    sideIsYes = null,
    expectedHash = null;
  if (!["buy", "sell", "claim"].includes(action)) fail("Unknown trade action.");
  if (action === "buy") {
    const trading = await upstream(env, "/trading-status");
    if (trading.trading_active !== true)
      fail("Jupiter trading is temporarily unavailable.", 409);
    const id = marketId(b.marketId),
      amount = micros(b.depositAmount, { min: 5000000, max: 100000000 });
    if (amount === null || typeof b.isYes !== "boolean")
      fail("Buy amount must be 5–100 USDC and include a side.");
    if (b.thesisEdition !== undefined) {
      thesis = await getThesis(env, wallet, validId(b.thesisEdition));
      const leg = thesis?.legs.find((l) => l.marketId === id);
      if (
        !leg ||
        thesis.version !== b.thesisVersion ||
        leg.side !== (b.isYes ? "yes" : "no") ||
        amount > leg.allocationMicros
      )
        fail(
          "Save and refresh the matching thesis allocation before reviewing this trade.",
          409,
          "thesis_conflict",
        );
    }
    const m = await getMarket(env, id, ctx, 0);
    if (
      !openMarket(m) ||
      m.prices[b.isYes ? "yes" : "no"] === null ||
      m.provider !== "polymarket"
    )
      fail("Market unavailable for a new buy.", 409);
    if (b.providerQuote !== undefined) {
      // The browser requested this order from Jupiter directly so Jupiter
      // evaluated the visitor's own network location, not this Worker's
      // Cloudflare egress address. The payload is untrusted: every check below
      // (order identity, budget, fee payer, program, destination, simulation)
      // still runs, and the user must still sign the inspected transaction.
      if (env.CLIENT_ORDER_QUOTES !== "true")
        fail("Browser-supplied quotes are not enabled.", 403, "client_quotes_disabled");
      if (
        typeof b.providerQuote !== "object" ||
        b.providerQuote === null ||
        Array.isArray(b.providerQuote)
      )
        fail("Provider quote is malformed.", 400, "quote_mismatch");
      d = b.providerQuote;
      clientQuote = true;
      requestId = providerRequestId(b.providerRequestId);
      chosen = m;
      sideIsYes = b.isYes;
    } else {
      d = await upstream(env, "/orders", "POST", {
        ownerPubkey: wallet,
        marketId: id,
        isYes: b.isYes,
        isBuy: true,
        depositAmount: String(amount),
        depositMint: USDC,
      });
    }
    if (
      d.order?.isBuy !== true ||
      d.order?.isYes !== b.isYes ||
      d.order?.marketId !== id ||
      d.order?.userPubkey !== wallet
    )
      fail(
        "Provider returned an unexpected order. Nothing was signed.",
        502,
        "quote_mismatch",
      );
    const cost = micros(d.order.orderCostUsd, { min: 1 }),
      fee = micros(d.order.estimatedTotalFeeUsd),
      maxPrice = micros(d.order.maxBuyPriceUsd, { min: 1, max: 1000000 }),
      contractsMicro = micros(d.order.contractsMicro, { min: 1 });
    if (
      cost === null ||
      fee === null ||
      maxPrice === null ||
      cost + fee > amount
    )
      fail(
        "Provider cost or fee exceeds the requested budget, or quote is incomplete.",
        409,
        "quote_unavailable",
      );
    if (clientQuote)
      checkEconomics({
        cost,
        fee,
        maxPrice,
        contractsMicro,
        payout: micros(d.order.payoutUsd),
        marketPrice: m.prices[b.isYes ? "yes" : "no"],
      });
    summary = {
      action,
      marketId: id,
      providerRequestId: requestId,
      positionPubkey: address(d.order?.positionPubkey),
      title: m.title,
      isYes: b.isYes,
      depositAmount: amount,
      averagePrice:
        contractsMicro == null
          ? null
          : Math.round((cost * 1e6) / contractsMicro),
      cost,
      fee,
      maxPrice,
      contracts:
        d.order.contractsDecimal ??
        (micros(d.order.contractsMicro) !== null
          ? String(Number(d.order.contractsMicro) / 1e6)
          : null),
      payout: micros(d.order.payoutUsd),
    };
  } else {
    const key = address(b.positionPubkey),
      pData = await upstream(env, "/positions/" + key),
      p = pData.data ?? pData;
    if ((p.ownerPubkey ?? p.owner) !== wallet || p.pubkey !== key)
      fail("Position does not belong to this wallet.", 403);
    if (action === "claim" && (p.claimable !== true || p.claimed === true))
      fail("Position is not claimable.", 409);
    if (
      action === "sell" &&
      (p.claimed === true ||
        p.claimable === true ||
        p.marketMetadata?.status !== "open" ||
        p.openOrders == null ||
        Number(p.openOrders) !== 0 ||
        Number(p.contractsDecimal ?? p.contracts ?? 0) <= 0)
    )
      fail(
        "Position is closed or has pending orders. Refresh before selling.",
        409,
      );
    d = await upstream(
      env,
      "/positions/" + key + (action === "claim" ? "/claim" : ""),
      action === "claim" ? "POST" : "DELETE",
      { ownerPubkey: wallet },
    );
    if (
      action === "sell" &&
      (d.order?.isBuy !== false ||
        d.order?.positionPubkey !== key ||
        d.order?.marketId !== p.marketId ||
        d.order?.userPubkey !== wallet ||
        d.order?.isYes !== p.isYes ||
        micros(d.order?.estimatedTotalFeeUsd) === null ||
        micros(d.order?.minSellPriceUsd, { min: 1, max: 1000000 }) === null)
    )
      fail(
        "Provider returned an unexpected sell quote.",
        502,
        "quote_mismatch",
      );
    if (
      action === "claim" &&
      (d.position?.positionPubkey !== key ||
        (d.position?.ownerPubkey ?? d.position?.userPubkey) !== wallet ||
        d.position?.isYes !== p.isYes ||
        micros(d.position?.payoutAmountUsd) === null)
    )
      fail("Provider returned an unexpected claim.", 502, "quote_mismatch");
    summary = {
      action,
      positionPubkey: key,
      title: p.marketMetadata?.title ?? p.marketId,
      isYes: p.isYes,
      contracts:
        p.contractsDecimal ??
        (micros(p.contractsMicro) !== null
          ? String(Number(p.contractsMicro) / 1e6)
          : p.contracts),
      estimatedValue: micros(p.valueUsd),
      payout: micros(
        action === "claim" ? d.position.payoutAmountUsd : p.payoutUsd,
      ),
      fee: action === "claim" ? 0 : micros(d.order?.estimatedTotalFeeUsd),
      minPrice: micros(d.order?.minSellPriceUsd, { max: 1000000 }),
    };
  }
  if (typeof d.transaction !== "string")
    fail("Provider did not return a transaction.", 502);
  const unsigned = wireTransaction(d.transaction, wallet);
  if (
    !d.txMeta ||
    unsigned.blockhash !== d.txMeta.blockhash ||
    !Number.isSafeInteger(d.txMeta.lastValidBlockHeight) ||
    d.txMeta.lastValidBlockHeight < 1
  ) {
    fail(
      "The provider did not return verifiable transaction expiry details.",
      502,
      "quote_mismatch",
    );
  }
  summary = { ...summary, lastValidBlockHeight: d.txMeta.lastValidBlockHeight };
  if (action !== "claim") {
    if (
      !d.execution ||
      typeof d.execution.context !== "object" ||
      d.execution.context === null
    )
      fail("Provider execution context missing.", 502);
    context = d.execution.context;
  }
  const orderKey = action === "claim" ? null : address(d.order?.orderPubkey);
  if (action !== "claim" && d.executionModel === "atomic_swap")
    fail("Atomic swap venues are not supported by this release.", 409);
  const helius = await configuredMainnetRpc(env.SOLANA_RPC_URL);
  if (!helius)
    fail(
      "A verified mainnet Helius RPC is required to inspect this quote.",
      503,
      "rpc_unavailable",
    );
  const capture = {};
  let inspection;
  try {
    inspection = await inspectTradeTransaction(d, {
      action,
      wallet,
      summary,
      capture,
      rpc: async (method, params) =>
        (await rpcRequest(helius, method, params, "helius"))?.value,
    });
  } catch (error) {
    // Owner-only diagnostics stay available when review fails after decoding.
    if (clientQuote && quoteOnly)
      error.details = { diagnostic: diagnostic({ market: chosen, isYes: sideIsYes, quote: d, capture, requestId, expectedHash }) };
    throw error;
  }
  const { accounts, instructionData, ...publicInspection } = inspection;
  summary = { ...summary, inspection: publicInspection };
  let evidence = null;
  if (clientQuote)
    try {
    const tip = (
      await rpcRequest(helius, "getBlockHeight", [{ commitment: "confirmed" }], "helius")
    )?.value;
    const valid = (
      await rpcRequest(
        helius,
        "isBlockhashValid",
        [unsigned.blockhash, { commitment: "confirmed" }],
        "helius",
      )
    )?.value?.value;
    checkExpiry({
      height: tip,
      lastValid: d.txMeta.lastValidBlockHeight,
      blockhashValid: valid,
    });
    checkSettlement({
      spend: publicInspection.simulatedUsdcSpendMicros,
      escrow: publicInspection.escrowCreditMicros,
      cost: summary.cost,
      fee: summary.fee,
      amount: summary.depositAmount,
    });
    if (context !== null) checkContext(context, accounts);
    expectedHash = await marketIdentityHash(env, summary.marketId, ctx);
    const instructionBound = bindInstruction(instructionData, {
      isYes: b.isYes,
      contracts: contractsMicroValue(d),
      maxPrice: summary.maxPrice,
      deposit: publicInspection.escrowCreditMicros,
      budget: summary.depositAmount,
      externalOrderId: d.externalOrderId,
    });
    // Each binding is pinned from evidence and fails closed while unproven.
    const identityBound = bindIdentity(instructionBound.marketIdHash, expectedHash);
    const contextBound = context === null ? false : bindContextSchema(context);
    evidence = {
      verified: instructionBound.verified && identityBound && contextBound,
      instruction: instructionBound.verified,
      identity: identityBound,
      context: contextBound,
      diagnostic: diagnostic({ market: chosen, isYes: sideIsYes, quote: d, capture, requestId, expectedHash }),
    };
    console.warn("Browser quote reviewed", requestId ?? "", evidence.verified);
    if (!quoteOnly && !evidence.verified)
      fail(
        "Browser quotes cannot be executed until the instruction, market identity and execution context are all independently verified.",
        409,
        "layout_unverified",
      );
    } catch (error) {
      if (quoteOnly && !error.details)
        error.details = { diagnostic: diagnostic({ market: chosen, isYes: sideIsYes, quote: d, capture, requestId, expectedHash }) };
      throw error;
    }
  const expires = now() + 60000;
  if (quoteOnly)
    return {
      quoteOnly: true,
      summary,
      ...(evidence ? { evidence } : {}),
      expires,
      orderKey,
      network: "mainnet-beta",
    };
  const id = crypto.randomUUID().replace(/-/g, "");
  const insert = db(
    env,
    "INSERT INTO trade_tickets(id,wallet,action,unsigned_tx,context,order_key,quote,expires) VALUES(?,?,?,?,?,?,?,?)",
    id,
    wallet,
    action,
    d.transaction,
    context === null ? null : JSON.stringify(context),
    orderKey,
    JSON.stringify(summary),
    expires,
  );
  if (thesis)
    await env.DB.batch([
      insert,
      db(
        env,
        "INSERT INTO thesis_orders(ticket,wallet,edition,thesis_version) VALUES(?,?,?,?)",
        id,
        wallet,
        thesis.editionId,
        thesis.version,
      ),
    ]);
  else await insert.run();
  return {
    ticket: id,
    transaction: d.transaction,
    summary,
    expires,
    orderKey,
    executionModel: d.executionModel ?? "keeper",
    network: "mainnet-beta",
  };
}
async function executeTrade(req, env) {
  requireTrade(req, env);
  const wallet = await user(req, env);
  requireTradeWallet(env, wallet);
  const b = await body(req);
  const id = validId(b.ticket),
    ticket = await first(
      env,
      "SELECT * FROM trade_tickets WHERE id=? AND wallet=?",
      id,
      wallet,
    );
  if (!ticket || ticket.used || ticket.expires <= now())
    fail(
      "Trade review expired or already used. Check your orders before trying again.",
      409,
    );
  if (b.accepted !== true)
    fail("Explicit trade review acceptance required.", 400);
  await checkSignedTransaction(ticket.unsigned_tx, b.signedTransaction, wallet);
  const review = JSON.parse(ticket.quote);
  if (!review.inspection || review.inspection.feePayer !== wallet)
    fail(
      "Request a newly inspected quote before signing.",
      409,
      "quote_expired",
    );
  const height = await rpc(env, "getBlockHeight", [
    { commitment: "confirmed" },
  ]);
  if (
    !Number.isSafeInteger(height) ||
    !Number.isSafeInteger(review.lastValidBlockHeight) ||
    height > review.lastValidBlockHeight
  ) {
    fail(
      "The Solana blockhash expired. Request a new review.",
      409,
      "quote_expired",
    );
  }
  const signed = wireTransaction(b.signedTransaction, wallet);
  const firstSignature = signed.bytes.slice(
    signed.signatureOffset,
    signed.signatureOffset + 64,
  );
  const knownSignature = firstSignature.some(Boolean)
    ? encode58(firstSignature)
    : null;
  if (
    ticket.action === "claim" &&
    (!knownSignature || signed.index !== 0 || signed.count !== 1)
  ) {
    fail(
      "Claim transaction did not have the expected fee payer and signer.",
      502,
      "quote_mismatch",
    );
  }
  const won = await run(
    env,
    `UPDATE trade_tickets SET used=1,state='submitting',signature=?
    WHERE id=? AND wallet=? AND used=0 AND expires>?
    AND NOT EXISTS (SELECT 1 FROM trade_tickets prior WHERE prior.wallet=? AND prior.used=1 AND
      (prior.order_key=? OR prior.signature=? OR (prior.action=? AND prior.action IN ('sell','claim')
      AND prior.expires>? AND json_extract(prior.quote,'$.positionPubkey')=?)))`,
    knownSignature,
    id,
    wallet,
    now(),
    wallet,
    ticket.order_key,
    knownSignature,
    ticket.action,
    now() - 120000,
    review.positionPubkey ?? null,
  );
  if (changes(won) !== 1) fail("Trade already submitted or expired.", 409);
  try {
    let signature;
    if (ticket.action === "claim") {
      signature = await rpc(env, "sendTransaction", [
        b.signedTransaction,
        { encoding: "base64", skipPreflight: false, maxRetries: 2 },
      ]);
    } else {
      const result = await upstream(env, "/execute", "POST", {
        signedTransaction: b.signedTransaction,
        context: JSON.parse(ticket.context),
        requestId: id,
      });
      if (result.status !== "Success")
        throw new Error("Provider did not acknowledge submission.");
      signature = result.signature;
    }
    if (
      typeof signature !== "string" ||
      !/^[1-9A-HJ-NP-Za-km-z]{80,90}$/.test(signature) ||
      (knownSignature && knownSignature !== signature)
    ) {
      throw new Error(
        "Provider signature did not match the signed transaction.",
      );
    }
    await run(
      env,
      "UPDATE trade_tickets SET signature=?,state='submitted' WHERE id=?",
      signature,
      id,
    );
    return {
      ticket: id,
      signature,
      orderKey: ticket.order_key,
      state: "submitted",
    };
  } catch {
    await run(env, "UPDATE trade_tickets SET state='unknown' WHERE id=?", id);
    fail(
      "Submission outcome is unknown. Check the submission in your portfolio before retrying.",
      502,
      "submission_unknown",
    );
  }
}
async function handle(req, env, ctx) {
  const url = new URL(req.url),
    path = url.pathname.replace(/\/$/, "") || "/",
    method = req.method;
  if (method === "GET" && (path === "/" || path === "/v1/health")) {
    let database = false;
    try {
      database = (await first(env, "SELECT 1 AS ok"))?.ok === 1;
    } catch {}
    return json({
      service: "edition-api",
      version: "0.1.0",
      network: "mainnet-beta",
      database,
      providerKeyConfigured: Boolean(env.JUPITER_API_KEY),
      tradingEnabled:
        env.TRADING_ENABLED === "true" && env.TRADING_QUOTE_ONLY !== "true",
      note: "Configuration status, not proof of a filled trade.",
    });
  }
  if (!env.DB) fail("Database not configured.", 503);
  if (method === "POST" && crypto.getRandomValues(new Uint8Array(1))[0] < 8)
    ctx?.waitUntil(cleanup(env).catch(() => {}));
  if (
    method === "GET" &&
    path === "/v1/status" &&
    url.searchParams.get("probe") === "provider"
  ) {
    await user(req, env);
    await throttle(req, env, "provider_probe", 4);
    try {
      const result = await upstream(env, "/trading-status");
      return json({
        providerAccess:
          typeof result.trading_active === "boolean"
            ? "connected"
            : "unexpected_response",
        providerTradingActive: result.trading_active === true,
      });
    } catch (error) {
      return json({
        providerAccess: error.code ?? "unavailable",
        providerTradingActive: false,
      });
    }
  }
  if (
    method === "GET" &&
    path === "/v1/status" &&
    url.searchParams.get("probe") === "rpc"
  ) {
    const wallet = await user(req, env);
    await throttle(req, env, "rpc_probe", 4);
    const configured = await configuredMainnetRpc(env.SOLANA_RPC_URL);
    return json({
      bindingPresent: Boolean(env.SOLANA_RPC_URL),
      standardHelius: Boolean(standardHeliusUrl(env.SOLANA_RPC_URL)),
      heliusMainnetVerified: Boolean(configured),
      ...(configured
        ? await probeNativeWallet(configured, wallet, "helius")
        : { solLamports: null, usdcMicros: null }),
    });
  }
  if (method === "GET" && path === "/v1/status") {
    const eligible = tradeAvailable(req, env);
    const reviewOnly = !eligible && quoteOnlyAvailable(req, env);
    const testAccess =
      reviewOnly || (eligible && Boolean(env.TRADE_TEST_WALLET));
    const wallet =
      testAccess && req.headers.has("Authorization")
        ? await user(req, env)
        : null;
    return json({
      country: country(req),
      canTrade: eligible && (!testAccess || wallet === env.TRADE_TEST_WALLET),
      canQuote: reviewOnly && wallet === env.TRADE_TEST_WALLET,
      requiresTestWallet: testAccess && !wallet,
      network: "mainnet-beta",
      provider: "Jupiter Prediction",
      minBuyMicros: 5000000,
      maxBuyMicros: 100000000,
      clientQuotes: env.CLIENT_ORDER_QUOTES === "true",
    });
  }
  if (method === "GET" && path === "/v1/markets") {
    await throttle(req, env, "read", 40);
    return json(await discover(env, url, ctx));
  }
  if (method === "GET" && path.startsWith("/v1/market/")) {
    await throttle(req, env, "read", 40);
    return json(await getMarket(env, decodeURIComponent(path.slice(11)), ctx));
  }
  if (method === "GET" && path === "/v1/editions") {
    const rows = await all(
      env,
      "SELECT * FROM editions WHERE hidden=0 ORDER BY created DESC LIMIT 50",
    );
    return json({ editions: rows.map(publicEdition) });
  }
  if (method === "GET" && path === "/v1/theses") {
    const wallet = await user(req, env);
    const rows = await all(
      env,
      "SELECT t.*, e.title FROM theses t JOIN editions e ON e.id=t.edition WHERE t.wallet=? AND e.hidden=0 ORDER BY t.updated DESC LIMIT 50",
      wallet,
    );
    return json({
      theses: rows.map((row) => ({ ...fromThesisRow(row), title: row.title })),
    });
  }
  const thesisRoute = path.match(
    /^\/v1\/theses\/([a-f0-9]{32})(?:\/(performance))?$/,
  );
  if (method === "GET" && thesisRoute) {
    const wallet = await user(req, env);
    return json(
      thesisRoute[2]
        ? await thesisPerformance(env, wallet, thesisRoute[1])
        : { thesis: await getThesis(env, wallet, thesisRoute[1]) },
    );
  }
  const match = path.match(
    /^\/v1\/editions\/([a-f0-9]{32})(?:\/(forecasts|leaderboard|mine))?$/,
  );
  if (method === "GET" && match && !match[2]) {
    const record = await edition(env, match[1]);
    return json(
      url.searchParams.get("snapshot") === "1"
        ? record
        : await enrich(env, record, ctx),
    );
  }
  if (method === "GET" && match?.[2] === "leaderboard")
    return json(await leaderboard(env, match[1], ctx));
  if (method === "GET" && match?.[2] === "mine") {
    const wallet = await user(req, env);
    await edition(env, match[1]);
    const row = await first(
      env,
      "SELECT answers,created FROM forecasts WHERE edition=? AND wallet=?",
      match[1],
      wallet,
    );
    return json({
      forecast: row
        ? { answers: JSON.parse(row.answers), created: row.created }
        : null,
    });
  }
  if (method === "GET" && path === "/v1/portfolio") {
    const wallet = await user(req, env);
    const page = Number(url.searchParams.get("page") || "0");
    if (!Number.isInteger(page) || page < 0 || page > 20) fail("Invalid page.");
    const q =
      "?ownerPubkey=" +
      wallet +
      "&start=" +
      page * 30 +
      "&end=" +
      (page * 30 + 30);
    const results = await Promise.allSettled([
      publicWalletRead("/positions" + q),
      publicWalletRead("/orders" + q),
      nativeWalletBalances(env, wallet),
    ]);
    const arr = (i) =>
      results[i].status === "fulfilled" && Array.isArray(results[i].value.data)
        ? results[i].value.data
        : null;
    const balances =
      results[2].status === "fulfilled"
        ? results[2].value
        : { solLamports: null, usdcMicros: null };
    return json({
      positions: arr(0),
      orders: arr(1),
      ...balances,
      page,
      observedAt: now(),
    });
  }
  if (method === "GET" && path.startsWith("/v1/order/")) {
    const wallet = await user(req, env),
      key = address(path.slice(10));
    const ticket = await first(
      env,
      "SELECT wallet FROM trade_tickets WHERE wallet=? AND order_key=? AND used=1",
      wallet,
      key,
    );
    if (!ticket) {
      const order = await publicWalletRead("/orders/" + key);
      const o = order.data ?? order;
      if ((o.userPubkey ?? o.ownerPubkey ?? o.owner) !== wallet)
        fail("Order not found.", 404);
    }
    return json(await publicWalletRead("/orders/status/" + key));
  }
  if (method === "GET" && path === "/v1/receipts") {
    const wallet = await user(req, env);
    const receipts = await all(
      env,
      "SELECT id,action,order_key,quote,signature,state,expires FROM trade_tickets WHERE wallet=? AND used=1 ORDER BY expires DESC LIMIT 30",
      wallet,
    );
    const signatures = receipts
      .map((receipt) => receipt.signature)
      .filter(Boolean);
    const chain = signatures.length
      ? await rpc(env, "getSignatureStatuses", [
          signatures,
          { searchTransactionHistory: true },
        ]).catch(() => null)
      : null;
    return json({
      receipts: receipts.map((receipt) => {
        const status = chain?.value?.[signatures.indexOf(receipt.signature)];
        return {
          ...receipt,
          chainState: status?.err
            ? "failed"
            : (status?.confirmationStatus ?? "unverified"),
        };
      }),
    });
  }
  if (method === "POST") {
    const origin = req.headers.get("Origin");
    if (!origin || !allowedOrigin(origin, env))
      fail("Origin is not allowed.", 403, "origin");
    if (path !== "/v1/auth/logout") {
      const group = path.startsWith("/v1/trade")
        ? "trade"
        : path.startsWith("/v1/auth/")
          ? "auth"
          : "write";
      await throttle(
        req,
        env,
        group,
        group === "trade" ? 12 : group === "auth" ? 30 : 20,
      );
    }
  }
  if (method === "POST" && path === "/v1/auth/challenge") {
    const b = await body(req),
      wallet = address(b.wallet),
      id = crypto.randomUUID().replace(/-/g, ""),
      expires = now() + 180000;
    const message = [
      "Edition wallet sign-in v1",
      "Origin: " + req.headers.get("Origin"),
      "Wallet: " + wallet,
      "Nonce: " + id,
      "Expires: " + new Date(expires).toISOString(),
      "This message signs in to Edition. It does not authorize a transaction or spending.",
    ].join("\n");
    await run(
      env,
      "INSERT INTO challenges(id,wallet,message,expires) VALUES(?,?,?,?)",
      id,
      wallet,
      message,
      expires,
    );
    return json({ id, message, expires });
  }
  if (method === "POST" && path === "/v1/auth/verify") {
    const b = await body(req),
      id = validId(b.id),
      row = await first(
        env,
        "SELECT * FROM challenges WHERE id=? AND expires>?",
        id,
        now(),
      );
    if (
      !row ||
      !row.message.includes("Origin: " + req.headers.get("Origin") + "\n") ||
      !(await verifyEd25519(
        row.wallet,
        encoder.encode(row.message),
        from64(b.signature),
      ))
    )
      fail("Invalid or expired wallet signature.", 401, "bad_signature");
    const deleted = await run(
      env,
      "DELETE FROM challenges WHERE id=? AND expires>?",
      id,
      now(),
    );
    if (changes(deleted) !== 1) fail("Challenge already used.", 409);
    const token = random(),
      expires = now() + 3600000;
    await run(
      env,
      "INSERT INTO sessions(token_hash,wallet,expires) VALUES(?,?,?)",
      await hash(token),
      row.wallet,
      expires,
    );
    return json({ token, wallet: row.wallet, expires });
  }
  if (method === "POST" && path === "/v1/auth/logout") {
    await user(req, env);
    const token = req.headers.get("Authorization").slice(7);
    await run(
      env,
      "DELETE FROM sessions WHERE token_hash=?",
      await hash(token),
    );
    return json({ ok: true });
  }
  if (method === "POST" && thesisRoute && !thesisRoute[2])
    return json(await saveThesis(req, env, thesisRoute[1]));
  if (method === "POST" && path === "/v1/editions")
    return json(await publish(req, env, ctx), 201);
  if (method === "POST" && match?.[2] === "forecasts")
    return json(await submitForecast(req, env, match[1], ctx), 201);
  if (method === "POST" && path === "/v1/trade/prepare")
    return json(await prepareTrade(req, env, ctx));
  if (method === "POST" && path === "/v1/trade/execute")
    return json(await executeTrade(req, env));
  fail("Route not found.", 404, "not_found");
}
function allowedOrigin(origin, env) {
  return (
    Boolean(origin) &&
    String(env.ALLOWED_ORIGINS || "http://localhost:3000")
      .split(",")
      .map((x) => x.trim())
      .includes(origin)
  );
}
export default {
  async fetch(req, env, ctx) {
    const origin = req.headers.get("Origin");
    const permitted = allowedOrigin(origin, env);
    const cors = new Headers({
      Vary: "Origin",
      "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type,Authorization",
      "Access-Control-Max-Age": "600",
      "Referrer-Policy": "no-referrer",
    });
    if (permitted) cors.set("Access-Control-Allow-Origin", origin);
    if (req.method === "OPTIONS")
      return new Response(null, {
        status: permitted ? 204 : 403,
        headers: cors,
      });
    let res;
    try {
      if (origin && !permitted) fail("Origin is not allowed.", 403);
      res = await handle(req, env, ctx);
    } catch (e) {
      res = json(
        {
          error: {
            code: e.code || "internal_error",
            message: e.status
              ? e.message
              : "Something went wrong. Please try again.",
            ...(e.status && e.details ? { details: e.details } : {}),
          },
        },
        e.status || 500,
      );
    }
    const headers = new Headers(res.headers);
    for (const [k, v] of cors) headers.set(k, v);
    return new Response(res.body, { status: res.status, headers });
  },
  async scheduled(_event, env, ctx) {
    ctx.waitUntil(cleanup(env));
  },
};

function cleanup(env) {
  const time = now();
  return env.DB.batch([
    db(
      env,
      "DELETE FROM challenges WHERE id IN (SELECT id FROM challenges WHERE expires<? LIMIT 250)",
      time,
    ),
    db(
      env,
      "DELETE FROM sessions WHERE token_hash IN (SELECT token_hash FROM sessions WHERE expires<? LIMIT 250)",
      time,
    ),
    db(
      env,
      "DELETE FROM rate_windows WHERE k IN (SELECT k FROM rate_windows WHERE expires<? LIMIT 250)",
      time,
    ),
    db(
      env,
      "DELETE FROM trade_tickets WHERE id IN (SELECT id FROM trade_tickets WHERE used=0 AND expires<? LIMIT 250)",
      time - 3600000,
    ),
  ]);
}
