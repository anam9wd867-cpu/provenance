import { NextResponse } from "next/server";
import { Keypair } from "@solana/web3.js";
import { cluster, isValidAddress, paywallEnabled, reportPriceLamports, solanaPayUri, treasury } from "@/lib/solana";

export const runtime = "nodejs";

export async function POST(request: Request) {
  if (!paywallEnabled()) {
    return NextResponse.json({ ok: false, error: "The paywall is disabled on this deployment." }, { status: 400 });
  }
  let body: { mint?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid JSON body." }, { status: 400 });
  }
  const mint = (body.mint || "").trim();
  if (!isValidAddress(mint)) {
    return NextResponse.json({ ok: false, error: "A Solana mint address is required." }, { status: 400 });
  }
  const recipient = treasury();
  if (!recipient) {
    return NextResponse.json({ ok: false, error: "SOLANA_TREASURY is not configured." }, { status: 500 });
  }
  const lamports = reportPriceLamports();
  const reference = Keypair.generate().publicKey.toBase58();
  return NextResponse.json({
    ok: true,
    reference,
    recipient,
    lamports,
    cluster: cluster(),
    uri: solanaPayUri({ recipient, lamports, reference, label: "Provenance report", message: "Due-diligence report" }),
  });
}
