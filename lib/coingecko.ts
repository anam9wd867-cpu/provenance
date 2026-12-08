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

function nibble(raw: any): any {
  if (raw && raw.data && !Array.isArray(raw.data)) {
    const d = raw.data;
    if (d.attributes) return d.attributes;
    return d;
  }
  return raw;
}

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
};

export async function onchainTokenInfo(network: string, address: string): Promise<CgResult<OnchainInfo> | null> {
  const p = "/onchain/networks/" + network + "/tokens/" + address + "/info";
  try {
    const res = await cg<any>(p, { retries: 1 });
    return { ...res, data: nibble(res.data) as OnchainInfo };
  } catch {
    return null;
  }
}

export type OnchainPoolRaw = {
  id?: string;
  attributes?: {
    name?: string;
    address?: string;
    base_token_price_usd?: string;
    reserve_in_usd?: string;
    pool_created_at?: string | null;
    fdv_usd?: string;
    market_cap_usd?: string;
    volume_usd?: { h24?: string };
    relationships?: unknown;
    dex?: string;
  };
};

export async function onchainPools(network: string, address: string): Promise<CgResult<OnchainPoolRaw[]> | null> {
  const p = "/onchain/networks/" + network + "/tokens/" + address + "/pools?page=1&sort=h24_volume_usd_desc";
  try {
    const res = await cg<any>(p, { retries: 1 });
    const list: any[] = Array.isArray(res.data?.data) ? res.data.data : [];
    return { ...res, data: list };
  } catch {
    return null;
  }
}

export type TopHolderRaw = { address?: string; value?: string; percentage?: string; holding_value_in_usd?: string };

export async function onchainTopHolders(network: string, address: string): Promise<CgResult<TopHolderRaw[]> | null> {
  const p = "/onchain/networks/" + network + "/tokens/" + address + "/top_holders?holders=10";
  try {
    const res = await cg<any>(p, { retries: 1 });
    const body = res.data?.data;
    const raw = body?.attributes ?? body;
    const list: any[] = Array.isArray(raw) ? raw : Array.isArray(raw?.holders) ? raw.holders : [];
    return { ...res, data: list };
  } catch {
    return null;
  }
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
