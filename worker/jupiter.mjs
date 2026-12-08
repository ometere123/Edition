import { address, fail, marketId, normalizeMarket, openMarket } from "./domain.mjs";

const BASE = "https://api.jup.ag/prediction/v1";
export const categories = [
  "all",
  "crypto",
  "sports",
  "politics",
  "economics",
  "culture",
  "tech",
  "esports",
  "other",
];

async function request(path, { method = "GET", payload, apiKey } = {}) {
  const headers = { Accept: "application/json" };
  if (apiKey) headers["x-api-key"] = apiKey;
  if (payload !== undefined) headers["Content-Type"] = "application/json";

  const controller = new AbortController();
  const deadline = setTimeout(() => controller.abort(), 12000);
  let response;
  try {
    response = await fetch(BASE + path, {
      method,
      headers,
      body: payload === undefined ? undefined : JSON.stringify(payload),
      signal: controller.signal,
      redirect: "manual",
    });
  } catch (error) {
    console.warn("Jupiter request failed", error.name);
    fail(
      "Jupiter is temporarily unavailable. Try again shortly.",
      503,
      "upstream_unavailable",
    );
  } finally {
    clearTimeout(deadline);
  }
  if (response.status >= 300 && response.status < 400) {
    fail("Jupiter redirected the API request.", 502, "upstream_redirect");
  }

  if (response.status === 401 || response.status === 403) {
    fail("Jupiter denied this request.", 503, "upstream_access_denied");
  }
  if (response.status === 429) {
    fail(
      "Market data is receiving too many requests. Try again shortly.",
      429,
      "upstream_rate_limit",
    );
  }
  let data;
  try {
    data = await response.json();
  } catch {
    fail("Unexpected Jupiter response.", 502, "upstream_shape");
  }
  if (!response.ok) {
    const code =
      typeof data?.code === "string"
        ? data.code.slice(0, 80)
        : "upstream_error";
    const message =
      typeof data?.message === "string"
        ? data.message.slice(0, 250)
        : "Jupiter rejected the request.";
    // Request IDs let the owner match a rejection to Developer Platform logs.
    console.warn(
      "Jupiter rejected request",
      response.status,
      code,
      response.headers.get("x-api-gateway-request-id") ?? "",
      typeof data?.request_id === "string" ? data.request_id : "",
    );
    fail(
      message,
      response.status >= 500 ? 502 : response.status === 404 ? 404 : 400,
      code,
    );
  }
  return data;
}

// Public market reads are supported without an API key. Cache only these reads,
// with their original retrieval time. Wallet data and orders always use a key.
async function publicData(path, seconds, ctx) {
  const cache =
    seconds > 0 && typeof caches !== "undefined" ? caches.default : null;
  const key = new Request("https://edition-cache.invalid/v2" + path);
  const hit = await cache?.match(key).catch(() => null);
  if (hit) return hit.json();
  const payload = { data: await request(path), observedAt: Date.now() };
  if (cache && ctx) {
    ctx.waitUntil(
      cache
        .put(
          key,
          Response.json(payload, {
            headers: { "Cache-Control": "public,max-age=" + seconds },
          }),
        )
        .catch(() => {}),
    );
  }
  return payload;
}

export async function upstream(env, path, method = "GET", payload) {
  if (!env.JUPITER_API_KEY) {
    fail(
      "This wallet operation requires an authorized Jupiter API key.",
      503,
      "provider_not_configured",
    );
  }
  return request(path, { method, payload, apiKey: env.JUPITER_API_KEY });
}

export async function getMarket(_env, id, ctx, cache = 45) {
  const { data, observedAt } = await publicData(
    "/markets/" + encodeURIComponent(marketId(id)),
    cache,
    ctx,
  );
  const market = normalizeMarket(data.data ?? data, {}, observedAt);
  if (!market || market.id !== id)
    fail("Market data could not be validated.", 502, "upstream_shape");
  return market;
}

function eventMarkets(event, observedAt, byId) {
  for (const raw of Array.isArray(event.markets) ? event.markets : []) {
    const market = normalizeMarket(raw, event, observedAt);
    if (
      market?.provider === "polymarket" &&
      openMarket(market) &&
      !byId.has(market.id)
    ) {
      byId.set(market.id, market);
    }
  }
}

export async function publicationMarket(env, id, ctx) {
  const market = await getMarket(env, id, ctx, 30);
  if (market.eventId) {
    const { data } = await publicData(
      "/events/" + encodeURIComponent(marketId(market.eventId)),
      120,
      ctx,
    );
    const event = data.data ?? data;
    if (
      event.eventId === market.eventId &&
      typeof event.metadata?.title === "string"
    ) {
      market.eventTitle = event.metadata.title.slice(0, 350);
    }
  }
  return market;
}

// Jupiter publishes each market's on-chain identifier as Position.marketIdHash.
// Resolve it from third-party positions found through the public trade feed, so
// it is independent of the order quote being reviewed. Only markets with recent
// public activity resolve; anything else returns null (unverified, never assumed).
export async function marketIdentityHash(_env, id, ctx) {
  try {
    const { data: feed } = await publicData("/trades", 60, ctx);
    const owners = [
      ...new Set(
        (Array.isArray(feed?.data) ? feed.data : [])
          .filter((trade) => trade?.marketId === id && typeof trade.ownerPubkey === "string")
          .map((trade) => address(trade.ownerPubkey)),
      ),
    ].slice(0, 3);
    const hashes = new Set();
    for (const owner of owners) {
      const { data } = await publicData(
        "/positions?ownerPubkey=" + owner + "&marketId=" + encodeURIComponent(id),
        3600,
        ctx,
      );
      for (const position of Array.isArray(data?.data) ? data.data : [])
        if (position?.marketId === id && /^[0-9a-f]{32}$/.test(position.marketIdHash))
          hashes.add(position.marketIdHash);
    }
    return hashes.size === 1 ? [...hashes][0] : null;
  } catch {
    return null;
  }
}

export async function publicWalletRead(path) {
  return request(path);
}

export async function discover(_env, url, ctx) {
  const q = (url.searchParams.get("q") || "").trim().slice(0, 100);
  const category = url.searchParams.get("category") || "all";
  if (!categories.includes(category)) fail("Unknown category.");
  const page = Number(url.searchParams.get("page") ?? 0);
  if (!Number.isInteger(page) || page < 0 || page > 20) fail("Invalid page.");
  const parameters = q
    ? new URLSearchParams({ query: q, limit: "12", provider: "polymarket" })
    : new URLSearchParams({
        includeMarkets: "true",
        provider: "polymarket",
        category: category === "other" ? "all" : category,
        filter: "trending",
        start: String(page * 12),
        end: String((page + 1) * 12),
      });
  const path = (q ? "/events/search?" : "/events?") + parameters;
  const { data, observedAt } = await publicData(path, 75, ctx);
  if (!Array.isArray(data.data))
    fail("Unexpected events schema.", 502, "upstream_shape");
  const byId = new Map();
  let incomplete = false;
  const rankedEvents = q
    ? data.data
        .filter((event) => event.isActive !== false)
        .sort((a, b) => Number(b.volume24hr ?? 0) - Number(a.volume24hr ?? 0))
    : data.data;
  const items = q ? rankedEvents.slice(page * 4, (page + 1) * 4) : rankedEvents;
  let hasSuccess = false;
  let failure;
  for (const event of items) {
    if (!q || event.markets?.length) {
      eventMarkets(event, observedAt, byId);
      hasSuccess = true;
      continue;
    }
    if (event.isActive === false) continue;
    try {
      const detail = await publicData(
        "/events/" +
          encodeURIComponent(marketId(event.eventId)) +
          "?includeMarkets=true",
        75,
        ctx,
      );
      const hydrated = detail.data.data ?? detail.data;
      if (
        hydrated.eventId !== event.eventId ||
        !Array.isArray(hydrated.markets)
      ) {
        fail("Event data could not be validated.", 502, "upstream_shape");
      }
      eventMarkets(hydrated, detail.observedAt, byId);
      hasSuccess = true;
    } catch (error) {
      incomplete = true;
      failure = error;
      if (error.status === 429) break;
    }
  }
  if (!hasSuccess && failure) throw failure;
  const groups = new Map();
  for (const market of byId.values()) {
    const key = market.eventId || market.id;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(market);
  }
  const ranked = [];
  const maxPerEvent = q ? 12 : 5;
  for (let i = 0; i < maxPerEvent; i++) {
    for (const group of groups.values()) if (group[i]) ranked.push(group[i]);
  }
  return {
    markets: ranked.slice(0, 60),
    source: "Jupiter Prediction",
    fetchedAt: observedAt,
    cacheSeconds: 75,
    incomplete,
    hasMore: q
      ? rankedEvents.length > (page + 1) * 4
      : items.length === 12 && page < 20,
  };
}
