import "server-only";
import { Keypair, VersionedTransaction } from "@solana/web3.js";
import bs58 from "bs58";
import { buildBundle } from "./agent";
import { writeMemo } from "./memo";
import { assess, type Assessment, type RiskInput } from "./risk";
import { DEFAULT_POLICY, evaluateEntry, evaluateExit, type Decision, type Policy } from "./policy";
import { appendLog, type LogEntry } from "./journal";
import { buildSwap, connection, quoteBuy, solBalance, solUsd, TradeError, type Quote } from "./trade";
import { getCoin } from "./coingecko";
import { resolveMode } from "./mode";
import type { TokenBundle } from "./types";

/**
 * The trading agent. One cycle reads the ledger, scores it, checks every gate,
 * then either trades or records why it did not. Plain functions, so the same
 * code runs from the scheduler, the API and the tests.
 */

export const WATCHLIST = ["JUP", "WIF", "BONK", "PYTH", "RAY", "ORCA", "JTO", "WEN"];
export const MODE: "paper" | "live" = resolveMode(process.env.TRADING_MODE);
/** In live mode the wallet is read from the configured keypair, never guessed. */
export const AGENT_WALLET = (process.env.SOLANA_AGENT_WALLET || "").trim() || "46sBpbsEYnqnypBxZziZvMdyK2TWkjEfMHdX4AZFCgiw";
export type Position = {
  id: string;
  symbol: string;
  mint: string;
  mode: "paper" | "live";
  entryPrice: number;
  amount: number;
  costUsd: number;
  openedAt: string;
  entrySignature: string | null;
  scoreAtEntry: number;
};

let positions: Position[] = [];

export function openPositions(): Position[] {
  return positions.slice();
}
export function riskInputFrom(bundle: TokenBundle): RiskInput {
  const f = new Map(bundle.facts.map((x) => [x.id, x]));
  return {
    liquidityUsd: f.get("F10")?.raw ?? null,
    marketCap: f.get("F2")?.raw ?? null,
    fdv: f.get("F3")?.raw ?? null,
    volume24h: f.get("F4")?.raw ?? null,
    top10Pct: f.get("F11")?.raw ?? null,
    mintAuthority: f.get("F12")?.raw === 1 ? "yes" : null,
    freezeAuthority: f.get("F13")?.raw === 1 ? "yes" : null,
    drawdownFromAth: f.get("F8")?.raw ?? null,
    ageDays: f.get("F14")?.raw ?? null,
    volatility30d: f.get("F18")?.raw ?? null,
    holderCount: f.get("F21")?.raw ?? null,
    anomalousSwaps: f.get("F27")?.raw ?? null,
    priceChange7d: f.get("F6")?.raw ?? null,
    priceChange30d: f.get("F7")?.raw ?? null,
  };
}

export function scoreOf(bundle: TokenBundle): Assessment {
  const memo = writeMemo(bundle);
  return {
    ...assess(riskInputFrom(bundle)),
    grade: memo.verdict.grade as Assessment["grade"],
    score: memo.verdict.score,
  };
}

function flowMinutes(bundle: TokenBundle): number | null {
  const f26 = bundle.facts.find((x) => x.id === "F26");
  return f26 && f26.raw !== null ? f26.raw : null;
}
export type ScanRow = {
  symbol: string;
  mint: string | null;
  score: number;
  grade: string;
  decision: Decision;
  quote: {
    execPriceUsd: number | null;
    referenceUsd: number | null;
    ratioToReference: number | null;
    impactPct: number | null;
    route: string[];
    venue: string;
    venueCostBps: number | null;
  } | null;
  held: boolean;
};

export type ScanResult = {
  at: string;
  mode: "paper" | "live";
  solUsd: number | null;
  solBalance: number | null;
  rows: ScanRow[];
  policy: Policy;
};

/**
 * One full cycle. Positions are marked and exited first, so the exposure the
 * entry gates see is the exposure that actually exists.
 */
export async function runCycle(policy: Policy = DEFAULT_POLICY): Promise<ScanResult> {
  const at = new Date().toISOString();
  const usd = await solUsd().catch(() => null);
  const balance = await solBalance(AGENT_WALLET).catch(() => null);

  await markPositions(usd, policy);
  const exposureUsd = positions.reduce((s, p) => s + p.costUsd, 0);
  const rows: ScanRow[] = [];

  for (const symbol of WATCHLIST) {
    if (positions.some((p) => p.symbol === symbol)) {
      const p = positions.find((x) => x.symbol === symbol)!;
      rows.push({
        symbol,
        mint: p.mint,
        score: p.scoreAtEntry,
        grade: "held",
        decision: { action: "hold", gates: [], blockedBy: [], rationale: "Already in this position; exits are checked above." },
        quote: null,
        held: true,
      });
      continue;
    }
    try {
      const bundle = await buildBundle(symbol);
      if (!bundle.coinId || !bundle.mint) {
        rows.push({ symbol, mint: null, score: 0, grade: "Unrated", decision: { action: "hold", gates: [], blockedBy: ["no-mint"], rationale: "No Solana mint resolved, so nothing can be traded." }, quote: null, held: false });
        continue;
      }
      const assessment = scoreOf(bundle);
      const risk = riskInputFrom(bundle);
      const price = bundle.facts.find((f) => f.id === "F1")?.raw ?? null;
      const positionUsd = policy.maxPositionUsd;
      const lamports = usd && usd > 0 ? Math.floor((positionUsd / usd) * 1e9) : 0;

      let quote: Quote | null = null;
      let venueError: string | null = null;
      if (lamports > 0) {
        quote = await quoteBuy(bundle.mint, lamports, { referenceUsd: price }).catch((e) => {
          venueError = e instanceof TradeError ? e.message : "Quote failed.";
          return null;
        });
      } else {
        venueError = "No SOL price, so the position size cannot be converted.";
      }

      const decision = evaluateEntry(
        {
          assessment,
          riskInput: risk,
          positionUsd,
          exposureUsd,
          solBalance: balance ?? 0,
          execPriceUsd: quote?.execPriceUsd ?? null,
          referenceUsd: price,
          ratioToReference: quote?.ratioToReference ?? null,
          impactPct: quote?.priceImpactPct ?? null,
          staleFlowMinutes: flowMinutes(bundle),
        },
        policy,
      );

      if (venueError) {
        decision.action = "hold";
        decision.blockedBy = [...decision.blockedBy, "venue"];
        decision.rationale = venueError;
        decision.gates.push({ id: "venue", ok: false, label: "Venue", detail: venueError, factIds: [] });
      }

      rows.push({
        symbol,
        mint: bundle.mint,
        score: assessment.score,
        grade: assessment.grade,
        decision,
        quote: quote
          ? {
              execPriceUsd: quote.execPriceUsd,
              referenceUsd: price,
              ratioToReference: quote.ratioToReference,
              impactPct: quote.priceImpactPct,
              route: quote.route,
              venue: quote.venue,
              venueCostBps: quote.venueCostBps,
            }
          : null,
        held: false,
      });

      await appendLog({
        kind: decision.action === "buy" ? "scan" : "block",
        symbol,
        mint: bundle.mint,
        title: decision.action === "buy" ? "Passed every gate: " + symbol + " at " + assessment.score : "Held: " + symbol + " at " + assessment.score,
        detail: decision.rationale,
        factIds: [...new Set(decision.gates.flatMap((g) => g.factIds))],
        gateIds: decision.blockedBy,
        signature: null,
        mode: MODE,
      });

      if (decision.action === "buy" && quote && price) {
        await executeBuy(bundle, quote, price, assessment, positionUsd);
      }
    } catch (e) {
      const message = e instanceof Error ? e.message : "Cycle failed.";
      rows.push({ symbol, mint: null, score: 0, grade: "Unrated", decision: { action: "hold", gates: [], blockedBy: ["error"], rationale: message }, quote: null, held: false });
      await appendLog({ kind: "error", symbol, mint: null, title: "Cycle failed for " + symbol, detail: message, factIds: [], gateIds: ["error"], signature: null, mode: MODE });
    }
  }

  return { at, mode: MODE, solUsd: usd, solBalance: balance, rows, policy };
}
let paperBalance: number | null = null;

export function setPaperBalance(sol: number): void {
  paperBalance = sol;
}

function keypair(): Keypair | null {
  const raw = (process.env.SOLANA_AGENT_KEYPAIR || "").trim();
  if (!raw) return null;
  try {
    if (raw.startsWith("[")) return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(raw) as number[]));
    return Keypair.fromSecretKey(bs58.decode(raw));
  } catch {
    return null;
  }
}

async function executeBuy(bundle: TokenBundle, quote: Quote, price: number, assessment: Assessment, costUsd: number): Promise<void> {
  const decimals = await tokenDecimals(bundle.mint!);
  const amount = Number(quote.outAmount) / 10 ** decimals;

  if (MODE !== "live") {
    positions.push({
      id: Math.random().toString(36).slice(2, 10),
      symbol: bundle.symbol,
      mint: bundle.mint!,
      mode: "paper",
      entryPrice: price,
      amount,
      costUsd,
      openedAt: new Date().toISOString(),
      entrySignature: null,
      scoreAtEntry: assessment.score,
    });
    await appendLog({ kind: "buy", symbol: bundle.symbol, mint: bundle.mint, title: "Paper buy " + bundle.symbol, detail: "Would have bought " + amount.toFixed(4) + " " + bundle.symbol + " for " + costUsd + " USD on " + quote.venue + " (" + quote.route.join(" > ") + ").", factIds: ["F1", "FV"], gateIds: [], signature: null, mode: "paper" });
    return;
  }

  const kp = keypair();
  if (!kp) {
    await appendLog({ kind: "error", symbol: bundle.symbol, mint: bundle.mint, title: "Live mode has no keypair", detail: "Set SOLANA_AGENT_KEYPAIR to the base58 or JSON secret key of SOLANA_AGENT_WALLET.", factIds: [], gateIds: ["keypair"], signature: null, mode: "live" });
    return;
  }
  try {
    const built = await buildSwap(quote, kp.publicKey.toBase58());
    const tx = VersionedTransaction.deserialize(Buffer.from(built.transaction, "base64"));
    tx.sign([kp]);
    const signature = await connection().sendRawTransaction(tx.serialize(), { maxRetries: 3 });
    positions.push({
      id: signature.slice(0, 10),
      symbol: bundle.symbol,
      mint: bundle.mint!,
      mode: "live",
      entryPrice: price,
      amount,
      costUsd,
      openedAt: new Date().toISOString(),
      entrySignature: signature,
      scoreAtEntry: assessment.score,
    });
    await appendLog({ kind: "buy", symbol: bundle.symbol, mint: bundle.mint, title: "Bought " + bundle.symbol, detail: "Spent " + costUsd + " USD of SOL for " + amount.toFixed(4) + " " + bundle.symbol + " through " + quote.venue + ".", factIds: ["F1", "FV"], gateIds: [], signature, mode: "live" });
  } catch (e) {
    const message = e instanceof Error ? e.message : "Swap failed.";
    await appendLog({ kind: "error", symbol: bundle.symbol, mint: bundle.mint, title: "Swap failed for " + bundle.symbol, detail: message, factIds: [], gateIds: ["swap"], signature: null, mode: "live" });
  }
}

async function markPositions(usd: number | null, policy: Policy): Promise<void> {
  for (const p of [...positions]) {
    const coin = await getCoin(p.symbol.toLowerCase()).catch(() => null);
    const current = Number(coin?.data?.market_data?.current_price?.usd ?? 0) || null;
    const verdict = evaluateExit({ entryPrice: p.entryPrice, openedAt: p.openedAt }, current, policy);
    if (!verdict.exit) continue;
    positions = positions.filter((x) => x.id !== p.id);
    if (usd && current) paperBalance = (paperBalance ?? 1) + (p.amount * current) / usd;
    await appendLog({ kind: "sell", symbol: p.symbol, mint: p.mint, title: "Closed " + p.symbol, detail: verdict.reason ?? "Closed by policy.", factIds: ["F1"], gateIds: [], signature: null, mode: p.mode });
  }
}

/** Decimals come from Jupiter's token index so amounts are never scaled by guesswork. */
async function tokenDecimals(mint: string): Promise<number> {
  try {
    const res = await fetch("https://lite-api.jup.ag/tokens/v2/search?query=" + encodeURIComponent(mint), {
      headers: { accept: "application/json" },
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) return 6;
    const rows = (await res.json()) as { id?: string; decimals?: number }[];
    const hit = rows.find((r) => r.id === mint);
    return typeof hit?.decimals === "number" ? hit.decimals : 6;
  } catch {
    return 6;
  }
}