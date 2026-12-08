// Reproduce the instruction-layout evidence from public, read-only data only.
// Usage: node scripts/verify-chain-evidence.mjs [sampleCount]
// Env:   SOLANA_RPC_URL (optional; defaults to the public mainnet RPC)
//
// 1. Recent owners come from Jupiter's public trade feed.
// 2. Jupiter GET /history gives each owner's finalized order_created events with
//    the Solana signature and the authoritative order parameters.
// 3. The finalized transaction is read from Solana, the Prediction program's
//    instruction is extracted, and the Worker's own decoder must reproduce every
//    parameter Jupiter reported. No wallet, key or funds are involved.
import { decodeCreateOrder } from "../worker/quote-evidence.mjs";

const API = "https://api.jup.ag/prediction/v1";
const RPC = process.env.SOLANA_RPC_URL || "https://api.mainnet-beta.solana.com";
const PROGRAM = "3ZZuTbwC6aJbvteyVxXUS7gtFYdf7AuXeitx6VyvjvUp";
const CREATE_ORDER = "96ed113d3bc07c34";
const want = Number(process.argv[2] ?? 20);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const b58 = (bytes) => {
  let n = BigInt("0x" + Buffer.from(bytes).toString("hex")),
    out = "";
  while (n > 0n) (out = ALPHABET[Number(n % 58n)] + out), (n /= 58n);
  return "1".repeat(bytes.findIndex((b) => b) === -1 ? bytes.length : bytes.findIndex((b) => b)) + out;
};

async function get(path) {
  for (let i = 0; i < 4; i++) {
    const response = await fetch(API + path, { headers: { Accept: "application/json" } });
    if (response.ok) return response.json();
    await sleep(1500 * (i + 1));
  }
  throw new Error("Jupiter read failed: " + path);
}
async function rpc(method, params) {
  for (let i = 0; i < 6; i++) {
    const response = await fetch(RPC, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    });
    const body = await response.json().catch(() => null);
    if (body?.result !== undefined) return body.result;
    await sleep(2500 * (i + 1));
  }
  throw new Error("RPC failed: " + method);
}
const shortvec = (bytes, at) => {
  let value = 0,
    shift = 0;
  for (;;) {
    const byte = bytes[at++];
    value |= (byte & 127) << shift;
    shift += 7;
    if (!(byte & 128)) return [value, at];
  }
};

function programInstructions(base64, meta) {
  const raw = Buffer.from(base64, "base64");
  let [signatures, at] = shortvec(raw, 0);
  const message = raw.subarray(at + 64 * signatures);
  let p = message[0] & 128 ? 1 : 0;
  p += 3;
  let count;
  [count, p] = shortvec(message, p);
  const keys = Array.from({ length: count }, (_, i) => b58(message.subarray(p + 32 * i, p + 32 * i + 32)));
  p += 32 * count + 32;
  keys.push(...(meta.loadedAddresses?.writable ?? []), ...(meta.loadedAddresses?.readonly ?? []));
  let n;
  [n, p] = shortvec(message, p);
  const found = [];
  for (let i = 0; i < n; i++) {
    const program = keys[message[p++]];
    let accounts, size;
    [accounts, p] = shortvec(message, p);
    p += accounts;
    [size, p] = shortvec(message, p);
    if (program === PROGRAM) found.push(Uint8Array.from(message.subarray(p, p + size)));
    p += size;
  }
  return found;
}

const trades = (await get("/trades")).data ?? [];
const owners = [...new Set(trades.filter((t) => t.action === "buy").map((t) => t.ownerPubkey))];
const events = [];
for (const owner of owners) {
  const history = (await get("/history?ownerPubkey=" + owner + "&start=0&end=40")).data ?? [];
  events.push(...history.filter((e) => e.eventType === "order_created" && e.isBuy === true));
  await sleep(1200);
  if (events.length >= want * 2) break;
}

const tally = { checked: 0, matched: 0, otherVariant: 0, failures: [] };
const hashes = new Map();
for (const event of events) {
  if (tally.checked >= want) break;
  const tx = await rpc("getTransaction", [event.signature, { encoding: "base64", maxSupportedTransactionVersion: 0, commitment: "finalized" }]);
  await sleep(700);
  if (!tx?.transaction) {
    tally.unavailable = (tally.unavailable ?? 0) + 1;
    continue;
  }
  const found = programInstructions(tx.transaction[0], tx.meta);
  if (found.length !== 1) {
    tally.failures.push(event.signature + ": expected one Prediction instruction, found " + found.length);
    continue;
  }
  if (Buffer.from(found[0].subarray(0, 8)).toString("hex") !== CREATE_ORDER) {
    tally.otherVariant++;
    continue;
  }
  tally.checked++;
  try {
    const ix = decodeCreateOrder(found[0]);
    const problems = [];
    if (ix.externalOrderId !== event.externalOrderId) problems.push("externalOrderId");
    if (ix.isYes !== event.isYes) problems.push("isYes");
    if (String(ix.contractsMicro) !== event.contractsMicro) problems.push("contractsMicro");
    if (String(ix.price) !== event.maxFillPriceUsd) problems.push("price");
    if (ix.price > BigInt(event.maxBuyPriceUsd)) problems.push("price>maxBuy");
    if (String(ix.deposit) !== event.depositAmountUsd) problems.push("deposit");
    if (hashes.has(event.marketId) && hashes.get(event.marketId) !== ix.marketIdHash) problems.push("marketIdHash unstable");
    hashes.set(event.marketId, ix.marketIdHash);
    if (problems.length) tally.failures.push(event.signature + ": " + problems.join(","));
    else tally.matched++;
  } catch (error) {
    tally.failures.push(event.signature + ": " + error.message);
  }
}

// Cross-check the on-chain market string against Jupiter's published Position.marketIdHash.
let identity = 0;
const checkedOwners = new Set();
for (const event of events) {
  if (!hashes.has(event.marketId) || checkedOwners.has(event.ownerPubkey) || identity >= 6) continue;
  checkedOwners.add(event.ownerPubkey);
  const positions = (await get("/positions?ownerPubkey=" + event.ownerPubkey + "&marketId=" + event.marketId)).data ?? [];
  for (const position of positions)
    if (position.marketId === event.marketId && hashes.has(position.marketId)) {
      if (position.marketIdHash === hashes.get(position.marketId)) identity++;
      else tally.failures.push(position.marketId + ": published marketIdHash differs from on-chain");
    }
  await sleep(1200);
}

console.log(JSON.stringify({ rpc: new URL(RPC).host, ...tally, failures: tally.failures.length, publishedHashMatches: identity }, null, 2));
if (tally.failures.length) {
  console.log(tally.failures.slice(0, 10).join("\n"));
  process.exit(1);
}
if (tally.checked === 0) process.exit(2);
