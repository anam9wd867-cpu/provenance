export default function Loading() {
  return (
    <main>
      <div className="report-head" style={{ alignItems: "center" }}>
        <div style={{ width: 54, height: 54, borderRadius: "50%", background: "#1b1f25" }} />
        <div>
          <div className="mono small dim">reading CoinGecko and Solana</div>
          <div style={{ fontFamily: "var(--serif)", fontSize: 32, marginTop: 4 }}>Assembling the ledger…</div>
        </div>
      </div>
      <div className="report-grid">
        <div className="paper">
          <div className="paper-inner">
            <div className="mono small dim" style={{ color: "#9a9484" }}>
              fetching market data, pool liquidity, holders and mint state
            </div>
          </div>
        </div>
        <aside className="aside">
          <div className="panel">
            <h4>Provenance score</h4>
            <div className="big-score">—</div>
          </div>
        </aside>
      </div>
    </main>
  );
}
