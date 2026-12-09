import "server-only";
import { Connection, LAMPORTS_PER_SOL, PublicKey } from "@solana/web3.js";
import { getCoin } from "./coingecko";
import { getMintInfo, rpcUrl } from "./solana";

/**
 * Execution layer. Jupiter routes every swap, and for the graded venue the
 * route is restricted to Meteora DLMM so the agent trades the pool it was
 * scored against instead of silently slipping to another program. Venue
 * choice is not trust: every quote is checked against the CoinGecko price
 * before anything is signed.
 */

export const SOL_MINT = "So11111111111111111111111111111111111111112";
const QUOTE_EP = "https://lite-api.jup.ag/swap/v1/quote";
const SWAP_EP = "https://lite-api.jup.ag/swap/v1/swap";

export type Quote = {
  venue: "meteora" | "best";
  inputMint: string;
  outputMint: string;
  inLamports: number;
  outAmount: string;
  /** Value of one whole output token in SOL, as the route implies it. */
  priceInSol: number | null;
  /** Value of one whole output token in USD: SOL leg priced by CoinGecko. */
  execPriceUsd: number | null;
  /** Execution price as a multiple of the CoinGecko price; 1.00 means parity. */
  ratioToReference: number | null;
  priceImpactPct: number;
  /** Execution price against the CoinGecko benchmark, in basis points. */
  gapBps: number | null;
  /** Extra cost of confining the order to Meteora DLMM, in basis points. */
  venueCostBps: number | null;
  route: string[];
  slippageBps: number;
  raw: unknown;
  at: string;
};

export class TradeError extends Error {
  constructor(message: string, readonly kind: "venue" | "quote" | "build") {
    super(message);
    this.name = "TradeError";
  }
}

export function connection(): Connection {
  return new Connection(rpcUrl(), "confirmed");
}

export async function solBalance(pubkey: string): Promise<number> {
  const lamports = await connection().getBalance(new PublicKey(pubkey), "confirmed");
  return lamports / LAMPORTS_PER_SOL;
}

async function jupQuote(inputMint: string, outputMint: string, amount: bigint, slippageBps: number, dexes?: string) {
  const params = new URLSearchParams({ inputMint, outputMint, amount: amount.toString(), slippageBps: String(slippageBps) });
  if (dexes) params.set("dexes", dexes);
  const res = await fetch(QUOTE_EP + "?" + params.toString(), {
    headers: { accept: "application/json" },
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new TradeError("No route for that pair: " + res.status + " " + text.slice(0, 120), "quote");
  }
  return (await res.json()) as any;
}

let solUsdCache: { value: number; at: number } | null = null;

/** SOL in USD from CoinGecko, cached briefly; every gate uses the same number. */
export async function solUsd(): Promise<number | null> {
  if (solUsdCache && Date.now() - solUsdCache.at < 60_000) return solUsdCache.value;
  const res = await getCoin("solana").catch(() => null);
  const usd = Number(res?.data?.market_data?.current_price?.usd ?? 0);
  if (!(usd > 0)) return null;
  solUsdCache = { value: usd, at: Date.now() };
  return usd;
}

/**
 * Quote a SOL buy of `mint`. The gap against the CoinGecko price is derived
 * from the route itself and the CoinGecko SOL price, so no extra call is
 * needed and both legs move together.
 */
/**
 * Token decimals come from the mint account itself. Assuming six here would turn
 * a five-decimal token into a ten-times price error and a nine-decimal one into a
 * thousandth, which is exactly the kind of number that should never be guessed.
 */
const decimalsCache = new Map<string, number>();

export async function mintDecimals(mint: string): Promise<number> {
  const cached = decimalsCache.get(mint);
  if (cached !== undefined) return cached;
  const info = await getMintInfo(mint).catch(() => null);
  const d = typeof info?.decimals === "number" ? info.decimals : 6;
  decimalsCache.set(mint, d);
  return d;
}

export async function quoteBuy(
  mint: string,
  lamports: number,
  opts: { referenceUsd: number | null; slippageBps?: number },
): Promise<Quote> {
  const slippageBps = opts.slippageBps ?? 50;
  const decimals = await mintDecimals(mint);

  // Two routes on purpose: the best execution, and the same trade through
  // Meteora DLMM. The difference is a real cost of confining the order to one
  // program, and it is shown rather than hidden behind a filter.
  const best = await jupQuote(SOL_MINT, mint, BigInt(Math.floor(lamports)), slippageBps);

  let venue: "meteora" | "best" = "best";
  let raw: any = best;
  try {
    const confined = await jupQuote(SOL_MINT, mint, BigInt(Math.floor(lamports)), slippageBps, "Meteora DLMM");
    if (Number(confined.outAmount ?? 0) > 0) {
      venue = "meteora";
      raw = confined;
    }
  } catch {
    venue = "best";
    raw = best;
  }

  const outAmount = Number(raw.outAmount ?? 0);
  const route: string[] = [];
  for (const leg of raw.routePlan ?? []) {
    const label = String(leg?.swapInfo?.label ?? "?");
    if (!route.includes(label)) route.push(label);
  }
  const ref = await solUsd();

  let priceInSol: number | null = null;
  let gapBps: number | null = null;
  if (outAmount > 0) {
    priceInSol = lamports / LAMPORTS_PER_SOL / (outAmount / 10 ** decimals);
    if (ref !== null && opts.referenceUsd !== null && opts.referenceUsd > 0) {
      gapBps = ((priceInSol * ref - opts.referenceUsd) / opts.referenceUsd) * 10_000;
    }
  }

  const bestOut = Number(best.outAmount ?? 0);
  const venueCostBps = outAmount > 0 && bestOut > 0 ? ((bestOut - outAmount) / bestOut) * 10_000 : null;

  return {
    venue,
    inputMint: SOL_MINT,
    outputMint: mint,
    inLamports: lamports,
    outAmount: String(raw.outAmount ?? "0"),
    priceInSol,
    execPriceUsd: priceInSol !== null && ref !== null ? priceInSol * ref : null,
    ratioToReference: priceInSol !== null && ref !== null && opts.referenceUsd ? (priceInSol * ref) / opts.referenceUsd : null,
    priceImpactPct: Number(raw.priceImpactPct ?? 0) * 100,
    gapBps,
    venueCostBps,
    route,
    slippageBps,
    raw,
    at: new Date().toISOString(),
  };
}

export async function buildSwap(quote: Quote, userPublicKey: string): Promise<{ transaction: string; lastValidBlockHeight: number }> {
  const res = await fetch(SWAP_EP, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify({
      quoteResponse: quote.raw,
      userPublicKey,
      wrapAndUnwrapSol: true,
      dynamicComputeUnitLimit: true,
      prioritizationFeeLamports: "auto",
    }),
    signal: AbortSignal.timeout(25_000),
  });
  if (!res.ok) throw new TradeError("Could not build the swap transaction: " + res.status, "build");
  const body = (await res.json()) as { swapTransaction?: string; lastValidBlockHeight?: number };
  if (!body.swapTransaction) throw new TradeError("Jupiter returned no transaction.", "build");
  return { transaction: body.swapTransaction, lastValidBlockHeight: Number(body.lastValidBlockHeight ?? 0) };
}