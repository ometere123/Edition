import { allocate, fail, micros, validateThesis } from "./domain.mjs";

export function thesisDraft(input, edition) {
  const budgetMicros = micros(input.budgetMicros, {
    min: 1,
    max: 1_000_000_000,
  });
  if (budgetMicros === null)
    fail("Choose a budget between $0.000001 and $1,000.");
  const legs = validateThesis(input.legs);
  if (
    legs.length !== edition.questions.length ||
    legs.some((leg, i) => leg.marketId !== edition.questions[i].marketId)
  ) {
    fail("Choose an allocation for every question in this edition.");
  }
  const allocations = allocate(budgetMicros, legs);
  return {
    budgetMicros,
    legs: legs.map(({ marketId, side, weight, probability }, i) => ({
      marketId,
      side,
      weight,
      probability,
      allocationMicros: allocations[i],
    })),
  };
}

export function fromThesisRow(row) {
  return {
    editionId: row.edition,
    budgetMicros: row.budget_micros,
    legs: JSON.parse(row.legs),
    version: row.version,
    created: row.created,
    updated: row.updated,
  };
}

export function feeAdjustedBreakeven({ cost, fee, payout }) {
  if (
    ![cost, fee, payout].every(Number.isSafeInteger) ||
    cost < 0 ||
    fee < 0 ||
    payout <= 0
  )
    return null;
  return (cost + fee) / payout;
}

const signaturePattern = /^[1-9A-HJ-NP-Za-km-z]{80,90}$/;

export function linkedFill(events, ticket, wallet) {
  const related = events.filter(
    (event) => event.orderPubkey === ticket.order_key,
  );
  const fills = related.filter((event) => event.eventType === "order_filled");
  // Until Jupiter's cumulative-versus-incremental behavior has been validated,
  // show a single evidenced fill only. Repeated fill events require reconciliation.
  if (fills.length !== 1)
    return {
      state:
        fills.length > 1
          ? "ambiguous"
          : related.some((event) => event.eventType === "order_failed")
            ? "order_failed"
            : "awaiting_fill",
    };
  const fill = fills[0];
  const quote = JSON.parse(ticket.quote);
  const contracts = micros(
    fill.filledContractsMicro ?? fill.contractsSettledMicro,
    { min: 1 },
  );
  const notional = micros(fill.totalCostUsd, { min: 1 });
  const fee = micros(fill.feeUsd);
  const avgPrice = micros(fill.avgFillPriceUsd, { min: 1, max: 1_000_000 });
  const orderSize = micros(fill.contractsMicro, { min: 1 });
  if (
    fill.ownerPubkey !== wallet ||
    fill.marketId !== quote.marketId ||
    fill.positionPubkey !== quote.positionPubkey ||
    fill.isBuy !== true ||
    fill.isYes !== quote.isYes ||
    !signaturePattern.test(fill.signature ?? "") ||
    contracts === null ||
    notional === null ||
    fee === null ||
    avgPrice === null ||
    avgPrice > quote.maxPrice ||
    notional + fee > quote.depositAmount ||
    (orderSize !== null && contracts > orderSize)
  )
    return { state: "unverified" };
  const implied = (BigInt(contracts) * BigInt(avgPrice)) / 1_000_000n;
  if (
    implied - BigInt(notional) > BigInt(Math.ceil(contracts / 1_000_000) + 1) ||
    BigInt(notional) - implied > BigInt(Math.ceil(contracts / 1_000_000) + 1)
  )
    return { state: "unverified" };
  return {
    state: "provider_reported_fill",
    contracts,
    notional,
    fee,
    avgPrice,
    isYes: fill.isYes,
    signature: fill.signature,
    positionPubkey: fill.positionPubkey,
    timestamp: fill.timestamp,
    partial: orderSize === null ? null : contracts < orderSize,
  };
}

function identityMatches(event, fill, wallet) {
  return (
    event.ownerPubkey === wallet &&
    event.marketId === fill.marketId &&
    event.positionPubkey === fill.positionPubkey &&
    event.isYes === fill.isYes
  );
}

export function reconcilePositions({
  orders,
  events,
  positions,
  confirmed,
  wallet,
  historyComplete,
}) {
  const groups = new Map();
  for (const order of orders) {
    if (order.fill.state !== "confirmed_fill") continue;
    const fill = {
      ...order.fill,
      marketId: order.marketId,
      orderKey: order.orderKey,
    };
    if (!groups.has(fill.positionPubkey)) groups.set(fill.positionPubkey, []);
    groups.get(fill.positionPubkey).push(fill);
  }

  return Array.from(groups, ([positionPubkey, fills]) => {
    const base = {
      positionPubkey,
      marketId: fills[0].marketId,
      isYes: fills[0].isYes,
    };
    const incomplete = { ...base, state: "unreconciled" };
    if (!historyComplete) return incomplete;
    const acquisitions = new Set(fills.map((fill) => fill.orderKey));
    if (acquisitions.size !== fills.length) return incomplete;
    const relevant = events.filter(
      (event) => event.positionPubkey === positionPubkey,
    );
    if (relevant.some((event) => !identityMatches(event, base, wallet)))
      return incomplete;
    const buys = relevant.filter(
      (event) => event.eventType === "order_filled" && event.isBuy === true,
    );
    if (
      buys.length !== acquisitions.size ||
      buys.some((event) => !acquisitions.has(event.orderPubkey))
    ) {
      return { ...base, state: "mixed_position" };
    }
    const exits = relevant.filter(
      (event) =>
        ["payout_claimed", "position_lost"].includes(event.eventType) ||
        (event.eventType === "order_filled" && event.isBuy !== true),
    );
    const contracts = fills.reduce((sum, fill) => sum + fill.contracts, 0);
    const notional = fills.reduce((sum, fill) => sum + fill.notional, 0);
    const cost = fills.reduce((sum, fill) => sum + fill.notional + fill.fee, 0);
    if (![contracts, notional, cost].every(Number.isSafeInteger))
      return incomplete;
    const current = positions?.find(
      (position) =>
        (position.pubkey ?? position.positionPubkey) === positionPubkey,
    );
    if (exits.length === 0 && current) {
      const owner = current.ownerPubkey ?? current.owner;
      const qty = micros(current.contractsMicro);
      const providerCost = micros(current.totalCostUsd);
      const value = micros(current.valueUsd);
      if (
        owner !== wallet ||
        current.marketId !== base.marketId ||
        current.isYes !== base.isYes ||
        qty !== contracts ||
        ![notional, cost].includes(providerCost) ||
        value === null ||
        current.claimed === true
      )
        return incomplete;
      return {
        ...base,
        state: "open",
        contracts,
        cost,
        value,
        unrealized: value - cost,
      };
    }
    const cashOut = [];
    for (const exit of exits) {
      const quantity = micros(
        exit.eventType === "order_filled"
          ? exit.filledContractsMicro
          : exit.contractsSettledMicro,
        { min: 1 },
      );
      const proceeds =
        exit.eventType === "position_lost"
          ? 0
          : micros(
              exit.eventType === "payout_claimed"
                ? exit.payoutAmountUsd
                : exit.netProceedsUsd,
            );
      if (
        !confirmed.has(exit.signature) ||
        quantity === null ||
        proceeds === null ||
        (exit.eventType === "order_filled" && exit.isBuy !== false)
      )
        return incomplete;
      cashOut.push({ quantity, proceeds, id: exit.id });
    }
    if (new Set(cashOut.map((exit) => exit.id)).size !== cashOut.length)
      return incomplete;
    const closedQty = cashOut.reduce((sum, exit) => sum + exit.quantity, 0);
    const proceeds = cashOut.reduce((sum, exit) => sum + exit.proceeds, 0);
    if (
      closedQty !== contracts ||
      !Number.isSafeInteger(proceeds) ||
      (current && micros(current.contractsMicro) !== 0)
    )
      return incomplete;
    return {
      ...base,
      state: "closed",
      contracts,
      cost,
      proceeds,
      realized: proceeds - cost,
    };
  });
}
