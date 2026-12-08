import { fail } from "./domain.mjs";

// A browser-supplied Jupiter quote is untrusted. Everything in it is checked
// against evidence the Worker obtained itself (provider market price, Helius
// chain state and simulation, the decoded transaction) before a ticket exists.

// Byte layout of Jupiter's create-order instruction arguments, pinned only from
// a genuine observed instruction. Until it is pinned, a browser quote can be
// inspected (unsigned review) but never becomes an executable ticket.
//   { length, fields: { isYes:{offset,type:"bool"}, contracts:{offset,type:"u64"},
//                       maxPrice:{offset,type:"u64"}, deposit:{offset,type:"u64"} } }
export const CREATE_ORDER_LAYOUT = null;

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

// The simulated wallet debit, escrow credit and quoted financial amounts must
// reconcile. Any USDC not reaching escrow must be explained by the quoted fee.
export function checkSettlement({ spend, escrow, cost, fee, amount }) {
  const [s, e, c, f, a] = [spend, escrow, cost, fee, amount].map((v) =>
    Number.isSafeInteger(v) ? BigInt(v) : null,
  );
  if ([s, e, c, f, a].includes(null) || s <= 0n || e <= 0n)
    reject("The simulated settlement could not be reconciled.");
  if (s > a || s < c || e > s || s - e > f)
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

function read(data, { offset, type }) {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  if (type === "bool") return data[offset] === 1 ? true : data[offset] === 0 ? false : null;
  if (type === "u64") return view.getBigUint64(offset, true);
  return null;
}

// Decode the instruction arguments and require them to equal the quote. With
// no pinned layout the result is `verified:false` and the raw bytes are returned
// so a genuine instruction can be reviewed and the layout pinned.
export function bindInstruction(data, expected, layout = CREATE_ORDER_LAYOUT) {
  const dataHex = Array.from(data.slice(0, 256), (b) => b.toString(16).padStart(2, "0")).join("");
  if (!layout) return { verified: false, dataHex, length: data.length };
  if (data.length !== layout.length) reject("The instruction has an unexpected size.");
  for (const [name, field] of Object.entries(layout.fields)) {
    if (field.offset + (field.type === "u64" ? 8 : 1) > data.length)
      reject("The instruction layout does not fit the instruction.");
    const actual = read(data, field);
    const wanted = expected[name];
    if (actual === null || (wanted !== undefined && actual !== (typeof actual === "bigint" ? BigInt(wanted) : wanted)))
      reject("The instruction arguments do not match the reviewed order.");
  }
  return { verified: true, dataHex, length: data.length };
}
