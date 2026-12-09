import type { Assessment, RiskInput } from "./risk";
import type { Fact } from "./types";

/**
 * The policy engine decides whether the agent may trade. It is small, pure and
 * testable: every gate returns a reason naming the fact that triggered it, so a
 * refusal can be audited against the same ledger the memo cites. No model runs
 * here, and the agent cannot talk its way past a gate.
 */

export type Policy = {
  /** Hard ceiling on one position, in USD of SOL committed. */
  maxPositionUsd: number;
  /** Ceiling on all open exposure at once. */
  maxExposureUsd: number;
  /** The agent stops opening positions below this SOL balance. */
  minSolReserve: number;
  /** Lowest grade it will buy. */
  minGrade: "Watch" | "Caution";
  /** Largest allowed distance between the fill and the CoinGecko price, in bps. */
  maxDriftBps: number;
  /** Largest allowed route price impact, in percent. */
  maxImpactPct: number;
  /** Liquidity as a share of market cap, floored because exits are the risk. */
  minLiquidityRatioPct: number;
  /** Take profit and stop loss, as percentages of entry. */
  takeProfitPct: number;
  stopLossPct: number;
  /** No new entries when the newest large swap is older than this. */
  maxStaleFlowMinutes: number;
};

export const DEFAULT_POLICY: Policy = {
  maxPositionUsd: 1,
  maxExposureUsd: 2,
  minSolReserve: 0.05,
  minGrade: "Watch",
  maxDriftBps: 100,
  maxImpactPct: 3,
  minLiquidityRatioPct: 1,
  takeProfitPct: 25,
  stopLossPct: 12,
  maxStaleFlowMinutes: 240,
};

export const GRADE_ORDER = ["Unrated", "Avoid", "Caution", "Watch", "Clean"] as const;

/**
 * Risk appetite is a deployment choice, not a code change. Anything unset keeps
 * the conservative default, and an unparseable value is ignored rather than
 * silently widening the policy.
 */
function num(value: string | undefined, fallback: number): number {
  const n = Number((value || "").trim());
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

function grade(value: string | undefined): Policy["minGrade"] {
  const v = (value || "").trim();
  return v === "Caution" || v === "Watch" ? v : "Watch";
}

export function policyFromEnv(env: Record<string, string | undefined> = process.env): Policy {
  return {
    ...DEFAULT_POLICY,
    minGrade: grade(env.AGENT_MIN_GRADE),
    maxPositionUsd: num(env.AGENT_MAX_POSITION_USD, DEFAULT_POLICY.maxPositionUsd),
    maxExposureUsd: num(env.AGENT_MAX_EXPOSURE_USD, DEFAULT_POLICY.maxExposureUsd),
    minSolReserve: num(env.AGENT_MIN_SOL_RESERVE, DEFAULT_POLICY.minSolReserve),
  };
}

export type Gate = { id: string; ok: boolean; label: string; detail: string; factIds: string[] };

export type EntryContext = {
  assessment: Assessment;
  riskInput: RiskInput;
  /** USD committed by one entry. */
  positionUsd: number;
  /** USD already deployed across open positions. */
  exposureUsd: number;
  solBalance: number;
  /** The quote is priced against the CoinGecko price; null when there is none. */
  execPriceUsd: number | null;
  /** CoinGecko price for the same token, from its fact. */
  referenceUsd: number | null;
  /** Execution price as a multiple of the reference; null when either is missing. */
  ratioToReference: number | null;
  /** Venue impact; reported, not gated, because trades here are fractions of a percent of the pool. */
  impactPct: number | null;
  /** Minutes since the newest large swap, derived from F26. */
  staleFlowMinutes: number | null;
};

export type Decision = { action: "buy" | "hold"; gates: Gate[]; blockedBy: string[]; rationale: string };

const money = (n: number) => "$" + n.toLocaleString("en-US", { maximumFractionDigits: 2 });
const ratio = (n: number) => n.toFixed(2) + "%";

/** Evaluate one entry. A gate that cannot see its data fails: missing is never safe. */
export function evaluateEntry(ctx: EntryContext, policy: Policy = DEFAULT_POLICY): Decision {
  const gates: Gate[] = [];
  const gate = (id: string, label: string, ok: boolean, detail: string, factIds: string[] = []) =>
    gates.push({ id, label, ok, detail, factIds });

  const gradeIndex = GRADE_ORDER.indexOf(ctx.assessment.grade as (typeof GRADE_ORDER)[number]);
  const minIndex = GRADE_ORDER.indexOf(policy.minGrade);
  gate(
    "grade",
    "Structural grade",
    gradeIndex >= minIndex,
    "Score " + ctx.assessment.score + " grades " + ctx.assessment.grade + "; the policy buys " + policy.minGrade + " or better.",
    ["FV"],
  );

  const liqRatio =
    ctx.riskInput.liquidityUsd !== null && ctx.riskInput.marketCap && ctx.riskInput.marketCap > 0
      ? (ctx.riskInput.liquidityUsd / ctx.riskInput.marketCap) * 100
      : null;
  gate(
    "liquidity",
    "Exit depth",
    liqRatio !== null && liqRatio >= policy.minLiquidityRatioPct,
    liqRatio === null
      ? "Liquidity is unknown, so the exit cannot be sized."
      : "Pool liquidity is " + ratio(liqRatio) + " of market cap; the policy needs " + ratio(policy.minLiquidityRatioPct) + ".",
    ["F16", "F10"],
  );

  const mintOk = ctx.riskInput.mintAuthority === null;
  const freezeOk = ctx.riskInput.freezeAuthority === null;
  gate("mint", "Mint authority revoked", mintOk, mintOk ? "Supply is fixed." : "Mint authority is live; supply can be inflated.", ["F12"]);
  gate("freeze", "Freeze authority revoked", freezeOk, freezeOk ? "No admin can freeze the position." : "Freeze authority is live; the position can be locked out.", ["F13"]);

  const driftBps =
    ctx.ratioToReference !== null ? Math.abs(ctx.ratioToReference - 1) * 10_000 : null;
  gate(
    "price",
    "Fill against CoinGecko",
    driftBps !== null && driftBps <= policy.maxDriftBps,
    ctx.execPriceUsd === null || ctx.referenceUsd === null
      ? "No route price to compare with the CoinGecko price, so the fill cannot be verified."
      : "The route fills at " + ctx.ratioToReference!.toFixed(4) + " of the CoinGecko price, " + driftBps!.toFixed(1) + " bps away; the policy allows " + policy.maxDriftBps + " bps.",
    ["F1"],
  );

  gate(
    "impact",
    "Venue impact",
    ctx.impactPct !== null && ctx.impactPct <= policy.maxImpactPct,
    ctx.impactPct === null
      ? "No quote to measure impact."
      : "The route moves its own pools " + ratio(ctx.impactPct) + ", under the " + ratio(policy.maxImpactPct) + " allowance.",
  );

  gate(
    "flow",
    "Recent flow is live",
    ctx.staleFlowMinutes !== null && ctx.staleFlowMinutes <= policy.maxStaleFlowMinutes,
    ctx.staleFlowMinutes === null
      ? "No recent large swaps were returned, which suggests there is no counterparty."
      : ctx.staleFlowMinutes <= policy.maxStaleFlowMinutes
        ? "The newest large swap was " + Math.round(ctx.staleFlowMinutes) + " minutes ago."
        : "The newest large swap was " + Math.round(ctx.staleFlowMinutes) + " minutes ago; the tape has gone quiet.",
    ["F26"],
  );

  gate(
    "size",
    "Position cap",
    ctx.positionUsd <= policy.maxPositionUsd && ctx.exposureUsd + ctx.positionUsd <= policy.maxExposureUsd,
    "This entry is " + money(ctx.positionUsd) + ", against a " + money(policy.maxPositionUsd) + " per-position cap and " + money(policy.maxExposureUsd) + " total exposure cap.",
  );

  gate(
    "reserve",
    "SOL reserve",
    ctx.solBalance > policy.minSolReserve,
    "The wallet holds " + ctx.solBalance.toFixed(4) + " SOL; the policy keeps " + policy.minSolReserve + " SOL back for fees and exits.",
  );

  const failed = gates.filter((g) => !g.ok);
  const rationale =
    failed.length === 0
      ? "All " + gates.length + " gates passed on a " + ctx.assessment.grade + " score of " + ctx.assessment.score + ", so the entry is allowed."
      : failed.length + " of " + gates.length + " gates blocked it: " + failed.map((g) => g.label.toLowerCase()).join(", ") + ".";

  return { action: failed.length === 0 ? "buy" : "hold", gates, blockedBy: failed.map((g) => g.id), rationale };
}

/**
 * Position exit. Exits are never gated by grade: once a position needs to go,
 * the agent does not wait for a nicer reading.
 */
export function evaluateExit(
  position: { entryPrice: number; openedAt: string },
  currentPrice: number | null,
  policy: Policy = DEFAULT_POLICY,
  maxHoldMinutes = 360,
): { exit: boolean; reason: string | null } {
  if (position.entryPrice <= 0) return { exit: true, reason: "The entry price was missing, so the position cannot be marked." };
  if (currentPrice === null || currentPrice <= 0) return { exit: false, reason: null };
  const change = ((currentPrice - position.entryPrice) / position.entryPrice) * 100;
  const signed = (change >= 0 ? "+" : "") + change.toFixed(2) + "%";
  if (change >= policy.takeProfitPct) return { exit: true, reason: "Up " + signed + ", above the " + policy.takeProfitPct + "% target." };
  if (change <= -policy.stopLossPct) return { exit: true, reason: "Down " + signed + ", past the " + policy.stopLossPct + "% stop." };
  const heldMinutes = (Date.now() - Date.parse(position.openedAt)) / 60_000;
  if (heldMinutes >= maxHoldMinutes) return { exit: true, reason: "Held " + Math.round(heldMinutes) + " minutes, past the time limit." };
  return { exit: false, reason: null };
}

export type { Fact };