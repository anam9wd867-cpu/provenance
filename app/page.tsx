import Link from "next/link";
import { SearchForm } from "@/components/SearchForm";

const examples = [
  { label: "BONK", q: "BONK" },
  { label: "JUP", q: "JUP" },
  { label: "WIF", q: "WIF" },
  { label: "PYTH", q: "PYTH" },
  { label: "Solana", q: "SOL" },
];

export default function Home() {
  return (
    <main>
      <section className="hero">
        <div className="kicker">Solana · CoinGecko API · pay per report</div>
        <h1 className="display">
          Every number
          <br />
          has a <em>receipt</em>.
        </h1>
        <p className="lede">
          Provenance reads a token&apos;s market data, onchain holdings and Solana mint state, then writes a
          due-diligence memo where each figure links to the exact API response that produced it. No invented
          numbers, no vibes, no &ldquo;trust me&rdquo;.
        </p>
        <SearchForm />
        <div className="chips">
          <span className="mono small dim">Try</span>
          {examples.map((e) => (
            <Link key={e.q} href={"/report/" + encodeURIComponent(e.q)} className="chip">
              {e.label}
            </Link>
          ))}
        </div>
      </section>

      <section className="steps">
        <div className="step">
          <div className="n">01 / gather</div>
          <h3>Pull, don&apos;t guess</h3>
          <p>
            Price history, dilution, liquidity, holders, pool age and the live mint and freeze authorities, straight
            from the CoinGecko API and a Solana RPC.
          </p>
        </div>
        <div className="step">
          <div className="n">02 / score</div>
          <h3>A published rule set</h3>
          <p>
            Supply control, liquidity depth, holder concentration, venue quality and history are scored by fixed rules
            you can read in the repo. Same inputs, same verdict, every time.
          </p>
        </div>
        <div className="step">
          <div className="n">03 / cite</div>
          <h3>Receipts on every line</h3>
          <p>
            Each figure carries a marker pointing at the endpoint behind it. Pay the report fee in SOL and the full
            memo unlocks on-chain.
          </p>
        </div>
      </section>
    </main>
  );
}
