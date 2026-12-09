import type { Metadata } from "next";
import { AgentConsole } from "@/components/AgentConsole";

export const metadata: Metadata = {
  title: "Provenance agent — grounded, gated trading",
  description: "An autonomous agent that scores Solana tokens from CoinGecko data and trades only when every derived risk gate passes.",
};

export default function AgentPage() {
  return (
    <main className="agent-page">
      <header className="agent-intro">
        <p className="kicker">Autonomous agent</p>
        <h1>Trades only what it can cite.</h1>
        <p className="lede">
          The same ledger that writes the memo decides whether to trade. Nine gates read the score, the exit depth, the
          live Meteora quote against the CoinGecko price, and the wallet reserve. A gate that cannot see its data fails.
        </p>
      </header>
      <AgentConsole autoRun={false} />
    </main>
  );
}
