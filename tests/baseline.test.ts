import test from "node:test";
import assert from "node:assert/strict";
import { baselineDecision } from "../lib/baselineMath";
import { evaluateEntry } from "../lib/policy";
import type { EntryContext } from "../lib/policy";
import type { RiskInput } from "../lib/risk";

const risk: RiskInput = {
  liquidityUsd: 2_000,
  marketCap: 40_000_000,
  fdv: 40_000_000,
  volume24h: 3_000,
  top10Pct: 92,
  mintAuthority: "yes",
  freezeAuthority: "yes",
  drawdownFromAth: -93,
  ageDays: 120,
  volatility30d: 140,
  holderCount: 300,
  anomalousSwaps: 9,
  priceChange7d: -30,
  priceChange30d: -70,
};

const hostile: EntryContext = {
  assessment: { score: 12, grade: "Avoid", headline: "", findings: [] },
  riskInput: risk,
  positionUsd: 1,
  exposureUsd: 0,
  solBalance: 0.2,
  execPriceUsd: 0.014,
  referenceUsd: 0.012,
  ratioToReference: 0.014 / 0.012,
  impactPct: 9,
  staleFlowMinutes: 900,
};

test("the benchmark buys the same bad token the agent refuses", () => {
  const decision = evaluateEntry(hostile);
  assert.equal(decision.action, "hold");
  assert.ok(decision.blockedBy.length >= 6, "expected most gates to fire, got " + decision.blockedBy.join(","));

  const baseline = baselineDecision(
    { symbol: "BAD", mint: "badmint", referenceUsd: 0.012, drawdownFromAth: -93 },
    0.014,
    1,
  );
  assert.equal(baseline.symbol, "BAD");
  assert.equal(baseline.costUsd, 1);
  assert.equal(baseline.signature, null, "paper mode never signs");
});

test("a refusal always names the gate and the fact behind it", () => {
  const decision = evaluateEntry(hostile);
  for (const id of decision.blockedBy) {
    const gate = decision.gates.find((g) => g.id === id)!;
    assert.ok(gate, "missing gate " + id);
    assert.equal(gate.ok, false);
    assert.ok(gate.detail.length > 10, "gate " + id + " has no grounded detail");
  }
});