import { NextResponse } from "next/server";
import { buildBundle } from "@/lib/agent";
import { writeMemo } from "@/lib/memo";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const q = (url.searchParams.get("q") || "").trim();
  if (!q) {
    return NextResponse.json({ ok: false, error: "Pass ?q=<ticker or Solana mint>." }, { status: 400 });
  }
  try {
    const bundle = await buildBundle(q);
    if (!bundle.coinId && bundle.facts.length === 0) {
      return NextResponse.json({ ok: false, error: "No asset found for that query.", warnings: bundle.warnings }, { status: 404 });
    }
    const memo = writeMemo(bundle);
    return NextResponse.json({ ok: true, token: bundle, memo });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unexpected error";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
