import {
  API_ROOT,
  categoryMarkets,
  coinByContract,
  getCoin,
  marketChart,
  onchainPools,
  onchainTrades,
  onchainTokenInfo,
  onchainTopHolders,
  searchCoins,
  type CgError,
  type ChartPoint,
  type CoinDetail,
  type OnchainPool,
} from "./coingecko";
import { getMintInfo, isValidAddress, cluster } from "./solana";
import { cacheGet, cacheSet } from "./cache";
import { assess } from "./risk";
import { big, count, pct, short, usd } from "./format";
import type { Fact, FlowSummary, Holder, SecurityFlag, SourceRef, TokenBundle } from "./types";

const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const num = (v: unknown): number | null => {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v))) return Number(v);
  return null;
};

const minOf = (xs: (number | null)[]): number | null => {
  const nums = xs.filter(isNum);
  return nums.length > 0 ? Math.min(...nums) : null;
};
const maxOf = (xs: (number | null)[]): number | null => {
  const nums = xs.filter(isNum);
  return nums.length > 0 ? Math.max(...nums) : null;
};

const ADDRESS_RE = /[1-9A-HJ-NP-Za-km-z]{32,44}/;

export function extractAddress(query: string): string | null {
  const m = query.match(ADDRESS_RE);
  return m ? m[0] : null;
}

export type Resolution = {
  coinId: string | null;
  mint: string | null;
  name: string;
  symbol: string;
  image: string | null;
  rank: number | null;
  detail: CoinDetail | null;
  source: "contract" | "search" | "onchain" | "none";
  warnings: string[];
};

export async function resolveToken(rawQuery: string): Promise<Resolution> {
  const warnings: string[] = [];
  const query = rawQuery.trim();
  const address = extractAddress(query);
  const cleaned = query.replace(/^\$/, "").trim();

  if (address) {
    const byContract = await coinByContract("solana", address).catch(() => null);
    if (byContract) {
      return {
        coinId: byContract.id,
        mint: address,
        name: byContract.name,
        symbol: byContract.symbol.toUpperCase(),
        image: byContract.image?.large ?? null,
        rank: byContract.market_cap_rank ?? null,
        detail: byContract,
        source: "contract",
        warnings,
      };
    }
    const onchain = await onchainTokenInfo("solana", address);
    if (onchain?.data?.coingecko_coin_id) {
      const detail = await getCoin(onchain.data.coingecko_coin_id).then((r) => r.data).catch(() => null);
      return {
        coinId: onchain.data.coingecko_coin_id,
        mint: address,
        name: onchain.data.name || detail?.name || "Unknown token",
        symbol: (onchain.data.symbol || detail?.symbol || "???").toUpperCase(),
        image: detail?.image?.large ?? null,
        rank: detail?.market_cap_rank ?? null,
        detail,
        source: "onchain",
        warnings,
      };
    }
    // Last resort: search the address itself.
    const hits = await searchCoins(address).catch(() => []);
    if (hits.length > 0) {
      const detail = await getCoin(hits[0].id).then((r) => r.data).catch(() => null);
      return {
        coinId: hits[0].id,
        mint: detail?.platforms?.solana ?? address,
        name: hits[0].name,
        symbol: hits[0].symbol.toUpperCase(),
        image: hits[0].large ?? null,
        rank: hits[0].market_cap_rank,
        detail,
        source: "search",
        warnings,
      };
    }
    warnings.push("That address is not indexed by Coingecko, onchain, or search. Double-check the mint.");
    return { coinId: null, mint: address, name: "Unknown token", symbol: "???", image: null, rank: null, detail: null, source: "none", warnings };
  }

  const hits = await searchCoins(cleaned);
  if (hits.length === 0) {
    warnings.push('No Coingecko asset matches "' + cleaned + '".');
    return { coinId: null, mint: null, name: "Unknown token", symbol: "???", image: null, rank: null, detail: null, source: "none", warnings };
  }
  const wanted = cleaned.toLowerCase();
  const ranked = [...hits].sort((a, b) => (a.market_cap_rank ?? 1e9) - (b.market_cap_rank ?? 1e9));
  const best =
    hits.find((h) => h.symbol.toLowerCase() === wanted) ??
    hits.find((h) => h.name.toLowerCase() === wanted) ??
    ranked[0];
  const detail = await getCoin(best.id).then((r) => r.data).catch(() => null);
  if (!detail) warnings.push("Coingecko matched " + best.id + " but the detail call failed.");
  return {
    coinId: best.id,
    mint: detail?.platforms?.solana || null,
    name: detail?.name ?? best.name,
    symbol: (detail?.symbol ?? best.symbol).toUpperCase(),
    image: detail?.image?.large ?? best.large ?? null,
    rank: detail?.market_cap_rank ?? best.market_cap_rank ?? null,
    detail,
    source: "search",
    warnings,
  };
}

function volatility(points: ChartPoint[]): number | null {
  if (points.length < 8) return null;
  const returns: number[] = [];
  for (let i = 1; i < points.length; i++) {
    const prev = points[i - 1][1];
    const cur = points[i][1];
    if (prev > 0 && cur > 0) returns.push(Math.log(cur / prev));
  }
  if (returns.length < 5) return null;
  const mean = returns.reduce((a, b) => a + b, 0) / returns.length;
  const variance = returns.reduce((a, b) => a + (b - mean) ** 2, 0) / (returns.length - 1);
  return Math.sqrt(variance) * Math.sqrt(365) * 100;
}

export async function buildBundle(rawQuery: string): Promise<TokenBundle> {
  const cacheKey = "bundle:" + rawQuery.trim().toLowerCase();
  const cached = cacheGet<TokenBundle>(cacheKey);
  if (cached) return cached;
  const resolved = await resolveToken(rawQuery);
  const warnings = [...resolved.warnings];
  const now = new Date().toISOString();
  const facts: Fact[] = [];
  const sources: SourceRef[] = [];

  const push = (
    id: string,
    label: string,
    display: string,
    raw: number | null,
    endpoint: string,
    url: string,
  ) => {
    facts.push({ id, label, display, raw, endpoint, url, fetchedAt: now });
    if (endpoint && !sources.some((s) => s.endpoint === endpoint)) {
      sources.push({ label: endpoint.split("?")[0], endpoint, url });
    }
  };

  const d = resolved.detail;
  const md = d?.market_data;
  const price = num(md?.current_price?.usd);
  const mcap = num(md?.market_cap?.usd);
  const fdv = num(md?.fully_diluted_valuation?.usd);
  const vol24 = num(md?.total_volume?.usd);

  const coinPath = "/coins/" + (resolved.coinId ?? "?") + "?localization=false&market_data=true";
  const coinUrl = API_ROOT + coinPath;

  if (price !== null) push("F1", "Price", usd(price), price, coinPath, coinUrl);
  if (mcap !== null) push("F2", "Market cap", usd(mcap), mcap, coinPath, coinUrl);
  if (fdv !== null) push("F3", "Fully diluted valuation", usd(fdv), fdv, coinPath, coinUrl);
  if (vol24 !== null) push("F4", "Volume, one day", usd(vol24), vol24, coinPath, coinUrl);

  const ch24 = num(md?.price_change_percentage_24h);
  const ch7 = num(md?.price_change_percentage_7d);
  const ch30 = num(md?.price_change_percentage_30d);
  if (ch24 !== null) push("F5", "Change, one day", pct(ch24), ch24, coinPath, coinUrl);
  if (ch7 !== null) push("F6", "Change, seven days", pct(ch7), ch7, coinPath, coinUrl);
  if (ch30 !== null) push("F7", "Change, thirty days", pct(ch30), ch30, coinPath, coinUrl);

  const drawdown = num(md?.ath_change_percentage?.usd);
  if (drawdown !== null) push("F8", "Below all-time high", pct(drawdown), drawdown, coinPath, coinUrl);
  if (resolved.rank !== null) push("F17", "CoinGecko rank", "#" + resolved.rank, resolved.rank, coinPath, coinUrl);

  const circ = num(md?.circulating_supply);
  const total = num(md?.total_supply);
  const max = num(md?.max_supply);
  const floatBase = max ?? total;
  if (circ !== null && floatBase !== null && floatBase > 0) {
    const floatPct = (circ / floatBase) * 100;
    push("F9", "Circulating supply", pct(floatPct) + " of " + count(floatBase) + " tokens", floatPct, coinPath, coinUrl);
  }

  // ---------- Solana onchain ----------
  const mint = resolved.mint;
  let security: SecurityFlag[] = [];
  let holders: Holder[] = [];
  let pools: OnchainPool[] = [];
  let liquidity: number | null = null;
  let top10: number | null = null;
  let ageDays: number | null = null;
  let holderCount: number | null = null;
  let flow: FlowSummary | null = null;

  if (mint) {
    const mintInfo = await getMintInfo(mint);
    if (mintInfo.exists) {
      security = [
        {
          label: "Mint authority",
          ok: !mintInfo.mintAuthority,
          detail: mintInfo.mintAuthority ? "Live: " + short(mintInfo.mintAuthority, 6, 6) : "Revoked",
        },
        {
          label: "Freeze authority",
          ok: !mintInfo.freezeAuthority,
          detail: mintInfo.freezeAuthority ? "Live: " + short(mintInfo.freezeAuthority, 6, 6) : "Revoked",
        },
      ];
      push(
        "F12",
        "Mint authority",
        mintInfo.mintAuthority ? "live (" + short(mintInfo.mintAuthority, 4, 4) + ")" : "revoked",
        mintInfo.mintAuthority ? 1 : 0,
        "/solana/getParsedAccountInfo",
        "https://solana." + (cluster() === "devnet" ? "devnet" : "mainnet") + ".solana.com",
      );
      push(
        "F13",
        "Freeze authority",
        mintInfo.freezeAuthority ? "live (" + short(mintInfo.freezeAuthority, 4, 4) + ")" : "revoked",
        mintInfo.freezeAuthority ? 1 : 0,
        "/solana/getParsedAccountInfo",
        "https://solana." + (cluster() === "devnet" ? "devnet" : "mainnet") + ".solana.com",
      );
      if (mintInfo.supply !== null && mintInfo.decimals !== null) {
        const human = mintInfo.supply / 10 ** mintInfo.decimals;
        push("F20", "Onchain supply", count(human) + " tokens", human, "/solana/getParsedAccountInfo", "https://solana." + (cluster() === "devnet" ? "devnet" : "mainnet") + ".solana.com");
      }
    }

    const [infoRes, poolRes, holderRes, tradeRes] = await Promise.all([
      onchainTokenInfo("solana", mint),
      onchainPools("solana", mint),
      onchainTopHolders("solana", mint),
      onchainTrades("solana", mint),
    ]);

    if (!infoRes && !poolRes && !holderRes) {
      warnings.push("Onchain endpoints need a Coingecko API key on this plan — liquidity, holders and pool data are omitted.");
    }

    if (infoRes) {
      const attrs = infoRes.data;
      holderCount = num(attrs?.holders?.count);
      const dist = attrs?.holders?.distribution_percentage;
      const top10Dist = num(dist?.top_10);
      if (holderCount !== null) {
        push("F21", "Holders", count(holderCount), holderCount, infoRes.endpoint, infoRes.url);
      }
      if (top10Dist !== null && top10Dist > 0) {
        push("F22", "Top-ten share (indexed)", pct(top10Dist) + " of supply", top10Dist, infoRes.endpoint, infoRes.url);
      }
      const score = num(attrs?.gt_score);
      if (score !== null) push("F23", "GT trust score", big(score), score, infoRes.endpoint, infoRes.url);
    }

    if (poolRes && poolRes.data.pools.length > 0) {
      const page = poolRes.data;
      if (page.truncated) {
        warnings.push("Only the deepest pool pages were sampled; liquidity is a floor, not a total.");
      }
      pools = page.pools.slice(0, 5);
      if (page.totalReserve > 0) {
        liquidity = page.totalReserve;
        push("F10", "Pool liquidity", usd(page.totalReserve), page.totalReserve, poolRes.endpoint, poolRes.url);
      }
      const biggest = page.pools[0];
      if (biggest?.reserveUsd) {
        push("F19", "Largest pool", biggest.name + " holds " + usd(biggest.reserveUsd), biggest.reserveUsd, poolRes.endpoint, poolRes.url);
      }
      const oldest = page.pools
        .map((p) => (p.createdAt ? Date.parse(p.createdAt) : NaN))
        .filter((t) => Number.isFinite(t))
        .sort((a, b) => a - b)[0];
      if (Number.isFinite(oldest)) ageDays = (Date.now() - oldest) / 86_400_000;
    }

    if (holderRes && holderRes.data.length > 0) {
      holders = holderRes.data.slice(0, 10).map((h): Holder => ({
        address: h?.address ?? h?.holder_address ?? "",
        percent: num(h?.percentage) ?? (num(h?.share) !== null ? num(h.share)! * 100 : null),
        valueUsd: num(h?.holding_value_in_usd) ?? num(h?.value),
      }));
      const sum = holders.reduce((acc, h) => acc + (h.percent ?? 0), 0);
      if (sum > 0) {
        top10 = sum;
        push("F11", "Top-ten holders", pct(sum) + " of supply", sum, holderRes.endpoint, holderRes.url);
      }
    }

    if (tradeRes && tradeRes.data.length > 0) {
      const trades = tradeRes.data;
      const buys = trades.filter((t) => t.side === "buy");
      const sells = trades.filter((t) => t.side === "sell");
      const buyVol = buys.reduce((s, t) => s + (t.volumeUsd ?? 0), 0);
      const sellVol = sells.reduce((s, t) => s + (t.volumeUsd ?? 0), 0);
      const wallets = new Set(trades.map((t) => t.from).filter(Boolean));
      const anomalous = trades.filter((t) => t.anomalous).length;
      const newest = trades
        .map((t) => Date.parse(t.at))
        .filter((t) => Number.isFinite(t))
        .sort((x, y) => y - x)[0];

      flow = {
        trades: trades.length,
        wallets: wallets.size,
        buys: buys.length,
        sells: sells.length,
        buyVolumeUsd: buyVol,
        sellVolumeUsd: sellVol,
        anomalous,
        newestAt: Number.isFinite(newest) ? new Date(newest).toISOString() : null,
        endpoint: tradeRes.endpoint,
        url: tradeRes.url,
      };

      push(
        "F24",
        "Recent flow",
        "bought " + usd(buyVol) + " / sold " + usd(sellVol),
        buyVol - sellVol,
        tradeRes.endpoint,
        tradeRes.url,
      );
      push(
        "F25",
        "Trades sampled",
        trades.length + " swaps from " + wallets.size + " wallets",
        trades.length,
        tradeRes.endpoint,
        tradeRes.url,
      );
      const newestMinutes = Number.isFinite(newest) ? Math.max(0, Math.round((Date.now() - newest) / 60_000)) : null;
      if (newestMinutes !== null) {
        push(
          "F26",
          "Latest large swap",
          newestMinutes < 90 ? newestMinutes + " minutes ago" : Math.round(newestMinutes / 60) + " hours ago",
          newestMinutes,
          tradeRes.endpoint,
          tradeRes.url,
        );
      }

      // A quiet tape at the $1k cut-off is not the same as a quiet tape. If the
      // sampled swaps are all old, retry at a lower cut-off so the agent can tell
      // "thin but alive" from "nobody is trading".
      if (newestMinutes === null || newestMinutes > 120) {
        const quieter = await onchainTrades("solana", mint, 100).catch(() => null);
        const quietNewest = (quieter?.data ?? [])
          .map((t) => Date.parse(t.at))
          .filter((t) => Number.isFinite(t))
          .sort((x, y) => y - x)[0];
        if (Number.isFinite(quietNewest)) {
          const minutes = Math.max(0, Math.round((Date.now() - quietNewest) / 60_000));
          if (newestMinutes === null || minutes < newestMinutes) {
            const idx = facts.findIndex((f) => f.id === "F26");
            const display = minutes < 90 ? minutes + " minutes ago" : Math.round(minutes / 60) + " hours ago";
            const fact = {
              id: "F26",
              label: "Latest swap over $100",
              display,
              raw: minutes,
              endpoint: quieter!.endpoint,
              url: quieter!.url,
              fetchedAt: now,
            };
            if (idx >= 0) facts[idx] = fact;
            else facts.push(fact);
          }
        }
      }
      if (anomalous > 0) {
        push("F27", "Flagged swaps", String(anomalous) + " of " + trades.length, anomalous, tradeRes.endpoint, tradeRes.url);
      }
    }

  } else {
    warnings.push("No Solana mint found for this asset, so onchain checks were skipped.");
  }

  if (ageDays === null && d?.genesis_date) {
    const g = Date.parse(d.genesis_date);
    if (Number.isFinite(g)) ageDays = (Date.now() - g) / 86_400_000;
  }
  if (ageDays !== null) {
    push("F14", "Trading history", ageDays < 1 ? "under one day" : Math.round(ageDays) + " days", ageDays, coinPath, coinUrl);
  }

  // ---------- chart-derived signals ----------
  let vol30: number | null = null;
  let comparables: { name: string; change7d: number }[] = [];
  const category = (d?.categories ?? []).filter((c): c is string => !!c && !/^(smart contract platform|layer 1|ftx holdings|proof of stake|made in usa|solana ecosystem)$/i.test(c))[0];

  const [chart, compRes] = await Promise.all([
    resolved.coinId ? marketChart(resolved.coinId, 90).catch(() => null) : Promise.resolve(null),
    category ? categoryMarkets(category).catch(() => null) : Promise.resolve(null),
  ]);

  if (chart) {
    vol30 = volatility(chart.data.prices ?? []);
    if (vol30 !== null) push("F18", "Realised volatility, thirty days", pct(vol30, 0) + " annualised", vol30, chart.endpoint, chart.url);
  }

  if (category) {
    const res = compRes;
    if (res?.data) {
      comparables = res.data
        .filter((row) => row.id !== resolved.coinId)
        .filter((row) => isNum(row.price_change_percentage_7d_in_currency))
        .slice(0, 4)
        .map((row) => ({ name: row.symbol.toUpperCase(), change7d: row.price_change_percentage_7d_in_currency as number }));
      comparables.forEach((c, i) => {
        push("C" + (i + 1), "Comparable: " + c.name, c.name + " " + pct(c.change7d) + " over seven days", c.change7d, res.endpoint, res.url);
      });
    }
  }

  if (vol24 !== null && mcap && mcap > 0) {
    push("F15", "Turnover", pct((vol24 / mcap) * 100) + " of market cap per day", (vol24 / mcap) * 100, "derived from F4 and F2", "");
  }
  if (liquidity !== null && mcap && mcap > 0) {
    push("F16", "Liquidity vs market cap", pct((liquidity / mcap) * 100), (liquidity / mcap) * 100, "derived from F10 and F2", "");
  }

  const assessment = assess({
    liquidityUsd: liquidity,
    marketCap: mcap,
    fdv,
    volume24h: vol24,
    top10Pct: top10,
    mintAuthority: security.find((s) => s.label === "Mint authority")?.ok === false ? "yes" : null,
    freezeAuthority: security.find((s) => s.label === "Freeze authority")?.ok === false ? "yes" : null,
    drawdownFromAth: drawdown,
    ageDays,
    volatility30d: vol30,
    holderCount,
    anomalousSwaps: flow ? flow.anomalous : null,
    priceChange7d: ch7,
    priceChange30d: ch30,
  });

  const bundle: TokenBundle = {
    query: rawQuery,
    coinId: resolved.coinId,
    name: resolved.name,
    symbol: resolved.symbol,
    image: resolved.image,
    mint,
    coinPage: d ? "https://www.coingecko.com/en/coins/" + d.id : null,
    rank: resolved.rank,
    categories: (d?.categories ?? []).filter((c): c is string => !!c).slice(0, 4),
    facts,
    findings: assessment.findings,
    sources,
    pools,
    holders,
    security,
    flow,
    warnings,
    fetchedAt: now,
  };
  if (bundle.facts.length >= 3) cacheSet(cacheKey, bundle, 90_000);
  return bundle;
}