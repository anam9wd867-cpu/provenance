import type { Fact, Memo, TokenBundle } from "./types";
import { assess } from "./risk";
import { pct, usd } from "./format";

const missing = (id: string, facts: Map<string, Fact>) => !facts.has(id);

export function writeMemo(bundle: TokenBundle): Memo {
  const facts = new Map(bundle.facts.map((f) => [f.id, f]));
  const has = (id: string) => facts.has(id);
  const val = (id: string) => facts.get(id)?.display ?? "";
  const cite = (id: string) => "[[" + id + "]]";
  const at = (id: string) => val(id) + cite(id);

  const assessment = assess({
    liquidityUsd: facts.get("F10")?.raw ?? null,
    marketCap: facts.get("F2")?.raw ?? null,
    fdv: facts.get("F3")?.raw ?? null,
    volume24h: facts.get("F4")?.raw ?? null,
    top10Pct: facts.get("F11")?.raw ?? null,
    mintAuthority: facts.get("F12")?.raw === 1 ? "yes" : null,
    freezeAuthority: facts.get("F13")?.raw === 1 ? "yes" : null,
    drawdownFromAth: facts.get("F8")?.raw ?? null,
    ageDays: facts.get("F14")?.raw ?? null,
    volatility30d: facts.get("F18")?.raw ?? null,
    holderCount: facts.get("F21")?.raw ?? null,
    anomalousSwaps: facts.get("F27")?.raw ?? null,
    priceChange7d: facts.get("F6")?.raw ?? null,
    priceChange30d: facts.get("F7")?.raw ?? null,
  });

  const scoreFact: Fact = {
    id: "FV",
    label: "Provenance score",
    display: assessment.score + " out of 100",
    raw: assessment.score,
    endpoint: "/internal/risk-model",
    url: "",
    fetchedAt: bundle.fetchedAt,
  };

  const sections: { heading: string; body: string }[] = [];
  const core = ["F1", "F2", "F4", "F10", "F11", "F12"].filter((id) => has(id)).length;
  const underpowered = core < 2;
  const grade = underpowered ? "Unrated" : assessment.grade;
  const headline = underpowered
    ? "The data source returned too little to score this token. Treat an empty report as a warning, not a clean bill."
    : assessment.headline;

  // 1. Verdict
  sections.push({
    heading: "Verdict",
    body:
      grade +
      ". " +
      headline +
      " The model scores this " +
      at("FV") +
      " on structure alone: supply control, liquidity depth, holder concentration, venue quality and history. It does not price narrative, team or chart patterns.",
  });

  // 2. Market picture
  {
    const parts: string[] = [];
    if (has("F1")) parts.push(nameOf(bundle) + " trades at " + at("F1"));
    if (has("F2")) parts.push("with a market cap of " + at("F2"));
    if (has("F3") && has("F2") && facts.get("F3")!.raw! > facts.get("F2")!.raw! * 1.05) {
      parts.push("against a fully diluted valuation of " + at("F3"));
    }
    if (has("F4")) parts.push("and " + at("F4") + " of volume in the last day");
    const lead = parts.length > 0 ? parts.join(" ") + "." : "";
    const moves: string[] = [];
    if (has("F5")) moves.push("one day " + at("F5"));
    if (has("F6")) moves.push("seven days " + at("F6"));
    if (has("F7")) moves.push("thirty days " + at("F7"));
    const moveLine = moves.length > 0 ? "Price change: " + moves.join(", ") + "." : "";
    const extra: string[] = [];
    if (has("F17")) extra.push("It sits at CoinGecko rank " + at("F17") + ".");
    if (has("F8")) extra.push("The token is " + at("F8") + " away from its all-time high.");
    if (has("F19")) extra.push("The busiest single venue is " + at("F19") + ".");
    sections.push({ heading: "Market picture", body: [lead, moveLine, extra.join(" ")].filter(Boolean).join(" ") });
  }

  // 3. Supply and control
  {
    const lines: string[] = [];
    if (has("F9")) lines.push("Circulating supply is " + at("F9") + ".");
    if (has("F20")) lines.push("The Solana mint reports " + at("F20") + " in existence.");
    if (has("F12")) {
      lines.push(
        facts.get("F12")!.raw === 1
          ? "Mint authority is " + at("F12") + ", so the supply ceiling is not enforced by the program."
          : "Mint authority is " + at("F12") + ", so no additional tokens can be issued.",
      );
    }
    if (has("F13")) {
      lines.push(
        facts.get("F13")!.raw === 1
          ? "Freeze authority is " + at("F13") + ", which gives an admin the power to block sells."
          : "Freeze authority is " + at("F13") + ", so accounts cannot be frozen by an admin.",
      );
    }
    if (lines.length > 0) sections.push({ heading: "Supply and control", body: lines.join(" ") });
  }

  // 4. Liquidity and holders
  {
    const lines: string[] = [];
    if (has("F10")) lines.push("Pool liquidity across Solana venues totals " + at("F10") + ".");
    if (has("F16")) lines.push("That is " + at("F16") + " of market cap, the number that decides how much size the book can absorb.");
    if (has("F11")) lines.push("The ten largest holders own " + at("F11") + ".");
    if (has("F21")) lines.push("The holder base is " + at("F21") + " wallets wide.");
    if (has("F15")) lines.push("Turnover runs at " + at("F15") + ".");
    if (has("F18")) lines.push("Realised volatility is " + at("F18") + ".");
    if (has("F24")) lines.push("Among recent large swaps, " + at("F24") + ".");
    if (has("F27")) lines.push("Coingecko flags " + at("F27") + " as anomalous.");
    if (lines.length > 0) sections.push({ heading: "Liquidity and holders", body: lines.join(" ") });
  }

  // 5. Comparables
  {
    const comps = bundle.facts.filter((f) => f.id.startsWith("C"));
    if (comps.length > 0) {
      sections.push({
        heading: "Same category, last seven days",
        body: comps.map((c) => val(c.id) + cite(c.id)).join(" · "),
      });
    }
  }

  // 6. What would change the call
  {
    const watch: string[] = [];
    if (has("F12") && facts.get("F12")!.raw === 1) watch.push("Mint authority being revoked would remove the largest single risk here.");
    if (has("F11")) watch.push("Top-ten concentration falling would widen the buyer base.");
    if (has("F10")) watch.push("Liquidity deepening relative to market cap would make exits cheaper.");
    if (has("F9")) watch.push("A rising circulating share would reduce unlock overhang.");
    if (has("F14")) watch.push("Simply surviving more time adds evidence that the current structure holds.");
    if (watch.length === 0) watch.push("Not enough structured data was returned to set conditions.");
    sections.push({ heading: "What would change the call", body: watch.join(" ") });
  }

  // 7. Method
  {
    const sources = bundle.sources.length;
    const caveats = bundle.warnings.length > 0 ? " Known gaps: " + bundle.warnings.join(" ") : "";
    sections.push({
      heading: "Method",
      body:
        "Every figure in this memo is a field returned by the CoinGecko API or read directly from the Solana blockchain at the timestamp below; the bracketed markers link to the exact endpoint that produced the number. The score is a fixed, published rule set, not a model guess. " +
        (sources > 0 ? "This memo draws on " + sources + " distinct endpoint response" + (sources === 1 ? "" : "s") + "." : "") +
        caveats,
    });
  }

  return {
    verdict: { grade, headline, score: assessment.score },
    sections: sections.filter((s) => s.body.trim().length > 0),
    facts: [...bundle.facts, scoreFact],
  };
}

function nameOf(bundle: TokenBundle): string {
  return bundle.name + " (" + bundle.symbol + ")";
}