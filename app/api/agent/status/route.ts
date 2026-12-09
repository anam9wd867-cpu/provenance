import { NextResponse } from "next/server";
import { AGENT_WALLET, MODE, openPositions, WATCHLIST } from "@/lib/trader";
import { loadState } from "@/lib/store";
import { readLog } from "@/lib/journal";
import { policyFromEnv } from "@/lib/policy";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json({
    ok: true,
    mode: MODE,
    wallet: AGENT_WALLET || null,
    watchlist: WATCHLIST,
    policy: policyFromEnv(),
    positions: await openPositions(),
    lastScan: (await loadState()).lastScan ?? null,
    log: await readLog(60),
  });
}