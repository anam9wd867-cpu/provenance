import { cacheGet, cacheSet } from "./cache";

export type CgResult<T> = { data: T; endpoint: string; url: string };

export class CgError extends Error {
  constructor(message: string, readonly status: number, readonly endpoint: string) {
    super(message);
    this.name = "CgError";
  }
}

const PLAN: "pro" | "demo" = (process.env.COINGECKO_PLAN || "pro").toLowerCase() === "demo" ? "demo" : "pro";
const KEY = (process.env.COINGECKO_API_KEY || "").trim();

export const USING_KEY = Boolean(KEY);
export const API_ROOT = !KEY
  ? "https://api.coingecko.com/api/v3"
  : PLAN === "pro"
    ? "https://pro-api.coingecko.com/api/v3"
    : "https://api.coingecko.com/api/v3";

function authHeaders(): Record<string, string> {
  if (!KEY) return {};
  return PLAN === "pro" ? { "x-cg-pro-api-key": KEY } : { "x-cg-demo-api-key": KEY };
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export async function cg<T>(path: string, opts: { retries?: number; revalidate?: number } = {}): Promise<CgResult<T>> {
  const retries = opts.retries ?? 1;
  const revalidate = opts.revalidate ?? 60_000;
  const url = API_ROOT + path;
  const cached = cacheGet<CgResult<T>>(url);
  if (cached) return cached;

  let lastErr: unknown = null;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 20_000);
    try {
      const res = await fetch(url, {
        headers: { accept: "application/json", ...authHeaders() },
        signal: controller.signal,
        cache: "no-store",
      });
      if (!res.ok) {
        const body = await res.text().catch(() => "");
        const err = new CgError(describe(res.status, body), res.status, path);
        if ((res.status === 429 || res.status >= 500) && attempt < retries) {
          lastErr = err;
          await sleep(700 * (attempt + 1));
          continue;
        }
        throw err;
      }
      const data = (await res.json()) as T;
      const out = { data, endpoint: path, url };
      cacheSet(url, out, revalidate);
      return out;
    } catch (e) {
      if (e instanceof CgError) throw e;
      lastErr = e;
      if (attempt < retries) {
        await sleep(500 * (attempt + 1));
        continue;
      }
    } finally {
      clearTimeout(timer);
    }
  }
  const message = lastErr instanceof Error ? lastErr.message : "network error";
  throw new CgError(message, 0, path);
}

function describe(status: number, body: string): string {
  if (status === 401 || status === 403) return "Coingecko rejected the request — check COINGECKO_API_KEY and COINGECKO_PLAN.";
  if (status === 402) return "This endpoint is above the current Coingecko plan.";
  if (status === 404) return "Coingecko has no record for that query.";
  if (status === 429) return "Coingecko rate limit hit — retry in a few seconds.";
  const snippet = body.replace(/\s+/g, " ").slice(0, 180);
  return "Coingecko returned " + status + (snippet ? ": " + snippet : "");
}

export type SearchCoin = {
  id: string;
  name: string;
  symbol: string;
  market_cap_rank: number | null;
  large?: string;
  thumb?: string;
};

export async function searchCoins(query: string): Promise<SearchCoin[]> {
  const q = encodeURIComponent(query.trim());
  const { data } = await cg<{ coins: SearchCoin[] }>("/search?query=" + q);
  return data.coins ?? [];
}

export type CoinDetail = {
  id: string;
  symbol: string;
  name: string;
  image?: { large?: string; small?: string };
  market_cap_rank: number | null;
  categories?: (string | null)[];
  platforms?: Record<string, string>;
  detail_platforms?: Record<string, { decimal_place?: number | null; contract_address?: string }>;
  links?: { homepage?: string[]; blockchain_site?: string[] };
  genesis_date?: string | null;
  market_data?: {
    current_price?: Record<string, number>;
    market_cap?: Record<string, number>;
    fully_diluted_valuation?: Record<string, number>;
    total_volume?: Record<string, number>;
    circulating_supply?: number;
    total_supply?: number | null;
    max_supply?: number | null;
    price_change_percentage_7d?: number | null;
    price_change_percentage_30d?: number | null;
    price_change_percentage_24h?: number | null;
    price_change_percentage_1y?: number | null;
    ath?: Record<string, number>;
    ath_change_percentage?: Record<string, number>;
  };
  last_updated?: string;
};

export async function getCoin(id: string): Promise<CgResult<CoinDetail>> {
  const p = "/coins/" + encodeURIComponent(id) + "?localization=false&tickers=false&market_data=true&community_data=false&developer_data=false&sparkline=false";
  return cg<CoinDetail>(p, { retries: 2 });
}

export type ChartPoint = [number, number];

export async function marketChart(id: string, days: number): Promise<CgResult<{ prices: ChartPoint[]; total_volumes: ChartPoint[] }>> {
  const p = "/coins/" + encodeURIComponent(id) + "/market_chart?vs_currency=usd&days=" + days + "&interval=daily";
  return cg(p, { retries: 2 });
}

export type MarketRow = {
  id: string;
  symbol: string;
  name: string;
  market_cap: number;
  price_change_percentage_7d_in_currency?: number | null;
};

export async function categoryMarkets(category: string): Promise<CgResult<MarketRow[]>> {
  const p = "/coins/markets?vs_currency=usd&category=" + encodeURIComponent(category) + "&order=market_cap_desc&per_page=8&page=1&price_change_percentage=7d";
  return cg<MarketRow[]>(p, { retries: 1 });
}

// ---------- onchain (GeckoTerminal-style endpoints on the Coingecko API) ----------

// The onchain payload nests real attributes under data.attributes and spreads the
// rest of the response (relationships, id, type) alongside them. Reading only
// data.attributes silently loses pools, dex ids and holder counts, so flatten
// the two levels instead of picking one.
function flatten(raw: any): any {
  if (!raw || typeof raw !== "object") return raw;
  if (Array.isArray(raw)) return raw;
  const attrs = raw.attributes && typeof raw.attributes === "object" ? raw.attributes : raw;
  if (raw.attributes && typeof raw.attributes === "object") return { ...raw, ...raw.attributes };
  const inner = raw.data;
  if (inner && typeof inner === "object" && !Array.isArray(inner)) return flatten(inner);
  return attrs;
}

export type HolderDistribution = {
  count?: number;
  distribution_percentage?: { top_10?: string; ["11_20"]?: string; ["21_40"]?: string; rest?: string };
};

export type OnchainInfo = {
  address?: string;
  name?: string;
  symbol?: string;
  decimals?: number;
  coingecko_coin_id?: string | null;
  total_supply?: string | number | null;
  price_usd?: string | number | null;
  fdv_usd?: string | number | null;
  market_cap_usd?: string | number | null;
  total_reserve_in_usd?: string | number | null;
  volume_usd?: { h1?: string; h6?: string; h24?: string };
  holders?: HolderDistribution;
  categories?: { id?: string; name?: string }[];
  gt_score?: number | null;
  gt_verified?: boolean;
  is_honeypot?: boolean | string;
};

export async function onchainTokenInfo(network: string, address: string): Promise<CgResult<OnchainInfo> | null> {
  const p = "/onchain/networks/" + network + "/tokens/" + address + "/info";
  try {
    const res = await cg<any>(p, { retries: 1 });
    return { ...res, data: flatten(res.data) as OnchainInfo };
  } catch {
    return null;
  }
}

export type OnchainPool = {
  name: string;
  dex: string;
  reserveUsd: number | null;
  createdAt: string | null;
  transactions24h: number | null;
};

type PoolPage = { pools: OnchainPool[]; totalReserve: number; truncated: boolean };

function readPools(res: CgResult<any>): PoolPage {
  const list: any[] = Array.isArray(res.data?.data) ? res.data.data : [];
  const pools: OnchainPool[] = [];
  for (const raw of list) {
    const a = raw?.attributes ?? {};
    pools.push({
      name: a?.name ?? "Unknown pool",
      dex: raw?.relationships?.dex?.data?.id ?? a?.dex ?? "unknown",
      reserveUsd: toNumber(a?.reserve_in_usd),
      createdAt: a?.pool_created_at ?? null,
      transactions24h: toNumber(a?.transactions?.h24?.buys) !== null
        ? (toNumber(a.transactions.h24.buys) ?? 0) + (toNumber(a.transactions.h24.sells) ?? 0)
        : null,
    });
  }
  const totalReserve = pools.reduce((sum, p) => sum + (p.reserveUsd ?? 0), 0);
  return { pools, totalReserve, truncated: list.length === 20 };
}

/**
 * Liquidity needs the whole pool set, not the first page. A single page of
 * twenty pools misses the deep Raydium pools that sit further down the
 * ranking, which understates the number by two orders of magnitude.
 */
export async function onchainPools(network: string, address: string, maxPages = 5): Promise<CgResult<PoolPage> | null> {
  const pages: CgResult<any>[] = [];
  try {
    for (let page = 1; page <= maxPages; page++) {
      const p = "/onchain/networks/" + network + "/tokens/" + address + "/pools?page=" + page + "&sort=h24_volume_usd_desc";
      const res = await cg<any>(p, { retries: 1 });
      pages.push(res);
      const size = Array.isArray(res.data?.data) ? res.data.data.length : 0;
      if (size < 20) break;
    }
  } catch {
    if (pages.length === 0) return null;
  }
  const merged: PoolPage = { pools: [], totalReserve: 0, truncated: pages.length > 0 && pages[pages.length - 1].data?.data?.length === 20 };
  for (const res of pages) {
    const read = readPools(res);
    merged.pools.push(...read.pools);
    merged.totalReserve += read.totalReserve;
    merged.truncated = read.truncated;
  }
  merged.pools.sort((a, b) => (b.reserveUsd ?? 0) - (a.reserveUsd ?? 0));
  const first = pages[0] ?? { endpoint: "/onchain/networks/" + network + "/tokens/" + address + "/pools", url: API_ROOT };
  return {
    data: merged,
    endpoint: first.endpoint.split("?")[0] + "?pages=1.." + pages.length,
    url: first.url,
  };
}

export type TopHolderRaw = {
  address?: string;
  holder_address?: string;
  value?: string;
  share?: string;
  percentage?: string;
  holding_value_in_usd?: string;
};

export async function onchainTopHolders(network: string, address: string): Promise<CgResult<TopHolderRaw[]> | null> {
  const p = "/onchain/networks/" + network + "/tokens/" + address + "/top_holders?holders=10";
  try {
    const res = await cg<any>(p, { retries: 1 });
    const flat = flatten(res.data);
    const list: any[] = Array.isArray(flat) ? flat : Array.isArray(flat?.holders) ? flat.holders : [];
    return { ...res, data: list };
  } catch {
    return null;
  }
}

/**
 * Recent swaps. This is the only window into who is actually trading: a handful
 * of large trades next to a thin pool is a different token from one with broad flow.
 */
export type Trade = {
  side: string;
  volumeUsd: number | null;
  from: string;
  dex: string;
  at: string;
  anomalous: boolean;
};

export async function onchainTrades(network: string, address: string, minUsd = 1000): Promise<CgResult<Trade[]> | null> {
  const p = "/onchain/networks/" + network + "/tokens/" + address + "/trades?trade_volume_in_usd_greater_than=" + minUsd;
  try {
    const res = await cg<any>(p, { retries: 1 });
    const rows: any[] = Array.isArray(res.data?.data) ? res.data.data : [];
    const trades = rows
      .map((r) => {
        const a = r?.attributes ?? {};
        return {
          side: String(a?.kind ?? "trade"),
          volumeUsd: toNumber(a?.volume_in_usd),
          from: String(a?.tx_from_address ?? ""),
          dex: String(a?.pool_dex ?? ""),
          at: String(a?.block_timestamp ?? ""),
          anomalous: a?.is_anomalous === true,
        };
      })
      .filter((t) => t.volumeUsd !== null);
    return { ...res, data: trades };
  } catch {
    return null;
  }
}

function toNumber(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v))) return Number(v);
  return null;
}

export async function coinByContract(platform: string, address: string): Promise<CoinDetail | null> {
  const p = "/coins/" + platform + "/contract/" + address;
  try {
    const { data } = await cg<CoinDetail>(p, { retries: 1 });
    return data;
  } catch {
    return null;
  }
}