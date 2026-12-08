import { NextResponse } from "next/server";
import { verifySolanaPayment, isValidAddress, reportPriceLamports, treasury } from "@/lib/solana";
import { signUnlock, UNLOCK_COOKIE } from "@/lib/session";

export const runtime = "nodejs";

export async function POST(request: Request) {
  let body: { mint?: string; signature?: string; reference?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid JSON body." }, { status: 400 });
  }
  const mint = (body.mint || "").trim();
  const signature = (body.signature || "").trim();
  const reference = (body.reference || "").trim();
  const recipient = treasury();
  if (!isValidAddress(mint) || !signature || !isValidAddress(reference) || !recipient) {
    return NextResponse.json({ ok: false, error: "mint, signature and reference are required." }, { status: 400 });
  }
  const result = await verifySolanaPayment({
    signature,
    reference,
    recipient,
    expectedLamports: reportPriceLamports(),
  });
  if (!result.ok) {
    return NextResponse.json({ ok: false, error: result.reason }, { status: 402 });
  }
  const response = NextResponse.json({ ok: true, lamports: result.lamports, slot: result.slot });
  response.cookies.set(UNLOCK_COOKIE, signUnlock(mint, signature), {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 30,
    secure: process.env.NODE_ENV === "production",
  });
  return response;
}
