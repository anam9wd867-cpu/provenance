import test from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_POLICY, evaluateEntry, evaluateExit, type EntryContext } from "../lib/policy";
import type { RiskInput } from "../lib/risk";

const healthy: RiskInput = {
  liquidityUsd: 5_000_000,
  marketCap: 50_000_000,
  fdv: 50_000_000,
  volume24h: 2_000_000,
  top10Pct: 40,
  mintAuthority: null,
  freezeAuthority: null,
  drawdownFromAth: -40,
  ageDays: 900,
  volatility30d: 60,
  holderCount: 200_000,
  anomalousSwaps: 0,
  priceChange7d: 2,
  priceChange30d: 4,
};

function ctx(over: Partial<EntryContext> = {}): EntryContext {
  return {
    assessment: { score: 78, grade: "Clean", headline: "", findings: [] },
    riskInput: healthy,
    positionUsd: 1,
    exposureUsd: 0,
    solBalance: 0.15,
    execPriceUsd: 1.0003,
    referenceUsd: 1,
    ratioToReference: 1.0003,
    impactPct: 0.02,
    staleFlowMinutes: 12,
    ...over,
  };
}

test("a healthy token with a tight quote passes every gate", () => {
  const decision = evaluateEntry(ctx());
  assert.equal(decision.action, "buy");
  assert.deepEqual(decision.blockedBy, []);
  assert.ok(decision.gates.every((g) => g.ok));
});

test("a live mint authority blocks the trade regardless of score", () => {
  const decision = evaluateEntry(ctx({ riskInput: { ...healthy, mintAuthority: "yes" } }));
  assert.equal(decision.action, "hold");
  assert.ok(decision.blockedBy.includes("mint"));
});

test("a fill far from the CoinGecko price is blocked", () => {
  const decision = evaluateEntry(ctx({ execPriceUsd: 1.02, ratioToReference: 1.02 }));
  assert.equal(decision.action, "hold");
  assert.ok(decision.blockedBy.includes("price"));
});

test("missing data never reads as safe", () => {
  const decision = evaluateEntry(ctx({ execPriceUsd: null, ratioToReference: null, impactPct: null, staleFlowMinutes: null, riskInput: { ...healthy, liquidityUsd: null } }));
  assert.equal(decision.action, "hold");
  assert.ok(decision.blockedBy.includes("liquidity"));
  assert.ok(decision.blockedBy.includes("price"));
  assert.ok(decision.blockedBy.includes("flow"));
});

test("position and exposure caps are enforced", () => {
  const decision = evaluateEntry(ctx({ exposureUsd: 2 }));
  assert.equal(decision.action, "hold");
  assert.ok(decision.blockedBy.includes("size"));
});

test("the SOL reserve gate stops an empty wallet", () => {
  const decision = evaluateEntry(ctx({ solBalance: 0.01 }));
  assert.ok(decision.blockedBy.includes("reserve"));
});

test("exits fire on target, stop and time, never on grade", () => {
  const opened = new Date(Date.now() - 60 * 60_000).toISOString();
  assert.equal(evaluateExit({ entryPrice: 1, openedAt: opened }, 1.3, DEFAULT_POLICY).exit, true);
  assert.equal(evaluateExit({ entryPrice: 1, openedAt: opened }, 0.8, DEFAULT_POLICY).exit, true);
  assert.equal(evaluateExit({ entryPrice: 1, openedAt: opened }, 1.02, DEFAULT_POLICY).exit, false);
  const old = new Date(Date.now() - 400 * 60_000).toISOString();
  assert.equal(evaluateExit({ entryPrice: 1, openedAt: old }, 1.01, DEFAULT_POLICY).exit, true);
});