import { fail } from "./domain.mjs";

// A browser-supplied Jupiter quote is untrusted. Everything in it is checked
// against evidence the Worker obtained itself (provider market price, Helius
// chain state and simulation, the decoded transaction) before a ticket exists.

// Jupiter's create_order instruction (discriminator 96ed113d3bc07c34), decoded
// from 52 finalized mainnet orders joined to Jupiter's own order history, all
// exactly 109 bytes. Borsh layout, little-endian:
//    0  8  discriminator
//    8  4  u32 = 32          12 32  externalOrderId (ASCII hex)
//   44  4  u32 = 32          48 32  marketIdHash (ASCII hex; Jupiter's Position.marketIdHash)
//   80  1  isYes (0|1)       81  1  isBuy (1)
//   82  8  contractsMicro    90  8  max fill price (micro USD, <= quoted maxBuyPrice)
//   98  8  deposit (equals the escrow credit)         106 3  zero
// A second buy discriminator (8d3625cfedd2fad7, 12 accounts) also exists; it is
// not accepted here.
const INSTRUCTION_LENGTH = 109;
// Exact key set of execution.context. The official reference only specifies
// `type` ("create_order" for keeper-filled orders) and calls the rest opaque;
// a real build response has never been observable without a funded wallet, so
// the key set stays unpinned and browser quotes remain non-executable.
export const CONTEXT_KEYS = null;

const ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const REQUEST_ID = /^[A-Za-z0-9_\-+/=]{8,200}$/;
const PRICE_TOLERANCE_BPS = 2000n;
const PRICE_TOLERANCE_FLOOR = 10000n;
const MAX_BLOCKS_AHEAD = 300;

const reject = (message, code = "quote_mismatch") => fail(message, 409, code);

export function providerRequestId(value) {
  return typeof value === "string" && REQUEST_ID.test(value) ? value : null;
}

// Prices, cost, fee and quantity must agree with each other and with the
// provider price the Worker fetched, not just with the browser's own JSON.
export function checkEconomics({ cost, fee, maxPrice, contractsMicro, payout, marketPrice }) {
  const [c, f, p, n, w, m] = [cost, fee, maxPrice, contractsMicro, payout, marketPrice].map(
    (v) => (Number.isSafeInteger(v) ? BigInt(v) : null),
  );
  if ([c, f, p, n, w, m].includes(null) || n <= 0n || m <= 0n)
    reject("The quote is missing verifiable price or quantity fields.");
  // Each contract settles at exactly one dollar.
  if (w !== n) reject("The quoted payout does not equal the quoted contracts.");
  // The quote cannot cost more than contracts at the protected price (plus fee).
  if (c > (n * p) / 1000000n + f + 1n)
    reject("The quoted cost exceeds the protected price for the quoted contracts.");
  const slack = (m * PRICE_TOLERANCE_BPS) / 10000n;
  const band = slack > PRICE_TOLERANCE_FLOOR ? slack : PRICE_TOLERANCE_FLOOR;
  if (p > m + band)
    reject("The protected price is above the current provider price.", "price_moved");
  const average = (c * 1000000n) / n;
  if (average + band < m || average > p + 1n)
    reject("The quoted average price is outside the current provider price.", "price_moved");
}

// The simulated wallet debit, escrow credit and quoted amounts must reconcile.
// When the wallet pays USDC, Jupiter swaps into JupUSD inside the transaction.
// In 23 observed finalized USDC buys the escrow received 99.885%-99.920% of the
// USDC debited, and in JupUSD-funded buys exactly 100%. Escrow therefore never
// exceeds spend, and the shortfall is bounded by the quoted fee or 0.5% of
// spend, whichever is larger (more than four times the observed haircut).
export function checkSettlement({ spend, escrow, cost, fee, amount }) {
  const [s, e, c, f, a] = [spend, escrow, cost, fee, amount].map((v) =>
    Number.isSafeInteger(v) ? BigInt(v) : null,
  );
  if ([s, e, c, f, a].includes(null) || s <= 0n || e <= 0n)
    reject("The simulated settlement could not be reconciled.");
  const slack = f > s / 200n ? f : s / 200n;
  if (s > a || s < c || e > s || s - e > slack)
    reject("Simulated spend and escrow do not match the quoted cost, fee and budget.");
}

// Blockhash validity comes from the chain, not from the quote.
export function checkExpiry({ height, lastValid, blockhashValid }) {
  if (
    blockhashValid !== true ||
    !Number.isSafeInteger(height) ||
    !Number.isSafeInteger(lastValid) ||
    height >= lastValid ||
    lastValid - height > MAX_BLOCKS_AHEAD
  )
    reject("The quote's expiry could not be verified on-chain.", "quote_expired");
}

// Execution context is forwarded to Jupiter verbatim, so it must be small,
// plain data, and any address inside it must be an account in the decoded
// transaction.
export function checkContext(context, accounts) {
  const known = new Set(accounts);
  const walk = (value, depth) => {
    if (depth > 4) reject("The execution context is too deeply nested.");
    if (value === null || ["number", "boolean"].includes(typeof value)) return;
    if (typeof value === "string") {
      if (ADDRESS.test(value) && !known.has(value))
        reject("The execution context references an account outside the transaction.");
      return;
    }
    if (Array.isArray(value)) return value.forEach((v) => walk(v, depth + 1));
    if (typeof value === "object") return Object.values(value).forEach((v) => walk(v, depth + 1));
    reject("The execution context contains unsupported data.");
  };
  if (!context || typeof context !== "object" || Array.isArray(context) || JSON.stringify(context).length > 4096)
    reject("The execution context is missing or oversized.");
  walk(context, 0);
}

const HEX32 = /^[0-9a-f]{32}$/;
const ascii = (bytes) => String.fromCharCode(...bytes);

// Strict decoder: any deviation from the observed shape is a rejection.
export function decodeCreateOrder(data) {
  if (data.length !== INSTRUCTION_LENGTH) reject("The instruction has an unexpected size.");
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const out = {
    externalOrderId: ascii(data.slice(12, 44)),
    marketIdHash: ascii(data.slice(48, 80)),
    isYes: data[80] === 1 ? true : data[80] === 0 ? false : null,
    isBuy: data[81] === 1,
    contractsMicro: view.getBigUint64(82, true),
    price: view.getBigUint64(90, true),
    deposit: view.getBigUint64(98, true),
  };
  if (
    view.getUint32(8, true) !== 32 ||
    view.getUint32(44, true) !== 32 ||
    !HEX32.test(out.externalOrderId) ||
    !HEX32.test(out.marketIdHash) ||
    out.isYes === null ||
    !out.isBuy ||
    data[106] || data[107] || data[108]
  )
    reject("The instruction does not match the observed Jupiter order layout.");
  return out;
}

// The instruction arguments must equal what was quoted and what the simulation
// actually did. `deposit` is the simulated escrow credit, `budget` the user's
// requested amount, `contracts` and `maxPrice` come from the quote.
export function bindInstruction(data, { isYes, contracts, maxPrice, deposit, budget, externalOrderId }) {
  const ix = decodeCreateOrder(data);
  const dataHex = Array.from(data, (b) => b.toString(16).padStart(2, "0")).join("");
  const [c, p, d, g] = [contracts, maxPrice, deposit, budget].map((v) =>
    Number.isSafeInteger(v) ? BigInt(v) : null,
  );
  if (
    [c, p, d, g].includes(null) ||
    ix.isYes !== isYes ||
    ix.contractsMicro !== c ||
    ix.price <= 0n ||
    ix.price > p ||
    ix.deposit !== d ||
    ix.deposit > g ||
    (ix.contractsMicro * ix.price) / 1000000n > ix.deposit ||
    (typeof externalOrderId === "string" && externalOrderId !== ix.externalOrderId)
  )
    reject("The instruction arguments do not match the reviewed order.");
  return { verified: true, dataHex, length: data.length, marketIdHash: ix.marketIdHash, externalOrderId: ix.externalOrderId };
}

// The on-chain market string must equal the hash Jupiter publishes for the
// provider market, resolved independently of this quote. Unresolved means
// unverified, never assumed.
export function bindIdentity(marketIdHash, expectedHash) {
  if (typeof expectedHash !== "string" || !HEX32.test(expectedHash)) return false;
  if (marketIdHash !== expectedHash)
    reject("The transaction market does not match the provider market.");
  return true;
}

// `type` is the one officially specified field. Unknown keys stay unverified.
export function bindContextSchema(context, keys = CONTEXT_KEYS) {
  if (context?.type !== "create_order") reject("The execution context is not a keeper order context.");
  if (!keys) return false;
  if (Object.keys(context).sort().join(",") !== [...keys].sort().join(","))
    reject("The execution context does not have the verified shape.");
  return true;
}

// Raw material for an owner-only diagnostic: no transaction bytes, only the
// single Prediction instruction's data, its account keys, the program-owned
// account state the simulation wrote, and the execution context.
export function diagnostic({ market, isYes, quote, capture, requestId, expectedHash = null }) {
  const accounts = capture.programAccounts ?? [];
  let decoded = null;
  try {
    const ix = decodeCreateOrder(capture.instructionData);
    decoded = { ...ix, contractsMicro: String(ix.contractsMicro), price: String(ix.price), deposit: String(ix.deposit) };
  } catch {}
  return {
    providerRequestId: requestId,
    market: { id: market.id, isYes },
    expectedMarketIdHash: expectedHash,
    quoted: {
      cost: quote.order?.orderCostUsd,
      fee: quote.order?.estimatedTotalFeeUsd,
      maxPrice: quote.order?.maxBuyPriceUsd,
      contractsMicro: quote.order?.contractsMicro,
      payout: quote.order?.payoutUsd,
      externalOrderId: quote.externalOrderId ?? null,
      order: quote.order?.orderPubkey,
      position: quote.order?.positionPubkey,
      escrow: quote.order?.orderAtaPubkey,
    },
    instruction: capture.instructionData
      ? {
          dataHex: Array.from(capture.instructionData.slice(0, 256), (b) => b.toString(16).padStart(2, "0")).join(""),
          length: capture.instructionData.length,
          keys: capture.instructionKeys,
          decoded,
        }
      : null,
    context: quote.execution?.context ?? null,
    programAccounts: accounts.map((a) => ({
      key: a.key,
      instructionIndex: (capture.instructionKeys ?? []).indexOf(a.key),
      length: a.data.length,
      dataHex: Array.from(a.data.slice(0, 512), (b) => b.toString(16).padStart(2, "0")).join(""),
    })),
  };
}
