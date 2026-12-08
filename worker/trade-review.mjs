import { encode58, fail, readShort, to64, wireTransaction } from "./domain.mjs";

export const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const JUPUSD_MINT = "JuprjznTrTSp2UFa3ZBUFgwdAmtZCq4MQCwysN55USD";
export const TOKEN_PROGRAM = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
const TOKEN_2022_PROGRAM = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";
const ASSOCIATED_TOKEN_PROGRAM = "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL";
const LOOKUP_TABLE_PROGRAM = "AddressLookupTab1e1111111111111111111111111";
const COMPUTE_BUDGET_PROGRAM = "ComputeBudget111111111111111111111111111111";
const JUPITER_SWAP_PROGRAM = "JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4";
// Observed on finalized Jupiter Prediction order and market-result transactions.
const PREDICTION_PROGRAM = "3ZZuTbwC6aJbvteyVxXUS7gtFYdf7AuXeitx6VyvjvUp";
const CREATE_ORDER = "96ed113d3bc07c34";
const CLAIM_PAYOUT = "8dcd63cb8ee757e2";
const collateralMints = new Set([USDC_MINT, JUPUSD_MINT]);

function mismatch(message) {
  fail(message, 502, "transaction_review_failed");
}

async function decodeMessage(message, rpc) {
  let offset = message[0] === 128 ? 1 : 0;
  const versioned = offset === 1;
  const [signers, readOnlySigners, readOnlyUnsigned] = message.slice(
    offset,
    offset + 3,
  );
  offset += 3;
  function read(count) {
    if (offset + count > message.length)
      mismatch("The quote contains an incomplete Solana message.");
    const data = message.slice(offset, offset + count);
    offset += count;
    return data;
  }
  function size() {
    const count = readShort(message, offset);
    offset = count.next;
    return count.value;
  }
  const count = size();
  if (readOnlySigners > signers || readOnlyUnsigned > count - signers)
    mismatch("The quote contains invalid account permissions.");
  const accounts = Array.from({ length: count }, (_, i) => ({
    key: encode58(read(32)),
    writable:
      i < signers
        ? i < signers - readOnlySigners
        : i < count - readOnlyUnsigned,
  }));
  read(32);
  const instructions = Array.from({ length: size() }, () => ({
    program: read(1)[0],
    accounts: read(size()),
    data: read(size()),
  }));
  const tables = versioned
    ? Array.from({ length: size() }, () => ({
        key: encode58(read(32)),
        writable: read(size()),
        readonly: read(size()),
      }))
    : [];
  if (offset !== message.length || tables.length > 8)
    mismatch("The quote contains an unsupported Solana account layout.");
  if (tables.length) {
    const data = await rpc("getMultipleAccounts", [
      tables.map((table) => table.key),
      { encoding: "base64", commitment: "confirmed" },
    ]);
    if (data?.value?.length !== tables.length)
      mismatch("Quote address tables are unavailable.");
    const resolved = tables.map((table, i) => {
      const account = data.value[i];
      if (
        account?.owner !== LOOKUP_TABLE_PROGRAM ||
        !Array.isArray(account.data)
      )
        mismatch("The quote references an invalid address table.");
      const bytes = Uint8Array.from(atob(account.data[0]), (c) =>
        c.charCodeAt(0),
      );
      if (bytes.length < 56 || (bytes.length - 56) % 32 || bytes[0] !== 1)
        mismatch("The quote references an invalid address table.");
      return { ...table, bytes };
    });
    for (const [role, writable] of [
      ["writable", true],
      ["readonly", false],
    ]) {
      for (const table of resolved) {
        for (const index of table[role]) {
          const start = 56 + index * 32;
          if (start + 32 > table.bytes.length)
            mismatch("The quote references an unknown lookup account.");
          accounts.push({
            key: encode58(table.bytes.slice(start, start + 32)),
            writable,
          });
        }
      }
    }
  }
  if (
    accounts.length > 128 ||
    new Set(accounts.map((a) => a.key)).size !== accounts.length
  )
    mismatch("The quote contains ambiguous Solana accounts.");
  return {
    accounts,
    signers: accounts.slice(0, signers).map((a) => a.key),
    instructions: instructions.map((instruction) => {
      const program = accounts[instruction.program]?.key;
      const keys = Array.from(instruction.accounts, (i) => accounts[i]?.key);
      if (!program || keys.some((key) => !key))
        mismatch("The quote references an unknown instruction account.");
      return { program, keys, data: instruction.data };
    }),
  };
}

function token(account) {
  if (![TOKEN_PROGRAM, TOKEN_2022_PROGRAM].includes(account?.owner))
    return null;
  const info = account?.data?.parsed?.info;
  const amount = info?.tokenAmount?.amount;
  if (
    !info ||
    typeof info.owner !== "string" ||
    typeof info.mint !== "string" ||
    typeof amount !== "string" ||
    !/^\d{1,20}$/.test(amount)
  )
    return null;
  return { owner: info.owner, mint: info.mint, amount: BigInt(amount) };
}

function walletTokenDiff(addresses, before, after, wallet) {
  const changes = new Map();
  for (let i = 0; i < addresses.length; i++) {
    const left = token(before[i]),
      right = token(after[i]);
    if (left?.owner !== wallet && right?.owner !== wallet) continue;
    if (
      left &&
      right &&
      (left.owner !== right.owner || left.mint !== right.mint)
    )
      mismatch("The quote changes ownership of a wallet token account.");
    const mint = left?.mint ?? right.mint;
    changes.set(
      mint,
      (changes.get(mint) ?? 0n) + (right?.amount ?? 0n) - (left?.amount ?? 0n),
    );
  }
  return changes;
}

export async function inspectTradeTransaction(
  quote,
  { action, wallet, summary, rpc, capture = {} },
) {
  const { message, blockhash } = wireTransaction(quote.transaction, wallet);
  const decoded = await decodeMessage(message, rpc);
  if (
    decoded.accounts[0]?.key !== wallet ||
    decoded.signers.length !== 1 ||
    (Array.isArray(quote.requiredSigners) &&
      (quote.requiredSigners.length !== 1 ||
        quote.requiredSigners[0] !== wallet))
  ) {
    mismatch(
      "The quote does not have the expected wallet signer and fee payer.",
    );
  }
  const extraPrograms = new Set([
    COMPUTE_BUDGET_PROGRAM,
    ASSOCIATED_TOKEN_PROGRAM,
  ]);
  if (action === "buy") extraPrograms.add(JUPITER_SWAP_PROGRAM);
  const matches = decoded.instructions.filter(
    (instruction) => instruction.program === PREDICTION_PROGRAM,
  );
  if (
    matches.length !== 1 ||
    decoded.instructions.some(
      (instruction) =>
        instruction.program !== PREDICTION_PROGRAM &&
        !extraPrograms.has(instruction.program),
    )
  ) {
    mismatch(
      "The quote contains instructions outside the observed Jupiter Prediction flow.",
    );
  }
  const instruction = matches[0];
  // Recorded before any RPC, so diagnostics survive a later simulation failure.
  capture.instructionData = instruction.data;
  capture.instructionKeys = instruction.keys;
  const discriminator = Array.from(instruction.data.slice(0, 8), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
  const [payer, owner, , , position, order, , walletToken, mint, escrow] =
    instruction.keys;
  const claiming = action === "claim";
  const expectedDiscriminator = claiming ? CLAIM_PAYOUT : CREATE_ORDER;
  if (
    payer !== wallet ||
    discriminator !== expectedDiscriminator ||
    (claiming
      ? instruction.keys.length !== 7 ||
        instruction.keys[2] !== summary.positionPubkey
      : instruction.keys.length !== 13 ||
        owner !== wallet ||
        position !== summary.positionPubkey ||
        order !== quote.order?.orderPubkey ||
        escrow !== quote.order?.orderAtaPubkey ||
        !collateralMints.has(mint) ||
        instruction.keys[10] !== TOKEN_PROGRAM)
  ) {
    mismatch(
      "The Jupiter instruction does not match the reviewed order or position.",
    );
  }
  const destination = claiming
    ? instruction.keys[4]
    : action === "buy"
      ? escrow
      : walletToken;
  const addresses = decoded.accounts
    .filter((account) => account.writable)
    .map((account) => account.key);
  if (!addresses.includes(destination) || addresses.length > 64)
    mismatch("The quote has an unsupported settlement account layout.");

  const [pre, fee, simulation] = await Promise.all([
    rpc("getMultipleAccounts", [
      addresses,
      { encoding: "jsonParsed", commitment: "confirmed" },
    ]),
    rpc("getFeeForMessage", [to64(message), { commitment: "confirmed" }]),
    rpc("simulateTransaction", [
      quote.transaction,
      {
        encoding: "base64",
        commitment: "confirmed",
        sigVerify: false,
        replaceRecentBlockhash: false,
        accounts: { addresses, encoding: "jsonParsed" },
      },
    ]),
  ]);
  const post = simulation?.value;
  if (
    post?.err ||
    !Number.isSafeInteger(fee?.value) ||
    fee.value < 0 ||
    pre?.value?.length !== addresses.length ||
    post?.accounts?.length !== addresses.length
  ) {
    mismatch(
      "The unchanged unsigned transaction could not be simulated. Refresh the quote and check wallet funding.",
    );
  }
  capture.programAccounts = addresses.flatMap((key, i) => {
    const account = post.accounts[i];
    return account?.owner === PREDICTION_PROGRAM && Array.isArray(account.data)
      ? [{ key, data: Uint8Array.from(atob(account.data[0]), (c) => c.charCodeAt(0)) }]
      : [];
  });
  capture.accounts = decoded.accounts.map((a) => a.key);
  const index = addresses.indexOf(destination);
  const settled = token(post.accounts[index]);
  if (
    !settled ||
    settled.owner !== (action === "buy" ? order : wallet) ||
    !collateralMints.has(settled.mint) ||
    (!claiming && settled.mint !== mint)
  ) {
    mismatch(
      "Simulation could not verify the settlement token account and its owner.",
    );
  }
  const changes = walletTokenDiff(addresses, pre.value, post.accounts, wallet);
  if (
    [...changes].some(
      ([asset, quantity]) =>
        quantity < 0n && (action !== "buy" || asset !== USDC_MINT),
    )
  ) {
    mismatch("The transaction spends a token outside the reviewed budget.");
  }
  const spend = -(changes.get(USDC_MINT) ?? 0n);
  if (
    action === "buy" &&
    (spend <= 0n ||
      spend > BigInt(summary.depositAmount) ||
      settled.amount <= (token(pre.value[index])?.amount ?? 0n))
  )
    mismatch(
      "Simulation could not verify the USDC budget and order escrow deposit.",
    );
  if (
    claiming &&
    settled.amount - (token(pre.value[index])?.amount ?? 0n) !==
      BigInt(summary.payout)
  ) {
    mismatch("The simulated payout does not match the reviewed claim amount.");
  }
  const walletIndex = addresses.indexOf(wallet);
  const debit =
    (pre.value[walletIndex]?.lamports ?? NaN) -
    (post.accounts[walletIndex]?.lamports ?? NaN);
  if (!Number.isSafeInteger(debit) || debit < fee.value)
    mismatch("Simulation did not establish the wallet fee and rent debit.");
  return {
    feePayer: wallet,
    networkFeeLamports: fee.value,
    simulatedSolDebitLamports: debit,
    simulatedUsdcSpendMicros: action === "buy" ? Number(spend) : null,
    escrowCreditMicros:
      action === "buy"
        ? Number(settled.amount - (token(pre.value[index])?.amount ?? 0n))
        : null,
    // Decoded evidence for independent binding; stripped before any response.
    accounts: decoded.accounts.map((account) => account.key),
    instructionData: instruction.data,
    program: PREDICTION_PROGRAM,
    instruction: claiming ? "Claim payout" : "Create keeper order",
    destination,
    destinationOwner: settled.owner,
    settlementMint: settled.mint,
    blockhash,
    settlesLater: action === "sell",
  };
}
