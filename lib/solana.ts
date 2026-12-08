import { Connection, PublicKey } from "@solana/web3.js";
import { cacheGet, cacheSet } from "./cache";

export type Cluster = "devnet" | "mainnet-beta";

export function cluster(): Cluster {
  return (process.env.SOLANA_CLUSTER || "mainnet-beta") === "devnet" ? "devnet" : "mainnet-beta";
}

export function rpcUrl(): string {
  const configured = (process.env.SOLANA_RPC_URL || "").trim();
  if (configured) return configured;
  return cluster() === "devnet" ? "https://api.devnet.solana.com" : "https://api.mainnet-beta.solana.com";
}

export function treasury(): string | null {
  const t = (process.env.SOLANA_TREASURY || "").trim();
  return t && isValidAddress(t) ? t : null;
}

export function reportPriceLamports(): number {
  const raw = Number(process.env.REPORT_PRICE_LAMPORTS ?? 5_000_000);
  return Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : 0;
}

export function paywallEnabled(): boolean {
  return reportPriceLamports() > 0 && treasury() !== null;
}

let connection: Connection | null = null;
export function conn(): Connection {
  if (!connection) connection = new Connection(rpcUrl(), "confirmed");
  return connection;
}

const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

export function isValidAddress(value: string): boolean {
  if (!value || value.length < 32 || value.length > 44) return false;
  for (const ch of value) if (!B58.includes(ch)) return false;
  try {
    return new PublicKey(value).toBase58() === value;
  } catch {
    return false;
  }
}

export type MintInfo = {
  supply: number | null;
  decimals: number | null;
  mintAuthority: string | null;
  freezeAuthority: string | null;
  exists: boolean;
};

export async function getMintInfo(mint: string): Promise<MintInfo> {
  const empty: MintInfo = { supply: null, decimals: null, mintAuthority: null, freezeAuthority: null, exists: false };
  if (!isValidAddress(mint)) return empty;
  const cached = cacheGet<MintInfo>("mint:" + mint);
  if (cached) return cached;
  try {
    const parsed = await conn().getParsedAccountInfo(new PublicKey(mint), "confirmed");
    const value = parsed.value;
    if (!value) return empty;
    const data = value.data as { parsed?: { info?: Record<string, any> }; program?: string };
    if (data?.program !== "spl-token" || !data.parsed?.info) return { ...empty, exists: true };
    const info = data.parsed.info;
    const result: MintInfo = {
      exists: true,
      decimals: typeof info.decimals === "number" ? info.decimals : null,
      supply: typeof info.supply === "string" ? Number(info.supply) : null,
      mintAuthority: info.mintAuthority ?? null,
      freezeAuthority: info.freezeAuthority ?? null,
    };
    cacheSet("mint:" + mint, result, 5 * 60_000);
    return result;
  } catch {
    return empty;
  }
}

const usedSignatures = new Set<string>();

export type PaymentVerification = {
  ok: boolean;
  reason: string;
  signature: string;
  lamports: number;
  slot?: number;
  blockTime?: number | null;
};

export async function verifySolanaPayment(args: {
  signature: string;
  reference: string;
  recipient: string;
  expectedLamports: number;
}): Promise<PaymentVerification> {
  const { signature, reference, recipient, expectedLamports } = args;
  const fail = (reason: string): PaymentVerification => ({ ok: false, reason, signature, lamports: 0 });
  if (!signature || signature.length < 32) return fail("No transaction signature supplied.");
  if (!isValidAddress(reference)) return fail("Invalid payment reference.");
  if (!isValidAddress(recipient)) return fail("Invalid treasury address.");
  if (usedSignatures.has(signature)) return fail("That signature has already been redeemed.");

  const tx = await conn().getTransaction(signature, {
    commitment: "confirmed",
    maxSupportedTransactionVersion: 0,
  });
  if (!tx) return fail("Transaction not found yet. If it was just sent, wait a few seconds and retry.");
  if (tx.meta?.err) return fail("Transaction failed on-chain.");

  const message = tx.transaction.message as unknown as {
    staticAccountKeys?: { toBase58(): string }[];
    accountKeys?: { toBase58(): string }[];
  };
  const keys = (message.staticAccountKeys ?? message.accountKeys ?? []).map((k) => k.toBase58());
  if (!keys.includes(reference)) return fail("Transaction does not carry this report's reference.");
  const index = keys.indexOf(recipient);
  if (index < 0) return fail("Transaction does not pay the treasury.");
  const paid = (tx.meta?.postBalances[index] ?? 0) - (tx.meta?.preBalances[index] ?? 0);
  if (paid < expectedLamports) {
    return { ok: false, reason: "Payment is short by " + (expectedLamports - paid) + " lamports.", signature, lamports: paid };
  }
  usedSignatures.add(signature);
  return {
    ok: true,
    reason: "Payment confirmed from a live Solana transaction.",
    signature,
    lamports: paid,
    slot: tx.slot,
    blockTime: tx.blockTime ?? null,
  };
}

export function solanaPayUri(args: { recipient: string; lamports: number; reference: string; label?: string; message?: string }): string {
  const { recipient, lamports, reference, label, message } = args;
  const params = new URLSearchParams();
  params.set("amount", (lamports / 1e9).toString());
  params.set("reference", reference);
  if (label) params.set("label", label);
  if (message) params.set("message", message);
  return "solana:" + recipient + "?" + params.toString();
}
