/**
 * The benchmark trader. It uses the same quotes and the same wallet, and
 * buys whatever the watchlist names without reading anything else. Its whole
 * point is to be the baseline the gated agent is measured against, so it is
 * small on purpose and it never calls the policy engine.
 */

import { quoteBuy, buildSwap, connection } from "./trade";
import { Keypair, VersionedTransaction } from "@solana/web3.js";
import bs58 from "bs58";
import { appendLog } from "./journal";
import { baselineDecision, type BaselineBuy } from "./baselineMath";
import { WATCHLIST, MODE } from "./trader";

function keypair(): Keypair | null {
  const raw = (process.env.SOLANA_AGENT_KEYPAIR || "").trim();
  if (!raw) return null;
  try {
    return raw.startsWith("[")
      ? Keypair.fromSecretKey(Uint8Array.from(JSON.parse(raw) as number[]))
      : Keypair.fromSecretKey(bs58.decode(raw));
  } catch {
    return null;
  }
}

/** Live path: quote, build, sign, send. Paper path records the same row unsigned. */
export async function executeBaseline(
  target: { symbol: string; mint: string; referenceUsd: number | null; drawdownFromAth: number | null },
  lamports: number,
  costUsd: number,
): Promise<BaselineBuy> {
  const quote = await quoteBuy(target.mint, lamports, { referenceUsd: target.referenceUsd });
  const row = baselineDecision(target, quote.execPriceUsd, costUsd);

  if (MODE === "live") {
    const kp = keypair();
    if (kp) {
      const built = await buildSwap(quote, kp.publicKey.toBase58());
      const tx = VersionedTransaction.deserialize(Buffer.from(built.transaction, "base64"));
      tx.sign([kp]);
      row.signature = await connection().sendRawTransaction(tx.serialize(), { maxRetries: 3 });
    }
  }

  await appendLog({
    kind: "quote",
    symbol: target.symbol,
    mint: target.mint,
    title: "Quote: " + target.symbol,
    detail: "Unfiltered reference fill for the baseline.",
    factIds: ["F1", "F8"],
    gateIds: [],
    signature: row.signature,
    mode: MODE,
  });
  return row;
}

/** Every watchlist token, and what a rule-free buyer would have paid for it. */
export async function baselineRun(costUsd: number, solPrice: number): Promise<BaselineBuy[]> {
  const lamports = Math.floor((costUsd / solPrice) * 1e9);
  const rows: BaselineBuy[] = [];
  for (const symbol of WATCHLIST) {
    const bundle = await import("./agent").then((m) => m.buildBundle(symbol)).catch(() => null);
    if (!bundle?.mint) continue;
    const price = bundle.facts.find((f) => f.id === "F1")?.raw ?? null;
    const dd = bundle.facts.find((f) => f.id === "F8")?.raw ?? null;
    const row = await executeBaseline({ symbol, mint: bundle.mint, referenceUsd: price, drawdownFromAth: dd }, lamports, costUsd).catch(() =>
      baselineDecision({ symbol, mint: bundle.mint!, referenceUsd: price, drawdownFromAth: dd }, null, costUsd),
    );
    rows.push(row);
  }
  return rows;
}