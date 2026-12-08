// Compare owner diagnostics captured one controlled parameter at a time.
// Usage: node scripts/layout-diff.mjs samples.json
// samples.json: [{ "label": "...", "diagnostic": <copied diagnostic JSON> }, ...]
// Prints, for each pair, which parameters differ and which instruction and
// program-account byte offsets changed. It only reports observations; pinning a
// layout still needs several confirming pairs and unit tests from real samples.
import { readFileSync } from "node:fs";

const samples = JSON.parse(readFileSync(process.argv[2], "utf8"));
const bytes = (hex) => hex.match(/../g) ?? [];
const params = (d) => ({
  market: d.market.id,
  side: d.market.isYes ? "yes" : "no",
  cost: d.quoted.cost,
  contracts: d.quoted.contractsMicro,
  maxPrice: d.quoted.maxPrice,
});
const changed = (a, b) => {
  const left = bytes(a),
    right = bytes(b);
  const out = [];
  for (let i = 0; i < Math.max(left.length, right.length); i++)
    if (left[i] !== right[i]) out.push(i);
  return out;
};
const ranges = (list) =>
  list.reduce((acc, n) => {
    const last = acc[acc.length - 1];
    if (last && n === last[1] + 1) last[1] = n;
    else acc.push([n, n]);
    return acc;
  }, []).map(([a, b]) => (a === b ? a : a + "-" + b));

for (let i = 0; i < samples.length; i++) {
  for (let j = i + 1; j < samples.length; j++) {
    const a = samples[i].diagnostic,
      b = samples[j].diagnostic;
    const pa = params(a),
      pb = params(b);
    const differing = Object.keys(pa).filter((k) => pa[k] !== pb[k]);
    console.log("\n" + samples[i].label + "  vs  " + samples[j].label);
    console.log("  differing quoted parameters:", differing.join(", ") || "none");
    if (differing.length > 1)
      console.log("  NOTE: more than one parameter differs; offsets are ambiguous.");
    console.log(
      "  instruction bytes changed:",
      ranges(changed(a.instruction?.dataHex ?? "", b.instruction?.dataHex ?? "")).join(", ") || "none",
    );
    // Order and position addresses are new per quote, so pair accounts by their
    // index in the instruction.
    const slots = new Set([...a.programAccounts, ...b.programAccounts].map((x) => x.instructionIndex));
    for (const slot of slots) {
      const left = a.programAccounts.find((x) => x.instructionIndex === slot)?.dataHex ?? "";
      const right = b.programAccounts.find((x) => x.instructionIndex === slot)?.dataHex ?? "";
      console.log("  instruction account #" + slot, "bytes changed:", ranges(changed(left, right)).join(", ") || "none");
    }
    console.log("  markers:", JSON.stringify(a.markers), "|", JSON.stringify(b.markers));
    console.log("  context keys:", Object.keys(a.context ?? {}).join(","), "|", Object.keys(b.context ?? {}).join(","));
  }
}
