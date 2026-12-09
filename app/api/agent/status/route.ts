import { NextResponse } from "next/server";
import { AGENT_WALLET, MODE, openPositions, WATCHLIST } from "@/lib/trader";
import { readLog } from "@/lib/journal";
import { DEFAULT_POLICY } from "@/lib/policy";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json({
    ok: true,
    mode: MODE,
    wallet: AGENT_WALLET || null,
    watchlist: WATCHLIST,
    policy: DEFAULT_POLICY,
    positions: openPositions(),
    log: await readLog(60),
  });
}
