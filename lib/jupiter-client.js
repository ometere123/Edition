import { USDC_MINT } from "../worker/trade-review.mjs";

// Order creation is the one Jupiter call that applies an IP-based regional
// check. It runs from the visitor's own browser so Jupiter evaluates the
// visitor's real network location. A Worker-originated request is evaluated
// as a Cloudflare datacenter address instead. No location data is added or
// altered here. The result is only a quote: the Worker still re-verifies it
// and the wallet owner still signs it.
const BASE = "https://api.jup.ag/prediction/v1";

export async function requestBuyQuote({ owner, marketId, isYes, depositAmount }) {
  // Only a Jupiter Publishable key (safe in public clients) is ever sent from
  // the browser. Any other key shape is ignored, so a server key cannot leak.
  const configured = process.env.NEXT_PUBLIC_JUPITER_CLIENT_KEY?.trim();
  const key = configured?.startsWith("jup_pub_") ? configured : "";
  let response;
  try {
    response = await fetch(BASE + "/orders", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(key ? { "x-api-key": key } : {}),
      },
      body: JSON.stringify({
        ownerPubkey: owner,
        marketId,
        isYes,
        isBuy: true,
        depositAmount: String(depositAmount),
        depositMint: USDC_MINT,
      }),
      signal: AbortSignal.timeout(15000),
      cache: "no-store",
      credentials: "omit",
      referrerPolicy: "no-referrer",
    });
  } catch {
    throw new Error("Jupiter could not be reached from your browser. Try again.");
  }
  const requestId = response.headers.get("x-api-gateway-request-id");
  let data = null;
  try {
    data = await response.json();
  } catch {}
  if (!response.ok) {
    const code = typeof data?.code === "string" ? data.code : "upstream_error";
    const error = new Error(
      code === "unsupported_region"
        ? "Jupiter reports that buying is not available from your network location."
        : typeof data?.message === "string"
          ? data.message.slice(0, 250)
          : "Jupiter rejected the quote request.",
    );
    error.code = code;
    error.status = response.status;
    error.requestId = requestId;
    throw error;
  }
  if (!data || typeof data !== "object") throw new Error("Unexpected Jupiter response.");
  return { quote: data, requestId, status: response.status };
}
