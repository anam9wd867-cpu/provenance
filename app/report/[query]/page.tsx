import Link from "next/link";
import { buildBundle } from "@/lib/agent";
import { writeMemo } from "@/lib/memo";
import { MemoBody } from "@/components/MemoBody";
import { UnlockPanel } from "@/components/UnlockPanel";
import { SearchForm } from "@/components/SearchForm";
import { hasUnlocked } from "@/lib/session";
import { paywallEnabled, reportPriceLamports } from "@/lib/solana";
import { short } from "@/lib/format";

export const dynamic = "force-dynamic";

const gradeClass: Record<string, string> = {
  Clean: "g-clean",
  Watch: "g-watch",
  Caution: "g-caution",
  Avoid: "g-avoid",
};

const sevClass: Record<string, string> = {
  high: "sev-high",
  medium: "sev-medium",
  low: "sev-low",
  info: "sev-info",
};

export default async function ReportPage({ params }: { params: Promise<{ query: string }> }) {
  const { query } = await params;
  let bundle: Awaited<ReturnType<typeof buildBundle>> | null = null;
  let failure: string | null = null;

  try {
    bundle = await buildBundle(decodeURIComponent(query));
  } catch (error) {
    failure = error instanceof Error ? error.message : "The research pipeline failed.";
  }

  if (failure || !bundle || (bundle.facts.length === 0 && !bundle.coinId)) {
    return (
      <main>
        <section className="hero" style={{ paddingBottom: 10 }}>
          <div className="kicker">no report</div>
          <h1 className="display" style={{ fontSize: "clamp(32px, 4vw, 52px)" }}>
            Nothing to cite.
          </h1>
          <p className="lede">
            {failure || (bundle?.warnings[0] ?? "That query did not resolve to an asset with data behind it.")}
          </p>
          <SearchForm initial={decodeURIComponent(query)} autoFocus />
          <div className="chips">
            <Link href="/report/BONK" className="chip">Try BONK</Link>
            <Link href="/report/SOL" className="chip">Try SOL</Link>
          </div>
        </section>
      </main>
    );
  }

  const memo = writeMemo(bundle);
  const unlocked = await hasUnlocked(bundle.mint);
  const locked = paywallEnabled() && !unlocked;
  const priceSol = (reportPriceLamports() / 1e9).toFixed(3);

  const visible = locked ? memo.sections.slice(0, 1) : memo.sections;
  const concealed = locked ? memo.sections.slice(1, 2) : [];
  const shownFacts = locked ? memo.facts.slice(0, 8) : memo.facts;

  return (
    <main>
      <header className="report-head">
        <div className="token-id">
          {bundle.image ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={bundle.image} alt="" width={54} height={54} />
          ) : (
            <div style={{ width: 54, height: 54, borderRadius: "50%", background: "#20242b" }} />
          )}
          <div>
            <h2>
              {bundle.name} <span className="mono small dim">{bundle.symbol}</span>
            </h2>
            <div className="token-meta">
              {bundle.rank ? <span>rank #{bundle.rank}</span> : null}
              {bundle.mint ? (
                <span>
                  mint <code>{short(bundle.mint, 6, 6)}</code>
                </span>
              ) : null}
              <span>
                {bundle.pools.length} pool{bundle.pools.length === 1 ? "" : "s"} found
              </span>
              <span>fetched {new Date(bundle.fetchedAt).toUTCString()}</span>
              {bundle.coinPage ? (
                <a href={bundle.coinPage} target="_blank" rel="noreferrer">
                  CoinGecko ↗
                </a>
              ) : null}
            </div>
          </div>
        </div>
      </header>

      {bundle.warnings.length > 0 ? (
        <div className="warnbox">
          {bundle.warnings.map((w, i) => (
            <div key={i}>{w}</div>
          ))}
        </div>
      ) : null}

      <div className="report-grid">
        <main className="paper">
          <div className="paper-inner">
            <div className="grade-row">
              <div>
                <div className="grade-title">Verdict</div>
                <div className="grade-value">{memo.verdict.grade}</div>
              </div>
              <div className={"stamp " + (gradeClass[memo.verdict.grade] ?? "")}>{memo.verdict.score} / 100 · provenance</div>
            </div>

            <div className="memo">
              {visible.map((section, i) => (
                <div key={i}>
                  <h3>{section.heading}</h3>
                  <MemoBody body={section.body} facts={memo.facts} />
                </div>
              ))}
            </div>

            {locked ? (
              <div className="lock-wrap">
                <div className="locked-fade">
                  {concealed.map((section, i) => (
                    <div key={i}>
                      <h3>{section.heading}</h3>
                      <MemoBody body={section.body} facts={memo.facts} />
                    </div>
                  ))}
                  <h3>Risk register</h3>
                  <p>
                    {bundle.findings.filter((f) => f.severity === "high").length} high-severity flags, holder
                    concentration, liquidity depth and the full fact ledger are behind the paywall.
                  </p>
                </div>
                <div style={{ background: "var(--paper-2)", borderTop: "1px solid var(--rule)", padding: "20px 22px", marginTop: -1 }}>
                  <div className="mono small" style={{ letterSpacing: "0.16em", textTransform: "uppercase", color: "var(--muted)" }}>
                    Paywall
                  </div>
                  <p style={{ fontFamily: "var(--serif)", fontSize: 22, margin: "8px 0 6px", letterSpacing: "-0.01em" }}>
                    Unlock the full memo for {priceSol} SOL
                  </p>
                  <p style={{ fontSize: 13.5, color: "#5a5750", margin: "0 0 14px", lineHeight: 1.55 }}>
                    The payment confirms on Solana and the report opens for this token. Run this build with{" "}
                    <code className="mono">REPORT_PRICE_LAMPORTS=0</code> to try it without a wallet.
                  </p>
                  <UnlockPanel mint={bundle.mint ?? ""} priceSol={priceSol} />
                </div>
              </div>
            ) : null}

            <div style={{ marginTop: 28, paddingTop: 16, borderTop: "1px solid var(--rule)", display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
              <span className="mono" style={{ fontSize: 10.5, letterSpacing: "0.06em", color: "var(--muted)" }}>
                Data by CoinGecko · {memo.facts.length} cited fields · refreshed on request
              </span>
              <Link href="/" className="mono" style={{ fontSize: 10.5, letterSpacing: "0.06em", color: "var(--accent)" }}>
                run another →
              </Link>
            </div>
          </div>
        </main>

        <aside className="aside">
          <div className="panel">
            <h4>Provenance score</h4>
            <div className="big-score">
              {memo.verdict.score} <span>/ 100</span>
            </div>
            <div className="score-bar">
              <i style={{ width: memo.verdict.score + "%" }} />
            </div>
            <div className="notice">{memo.verdict.headline}</div>
          </div>

          <div className="panel">
            <h4>Risk register</h4>
            {locked ? (
              <div className="notice">
                {bundle.findings.length} findings are sealed with the memo. Unlock to read the flags and the evidence
                behind each one.
              </div>
            ) : bundle.findings.length === 0 ? (
              <div className="notice">No findings were raised by the rule set.</div>
            ) : (
              bundle.findings.map((f) => (
                <div className="finding" key={f.id}>
                  <span className={"sev " + (sevClass[f.severity] ?? "")}>{f.severity}</span>
                  <strong>{f.title}</strong>
                  <p>{f.detail}</p>
                </div>
              ))
            )}
          </div>

          {bundle.security.length > 0 ? (
            <div className="panel">
              <h4>Solana mint state</h4>
              {bundle.security.map((s) => (
                <div className="sec-row" key={s.label}>
                  <span>{s.label}</span>
                  <span className={s.ok ? "ok" : "bad"}>{s.detail}</span>
                </div>
              ))}
            </div>
          ) : null}

          {bundle.pools.length > 0 ? (
            <div className="panel">
              <h4>Venues</h4>
              <div className="pools">
                {bundle.pools.map((p, i) => (
                  <div className="pool" key={i}>
                    <span>{p.name}</span>
                    <b>{p.reserveUsd ? "$" + Math.round(p.reserveUsd).toLocaleString("en-US") : "—"}</b>
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          {locked ? (
            <div className="panel paywall">
              <h4>Unlock</h4>
              <UnlockPanel mint={bundle.mint ?? ""} priceSol={priceSol} />
            </div>
          ) : null}
        </aside>
      </div>

      <section className="ledger">
        <h3>Fact ledger · every figure above, with its source</h3>
        <table className="facts">
          <thead>
            <tr>
              <th>ID</th>
              <th>Field</th>
              <th>Value</th>
              <th>Source</th>
            </tr>
          </thead>
          <tbody>
            {shownFacts.map((f) => (
              <tr key={f.id}>
                <td>{f.id}</td>
                <td>{f.label}</td>
                <td className="value">{f.display}</td>
                <td className="src">
                  {f.url ? (
                    <a href={f.url} target="_blank" rel="noreferrer">
                      {f.endpoint}
                    </a>
                  ) : (
                    <span>{f.endpoint}</span>
                  )}
                </td>
              </tr>
            ))}
            {locked ? (
              <tr>
                <td colSpan={4} style={{ color: "rgba(244,240,230,0.4)" }}>
                  {memo.facts.length - shownFacts.length} more cited fields are part of the paid report.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </section>
    </main>
  );
}
