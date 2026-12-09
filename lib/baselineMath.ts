/**
 * The benchmark trader, in pure form: what a buyer who reads nothing would put
 * on, given the same quotes. Kept free of I/O so the comparison is testable.
 */

export type BaselineBuy = {
  symbol: string;
  mint: string;
  costUsd: number;
  fillPriceUsd: number | null;
  referenceUsd: number | null;
  drawdownPct: number | null;
  signature: string | null;
};

/** Pure: what a trader who reads nothing would have bought at this quote. */
export function baselineDecision(
  target: { symbol: string; mint: string; referenceUsd: number | null; drawdownFromAth: number | null },
  fillPriceUsd: number | null,
  costUsd: number,
): BaselineBuy {
  return {
    symbol: target.symbol,
    mint: target.mint,
    costUsd,
    fillPriceUsd,
    referenceUsd: target.referenceUsd,
    drawdownPct: target.drawdownFromAth,
    signature: null,
  };
}
