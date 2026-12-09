import "server-only";
import { mkdir, readFile, writeFile, rename } from "node:fs/promises";
import path from "node:path";

/**
 * Agent state on disk. Route handlers do not share module memory, so positions
 * have to live somewhere both the cycle and the console can read. Writes are
 * atomic (temp file plus rename) so a crash mid-cycle cannot leave a half file.
 */

export type StoredPosition = {
  id: string;
  symbol: string;
  mint: string;
  mode: "paper" | "live";
  entryPrice: number;
  amount: number;
  costUsd: number;
  openedAt: string;
  entrySignature: string | null;
  scoreAtEntry: number;
};

export type AgentState = {
  version: 1;
  positions: StoredPosition[];
  /** The last completed cycle, so a reload shows what the agent last saw. */
  lastScan?: unknown;
};

const DATA_DIR = process.env.PROVENANCE_DATA_DIR || path.join(process.cwd(), ".data");
const STATE_FILE = path.join(DATA_DIR, "state.json");

export async function loadState(): Promise<AgentState> {
  try {
    const raw = await readFile(STATE_FILE, "utf8");
    const parsed = JSON.parse(raw) as AgentState;
    return {
      version: 1,
      positions: Array.isArray(parsed.positions) ? parsed.positions : [],
      lastScan: parsed.lastScan,
    };
  } catch {
    return { version: 1, positions: [] };
  }
}

export async function saveState(state: AgentState): Promise<void> {
  await mkdir(DATA_DIR, { recursive: true });
  const tmp = STATE_FILE + ".tmp";
  await writeFile(tmp, JSON.stringify(state, null, 2), "utf8");
  await rename(tmp, STATE_FILE);
}