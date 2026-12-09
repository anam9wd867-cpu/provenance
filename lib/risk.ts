import type { Finding, Severity } from "./types";
import { count, pct, usd } from "./format";

export type RiskInput = {
  liquidityUsd: number | null;
  marketCap: number | null;
  fdv: number | null;
  volume24h: number | null;
  top10Pct: number | null;
  mintAuthority: string | null;
  freezeAuthority: string | null;
  drawdownFromAth: number | null;
  ageDays: number | null;
  volatility30d: number | null;
  holderCount: number | null;
  anomalousSwaps: number | null;
  priceChange7d: number | null;
  priceChange30d: number | null;
};

export type Assessment = {
  score: number;
  grade: "Clean" | "Watch" | "Caution" | "Avoid";
  headline: string;
  findings: Finding[];
};

function add(
  findings: Finding[],
  id: string,
  severity: Severity,
  title: string,
  detail: string,
  factIds: string[],
) {
  findings.push({ id, title, severity, detail, factIds });
}

export function assess(r: RiskInput): Assessment {
  const findings: Finding[] = [];
  let score = 70;

  const liqRatio =
    r.liquidityUsd && r.marketCap && r.marketCap > 0 ? (r.liquidityUsd / r.marketCap) * 100 : null;

  if (r.mintAuthority) {
    score -= 22;
    add(findings, "mint-authority", "high", "Mint authority is still live",
      "The mint can issue new tokens at any time, so supply is not fixed. This is the single most common rug vector on Solana.",
      ["F12"]);
  } else {
    score += 4;
    add(findings, "mint-authority-off", "info", "Mint authority is revoked",
      "Supply is fixed; no one can mint more of this token.", ["F12"]);
  }

  if (r.freezeAuthority) {
    score -= 15;
    add(findings, "freeze-authority", "high", "Freeze authority is still live",
      "A holder's token accounts can be frozen, which blocks them from selling. Treat this as a control risk.",
      ["F13"]);
  }

  if (r.top10Pct !== null) {
    if (r.top10Pct >= 60) {
      score -= 18;
      add(findings, "holder-concentration", "high", "Top holders are concentrated",
        "The ten largest holders control " + pct(r.top10Pct) + " of supply. A single exit can clear the book.",
        ["F11"]);
    } else if (r.top10Pct >= 35) {
      score -= 8;
      add(findings, "holder-concentration", "medium", "Holder base is top-heavy",
        "The ten largest holders control " + pct(r.top10Pct) + " of supply. Watch for large transfers.",
        ["F11"]);
    } else {
      score += 3;
      add(findings, "holder-concentration-ok", "low", "Holder base is reasonably spread",
        "The ten largest holders control " + pct(r.top10Pct) + " of supply.", ["F11"]);
    }
  }

  if (liqRatio !== null) {
    if (liqRatio < 1) {
      score -= 20;
      add(findings, "liquidity", "high", "Liquidity is thin against market cap",
        "Pool liquidity is " + pct(liqRatio) + " of market cap. An exit of a few percent of supply would move price violently.",
        ["F10", "F2", "F16"]);
    } else if (liqRatio < 3) {
      score -= 10;
      add(findings, "liquidity", "medium", "Liquidity is shallow",
        "Pool liquidity is " + pct(liqRatio) + " of market cap, which is thin for anything but small orders.",
        ["F10", "F2", "F16"]);
    } else {
      score += 4;
      add(findings, "liquidity-ok", "low", "Liquidity looks serviceable",
        "Pool liquidity is " + pct(liqRatio) + " of market cap.", ["F10", "F16"]);
    }
  }

  if (r.volume24h !== null && r.marketCap && r.marketCap > 0) {
    const turnover = (r.volume24h / r.marketCap) * 100;
    if (turnover < 0.5) {
      score -= 6;
      add(findings, "turnover", "medium", "Almost no trading",
        "One-day volume is " + pct(turnover) + " of market cap. Thin tape makes both entry and exit expensive.",
        ["F4", "F2"]);
    } else if (turnover > 60) {
      score -= 4;
      add(findings, "turnover-hot", "medium", "Volume is far above market cap",
        "One-day volume is " + pct(turnover) + " of market cap, a churn rate typical of speculation rather than usage.",
        ["F4", "F2"]);
    }
  }

  if (r.ageDays !== null && r.ageDays < 14) {
    score -= 10;
    add(findings, "age", "medium", "The token is very new",
      "Trading history is " + (r.ageDays < 1 ? "under a day" : Math.round(r.ageDays) + " days") + " old, which leaves little evidence to judge.",
      ["F14"]);
  }

  if (r.drawdownFromAth !== null && r.drawdownFromAth < -85) {
    score -= 6;
    add(findings, "drawdown", "medium", "Deep drawdown from the high",
      "The token trades " + pct(r.drawdownFromAth, 0) + " below its all-time high. Bag-holder overhang is real, but so is the discount.",
      ["F8"]);
  }

  if (r.volatility30d !== null && r.volatility30d > 150) {
    score -= 6;
    add(findings, "volatility", "medium", "Realised volatility is extreme",
      "Thirty-day annualised volatility is " + pct(r.volatility30d, 0) + ". Size positions accordingly.",
      ["F18"]);
  }

  if (r.fdv && r.marketCap && r.fdv > 0) {
    const floatRatio = (r.marketCap / r.fdv) * 100;
    if (floatRatio < 25) {
      score -= 10;
      add(findings, "float", "high", "Most of the supply is not circulating",
        "Only " + pct(floatRatio) + " of fully diluted supply circulates. Unlock pressure can cap any rally.",
        ["F9", "F3"]);
    } else if (floatRatio < 50) {
      score -= 5;
      add(findings, "float", "medium", "Supply is still unlocking",
        "Roughly " + pct(floatRatio) + " of fully diluted supply circulates today.",
        ["F9", "F3"]);
    }
  }

  if (r.liquidityUsd !== null && r.liquidityUsd < 25_000) {
    score -= 10;
    add(findings, "liquidity-absolute", "high", "Absolute liquidity is small",
      "There is " + usd(r.liquidityUsd) + " of pool liquidity in total, which one mid-sized wallet can move.",
      ["F10"]);
  }

  if (r.holderCount !== null && r.holderCount < 500) {
    score -= 12;
    add(findings, "holder-count", "high", "Almost no holders",
      "Only " + count(r.holderCount) + " wallets hold this token. A market that thin cannot absorb a real position.",
      ["F21"]);
  } else if (r.holderCount !== null && r.holderCount >= 10_000) {
    score += 2;
  }

  if (r.anomalousSwaps !== null && r.anomalousSwaps >= 3) {
    score -= 6;
    add(findings, "wash-trading", "medium", "Recent swaps are flagged as anomalous",
      "Coingecko marks " + r.anomalousSwaps + " of the sampled swaps as anomalous, which usually means wash trading or self-dealing.",
      ["F27"]);
  }

  score = Math.max(0, Math.min(100, Math.round(score)));
  const grade: Assessment["grade"] = score >= 75 ? "Clean" : score >= 55 ? "Watch" : score >= 35 ? "Caution" : "Avoid";

  const high = findings.filter((f) => f.severity === "high").length;
  const headline =
    grade === "Clean"
      ? "No structural red flag surfaced. Position sizing is still yours."
      : grade === "Watch"
        ? high > 0
          ? "One serious flag sits behind an otherwise ordinary picture."
          : "Nothing is broken, but this needs a second look before size."
        : grade === "Caution"
          ? "Multiple risk factors stack up. Treat this as a speculative position at best."
          : "The structure is hostile. This is not an investment case today.";

  return { score, grade, headline, findings };
}