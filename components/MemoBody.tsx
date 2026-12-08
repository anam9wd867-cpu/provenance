import type { Fact } from "@/lib/types";

export function MemoBody({ body, facts }: { body: string; facts: Fact[] }) {
  const byId = new Map(facts.map((f) => [f.id, f]));
  const parts = body.split(/(\[\[[A-Z]\d+\]\])/g);
  return (
    <p>
      {parts.map((part, i) => {
        const m = part.match(/^\[\[([A-Z]\d+)\]\]$/);
        if (!m) return <span key={i}>{part}</span>;
        const fact = byId.get(m[1]);
        if (!fact) return null;
        return (
          <sup key={i}>
            <a href={fact.url || "#ledger"} target={fact.url ? "_blank" : undefined} rel="noreferrer" title={fact.endpoint + " — " + fact.label + ": " + fact.display}>
              {fact.id}
            </a>
          </sup>
        );
      })}
    </p>
  );
}
