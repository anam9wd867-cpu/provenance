import { NextResponse } from "next/server";
import { runCycle, MODE } from "@/lib/trader";
import { readLog } from "@/lib/journal";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * One agent cycle. Called by the in-app scheduler, by cron, and by the UI.
 * Protected with AGENT_TOKEN when that variable is set, so a public deployment
 * cannot be driven by strangers.
 */
export async function POST(request: Request) {
  const token = (process.env.AGENT_TOKEN || "").trim();
  if (token) {
    const given = request.headers.get("authorization")?.replace(/^Bearer /i, "") ?? "";
    if (given !== token) return NextResponse.json({ ok: false, error: "Bad agent token." }, { status: 401 });
  }
  try {
    const result = await runCycle();
    return NextResponse.json({ ok: true, mode: MODE, result, log: await readLog(40) });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Cycle failed.";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}

export async function GET() {
  return NextResponse.json({ ok: true, mode: MODE, log: await readLog(40) });
}
