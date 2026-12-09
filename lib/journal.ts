import "server-only";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

/**
 * The decision log. Every cycle, every gate and every refusal is written here
 * before anything is signed, so the agent can be audited after the fact even if
 * the process dies mid-trade.
 */

export type LogKind = "scan" | "block" | "buy" | "sell" | "skipped" | "error" | "quote";

export type LogEntry = {
  id: string;
  at: string;
  kind: LogKind;
  symbol: string | null;
  mint: string | null;
  title: string;
  detail: string;
  /** Fact markers behind the entry, e.g. F12 or F26. */
  factIds: string[];
  gateIds: string[];
  signature: string | null;
  mode: "paper" | "live";
};

const DATA_DIR = process.env.PROVENANCE_DATA_DIR || path.join(process.cwd(), ".data");
const LOG_FILE = path.join(DATA_DIR, "decisions.json");
const MAX_ENTRIES = 400;

let cache: LogEntry[] | null = null;

async function load(): Promise<LogEntry[]> {
  if (cache) return cache;
  try {
    const raw = await readFile(LOG_FILE, "utf8");
    const parsed = JSON.parse(raw) as LogEntry[];
    cache = Array.isArray(parsed) ? parsed : [];
  } catch {
    cache = [];
  }
  return cache;
}

export async function appendLog(entry: Omit<LogEntry, "id" | "at"> & { at?: string }): Promise<LogEntry> {
  const rows = await load();
  const row: LogEntry = {
    id: Math.random().toString(36).slice(2, 10),
    at: entry.at ?? new Date().toISOString(),
    ...entry,
  };
  rows.unshift(row);
  cache = rows.slice(0, MAX_ENTRIES);
  await mkdir(DATA_DIR, { recursive: true });
  await writeFile(LOG_FILE, JSON.stringify(cache, null, 2), "utf8");
  return row;
}

export async function readLog(limit = 60): Promise<LogEntry[]> {
  const rows = await load();
  return rows.slice(0, limit);
}