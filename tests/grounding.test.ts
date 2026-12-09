import test from "node:test";
import assert from "node:assert/strict";
import { writeMemo } from "../lib/memo";
import { assess } from "../lib/risk";
import { signUnlock, verifyUnlockValue } from "../lib/session";
import { extractAddress } from "../lib/agent";
import type { Fact, TokenBundle } from "../lib/types";

const now = new Date("2026-12-08T00:00:00.000Z").toISOString();

function fact(id: string, label: string, display: string, raw: number, endpoint = "/coins/x"): Fact {
  return { id, label, display, raw, endpoint, url: "https://api.coingecko.com/api/v3" + endpoint, fetchedAt: now };
}

function bundleWith(facts: Fact[]): TokenBundle {
  return {
    query: "TEST",
    coinId: "test",
    name: "Test Token",
    symbol: "TEST",
    image: null,
    mint: "So11111111111111111111111111111111111111112",
    coinPage: "https://www.coingecko.com/en/coins/test",
    rank: 900,
    categories: ["Meme"],
    facts,
    findings: [],
    sources: facts.map((f) => ({ label: f.label, endpoint: f.endpoint, url: f.url })),
    pools: [],
    holders: [],
    security: [],
    flow: null,
    warnings: [],
    fetchedAt: now,
  };
}

const numbersIn = (text: string): string[] => text.replace(/\[\[[A-Z]\d+\]\]/g, " ").match(/\d+(?:[.,]\d+)?/g) ?? [];

const rich = [
  fact("F1", "Price", "$0.00000194", 0.00000194),
  fact("F2", "Market cap", "$170.33M", 170_330_000),
  fact("F3", "Fully diluted valuation", "$170.33M", 170_330_000),
  fact("F4", "Volume, one day", "$19.79M", 19_790_000),
  fact("F5", "Change, one day", "-1.7%", -1.7),
  fact("F6", "Change, seven days", "-11.2%", -11.2),
  fact("F7", "Change, thirty days", "-30.6%", -30.6),
  fact("F8", "Below all-time high", "-96.7%", -96.7),
  fact("F9", "Circulating supply", "100.0% of 88.00T tokens", 99.99),
  fact("F10", "Pool liquidity", "$8.10M", 8_100_000),
  fact("F11", "Top-ten holders", "41.2% of supply", 41.2),
  fact("F12", "Mint authority", "revoked", 0),
  fact("F13", "Freeze authority", "revoked", 0),
  fact("F14", "Trading history", "1,240 days", 1240),
  fact("F15", "Turnover", "11.6% of market cap per day", 11.6),
  fact("F16", "Liquidity vs market cap", "4.8%", 4.8),
  fact("F17", "CoinGecko rank", "#155", 155),
  fact("F18", "Realised volatility, thirty days", "92% annualised", 92),
  fact("F19", "Largest pool", "BONK/SOL holds $5.00M", 5_000_000),
];

test("every number in a generated memo traces back to a cited fact", () => {
  const memo = writeMemo(bundleWith(rich));
  const text = memo.sections.map((s) => s.heading + " " + s.body).join(" ");
  const allowed = memo.facts.map((f) => f.display).join(" ") + " " + memo.facts.map((f) => f.id).join(" ");
  const orphans = numbersIn(text).filter((n) => !allowed.includes(n));
  assert.deepEqual(orphans, [], "memo contains numbers with no fact behind them: " + orphans.join(", "));
});

test("a memo with no data is marked unrated rather than clean", () => {
  const memo = writeMemo(bundleWith([]));
  assert.equal(memo.verdict.grade, "Unrated");
  assert.match(memo.verdict.headline, /too little|warning/i);
});

test("live mint authority produces a high-severity finding", () => {
  const result = assess({
    liquidityUsd: 1_000_000,
    marketCap: 10_000_000,
    fdv: 10_000_000,
    volume24h: 100_000,
    top10Pct: 70,
    mintAuthority: "yes",
    freezeAuthority: "yes",
    drawdownFromAth: -20,
    ageDays: 400,
    volatility30d: 80,
    holderCount: null,
    anomalousSwaps: 0,
    priceChange7d: 1,
    priceChange30d: 2,
  });
  const titles = result.findings.map((f) => f.title);
  assert.ok(titles.includes("Mint authority is still live"));
  assert.ok(result.score < 35);
  assert.equal(result.grade, "Avoid");
});

test("paywall unlock tokens are signed and bound to one mint", () => {
  const mint = "So11111111111111111111111111111111111111112";
  const token = signUnlock(mint, "5VERYfakesignature");
  assert.equal(verifyUnlockValue(token, mint), true);
  assert.equal(verifyUnlockValue(token, "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263"), false);
  assert.equal(verifyUnlockValue(token + "x", mint), false);
  assert.equal(verifyUnlockValue(undefined, mint), false);
});

test("addresses are extracted from pasted explorer links", () => {
  assert.equal(
    extractAddress("https://solscan.io/token/DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263"),
    "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263",
  );
  assert.equal(extractAddress("BONK"), null);
});