"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

export function SearchForm({ initial = "", autoFocus = false }: { initial?: string; autoFocus?: boolean }) {
  const router = useRouter();
  const [value, setValue] = useState(initial);
  const [busy, setBusy] = useState(false);

  function go(e: React.FormEvent) {
    e.preventDefault();
    const q = value.trim();
    if (!q) return;
    setBusy(true);
    router.push("/report/" + encodeURIComponent(q));
  }

  return (
    <form className="searchbox" onSubmit={go} role="search">
      <input
        aria-label="Token ticker or Solana mint address"
        placeholder="Ticker, mint address, or paste a Solscan link"
        value={value}
        autoFocus={autoFocus}
        onChange={(e) => setValue(e.target.value)}
        spellCheck={false}
      />
      <button className="btn accent" disabled={busy || !value.trim()}>
        {busy ? "Reading…" : "Run report"}
      </button>
    </form>
  );
}
