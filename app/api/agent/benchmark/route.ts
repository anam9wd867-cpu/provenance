import { NextResponse } from "next/server";
import { baselineRun } from "@/lib/baseline";
import { solUsd } from "@/lib/trade";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The same money through a rule-free buyer, for comparison with the gated agent. */
export async function POST(request: Request) {
  const token = (process.env.AGENT_TOKEN || "").trim();
  if (token) {
    const given = request.headers.get("authorization")?.replace(/^Bearer /i, "") ?? "";
    if (given !== token) return NextResponse.json({ ok: false, error: "Bad agent token." }, { status: 401 });
  }
  const price = await solUsd().catch(() => null);
  if (!price) return NextResponse.json({ ok: false, error: "No SOL price to size the orders." }, { status: 503 });
  try {
    const rows = await baselineRun(1, price);
    return NextResponse.json({ ok: true, rows });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Benchmark failed.";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
