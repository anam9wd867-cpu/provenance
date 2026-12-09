"use client";

import { useCallback, useEffect, useRef, useState } from "react";

type Gate = { id: string; ok: boolean; label: string; detail: string; factIds: string[] };
type Row = {
  symbol: string;
  mint: string | null;
  score: number;
  grade: string;
  decision: { action: string; gates: Gate[]; blockedBy: string[]; rationale: string };
  quote: {
    execPriceUsd: number | null;
    referenceUsd: number | null;
    ratioToReference: number | null;
    impactPct: number | null;
    route: string[];
    venue: string;
    venueCostBps: number | null;
  } | null;
  held: boolean;
};
type Scan = { at: string; mode: string; solUsd: number | null; rows: Row[] };
type Entry = { id: string; at: string; kind: string; symbol: string | null; title: string; detail: string; factIds: string[]; mode: string };
/** Open the first refusal by default: that is the part worth reading. */
function firstBlocked(scan: Scan): string | null {
  const row = scan.rows.find((r) => r.decision.action !== "buy" && r.decision.gates.length > 0);
  return row?.symbol ?? scan.rows[0]?.symbol ?? null;
}

/** Sub-cent prices need more decimals than a fixed-2 formatter gives them. */
function fmtPrice(n: number): string {
  if (n >= 1) return n.toFixed(4);
  if (n >= 0.01) return n.toFixed(5);
  return n.toFixed(7);
}

type BenchRow = {
  symbol: string;
  mint: string;
  costUsd: number;
  fillPriceUsd: number | null;
  referenceUsd: number | null;
  drawdownPct: number | null;
  signature: string | null;
};

type Position = { symbol: string; entryPrice: number; amount: number; costUsd: number; openedAt: string; mode: string };

export function AgentConsole({ autoRun }: { autoRun: boolean }) {
  const [scan, setScan] = useState<Scan | null>(null);
  const [log, setLog] = useState<Entry[]>([]);
  const [positions, setPositions] = useState<Position[]>([]);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [mode, setMode] = useState("paper");
  const [baseline, setBaseline] = useState<BenchRow[] | null>(null);
  const [benchRunning, setBenchRunning] = useState(false);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  const loadStatus = useCallback(async () => {
    const res = await fetch("/api/agent/status", { cache: "no-store" });
    const body = await res.json();
    if (body.ok) {
      setLog(body.log ?? []);
      setPositions(body.positions ?? []);
      setMode(body.mode ?? "paper");
      if (body.lastScan) {
        setScan((current) => current ?? body.lastScan);
        setOpen((current) => current ?? firstBlocked(body.lastScan));
      }
    }
  }, []);

  const cycle = useCallback(async () => {
    setRunning(true);
    setError(null);
    try {
      const res = await fetch("/api/agent/cycle", { method: "POST", cache: "no-store" });
      const body = await res.json();
      if (!res.ok || !body.ok) throw new Error(body.error || "Cycle failed.");
      setScan(body.result);
      setOpen((current) => current ?? firstBlocked(body.result));
      setLog(body.log ?? []);
      setMode(body.mode ?? "paper");
      const status = await fetch("/api/agent/status", { cache: "no-store" }).then((r) => r.json());
      setPositions(status.positions ?? []);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Cycle failed.");
    } finally {
      setRunning(false);
    }
  }, []);

  const benchmark = useCallback(async () => {
    setBenchRunning(true);
    setError(null);
    try {
      const res = await fetch("/api/agent/benchmark", { method: "POST", cache: "no-store" });
      const body = await res.json();
      if (!res.ok || !body.ok) throw new Error(body.error || "Benchmark failed.");
      setBaseline(body.rows ?? []);
      await loadStatus();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Benchmark failed.");
    } finally {
      setBenchRunning(false);
    }
  }, [loadStatus]);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  useEffect(() => {
    if (timer.current) clearInterval(timer.current);
    if (!autoRun) return;
    timer.current = setInterval(() => {
      void cycle();
    }, 120_000);
    return () => {
      if (timer.current) clearInterval(timer.current);
    };
  }, [autoRun, cycle]);

  return (
    <div className="agent">
      <div className="agent-head">
        <div>
          <h2>Agent console</h2>
          <p className="lede">
            Each cycle scores the watchlist from CoinGecko, compares the live Meteora quote against that price, and
            trades only when every gate passes. Refusals are recorded with the fact that caused them.
          </p>
        </div>
        <div className="agent-actions">
          <span className={"pill " + (mode === "live" ? "live" : "paper")}>{mode === "live" ? "LIVE ORDERS" : "PAPER MODE"}</span>
          <button className="btn accent" onClick={() => void cycle()} disabled={running}>
            {running ? "Running a cycle…" : "Run a cycle"}
          </button>
        </div>
      </div>

      {error ? <div className="err">{error}</div> : null}

      {scan ? (
        <section className="panel">
          <div className="cycle-summary">
            <div>
              <span className="k mono">Scored</span>
              <strong>{scan.rows.length}</strong>
            </div>
            <div>
              <span className="k mono">Gates passed</span>
              <strong>{scan.rows.filter((r) => r.decision.action === "buy").length}</strong>
            </div>
            <div>
              <span className="k mono">Blocked</span>
              <strong>{scan.rows.filter((r) => r.decision.action !== "buy" && !r.held).length}</strong>
            </div>
            <div>
              <span className="k mono">Open exposure</span>
              <strong>${positions.reduce((s, p) => s + p.costUsd, 0).toFixed(2)}</strong>
            </div>
          </div>
          <div className="panel-head">
            <h3>This cycle</h3>
            <span className="mono muted">
              {new Date(scan.at).toLocaleTimeString()} · SOL ${scan.solUsd?.toFixed(2) ?? "?"}
            </span>
          </div>
          <div className="rows">
            {scan.rows.map((row) => (
              <div className="row" key={row.symbol}>
                <button className="row-main" onClick={() => setOpen(open === row.symbol ? null : row.symbol)}>
                  <span className="sym">{row.symbol}</span>
                  <span className="mono score">{row.held ? "held" : row.score}</span>
                  <span className={"grade-tag g-" + row.grade.toLowerCase()}>{row.grade}</span>
                  <span className="mono small">
                    {row.decision.action === "buy" ? "BUY" : "HOLD"}
                    {row.decision.blockedBy.length > 0 ? " · " + row.decision.blockedBy.length + " blocked" : ""}
                  </span>
                  <span className="chev">{open === row.symbol ? "−" : "+"}</span>
                </button>
                {open === row.symbol ? (
                  <div className="row-detail">
                    <p>{row.decision.rationale}</p>
                    {row.quote ? (
                      <p className="mono small">
                        fill {row.quote.execPriceUsd !== null ? "$" + fmtPrice(row.quote.execPriceUsd) : "n/a"} · CoinGecko{" "}
                        {row.quote.referenceUsd !== null ? "$" + fmtPrice(row.quote.referenceUsd) : "n/a"} · venue {row.quote.venue} (
                        {row.quote.route.join(" → ") || "direct"}) · route cost{" "}
                        {row.quote.venueCostBps !== null ? row.quote.venueCostBps.toFixed(1) + " bps" : "n/a"} · pool impact{" "}
                        {row.quote.impactPct !== null ? row.quote.impactPct.toFixed(2) + "%" : "n/a"}
                      </p>
                    ) : null}
                    <ul className="gates">
                      {row.decision.gates.map((g) => (
                        <li key={g.id} className={g.ok ? "ok" : "no"}>
                          <span className="mark">{g.ok ? "✓" : "✕"}</span>
                          <span>
                            <strong>{g.label}</strong> {g.detail}
                            {g.factIds.length > 0 ? <em className="mono"> {g.factIds.join(" ")}</em> : null}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        </section>
      ) : null}

      {positions.length > 0 ? (
        <section className="panel">
          <div className="panel-head"><h3>Open positions</h3></div>
          <div className="rows">
            {positions.map((p, i) => (
              <div className="row static" key={p.symbol + i}>
                <span className="sym">{p.symbol}</span>
                <span className="mono small">{p.amount.toFixed(4)} units · ${p.costUsd.toFixed(2)} · entry ${p.entryPrice}</span>
                <span className="mono small muted">{new Date(p.openedAt).toLocaleTimeString()}</span>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      <section className="panel">
        <div className="panel-head">
          <h3>Benchmark: the same money, no reading</h3>
          <button className="btn ghost" onClick={() => void benchmark()} disabled={benchRunning}>
            {benchRunning ? "Quoting…" : "Run benchmark"}
          </button>
        </div>
        {baseline ? (
          <>
            <p className="lede small-lede">
              The same wallet and the same quotes, buying every watchlist name at the same size, with no policy in the
              way. The only difference between these orders and the agent's is the decision.
            </p>
            <table className="benchmark">
              <thead>
                <tr>
                  <th>Token</th>
                  <th>Fill</th>
                  <th>CoinGecko</th>
                  <th>Down from ATH</th>
                  <th>Agent</th>
                </tr>
              </thead>
              <tbody>
                {baseline.map((row) => {
                  const agentRow = scan?.rows.find((r) => r.symbol === row.symbol);
                  return (
                    <tr key={row.symbol}>
                      <td className="mono">{row.symbol}</td>
                      <td className="mono">{row.fillPriceUsd !== null ? "$" + fmtPrice(row.fillPriceUsd) : "no route"}</td>
                      <td className="mono">{row.referenceUsd !== null ? "$" + fmtPrice(row.referenceUsd) : "—"}</td>
                      <td className="mono">{row.drawdownPct !== null ? row.drawdownPct.toFixed(1) + "%" : "—"}</td>
                      <td className={"mono " + (agentRow?.decision.action === "buy" ? "ok-text" : "no-text")}>
                        {agentRow ? (agentRow.decision.action === "buy" ? "bought" : "refused") : "not scored"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </>
        ) : (
          <p className="muted">
            Runs the watchlist through the same quote engine with no gate, so the cost of a bad entry is visible next
            to the agent's refusals.
          </p>
        )}
      </section>

      <section className="panel">
        <div className="panel-head"><h3>Decision log</h3></div>
        {log.length === 0 ? (
          <p className="muted">Nothing yet. Run a cycle.</p>
        ) : (
          <ol className="log">
            {log.map((e) => (
              <li key={e.id} className={"log-" + e.kind}>
                <span className="mono time">{new Date(e.at).toLocaleTimeString()}</span>
                <span className={"dot " + e.kind} />
                <span className="log-body">
                  <strong>{e.title}</strong>
                  <span className="muted"> {e.detail}</span>
                  {e.factIds.length > 0 ? <em className="mono"> {e.factIds.join(" ")}</em> : null}
                </span>
              </li>
            ))}
          </ol>
        )}
      </section>
    </div>
  );
}