"use client";

import { Connection, PublicKey, SystemProgram, Transaction } from "@solana/web3.js";
import { useRouter } from "next/navigation";
import { useState } from "react";

type Intent = { reference: string; recipient: string; lamports: number; cluster: string; uri: string };

function phantom() {
  const w = window as unknown as { phantom?: { solana?: any }; solana?: any };
  return w.phantom?.solana ?? (w.solana?.isPhantom ? w.solana : null);
}

export function UnlockPanel({ mint, priceSol }: { mint: string; priceSol: string }) {
  const router = useRouter();
  const [state, setState] = useState<"idle" | "paying" | "verifying" | "done">("idle");
  const [error, setError] = useState<string | null>(null);

  async function pay() {
    setError(null);
    const provider = phantom();
    if (!provider) {
      setError("No Phantom wallet detected. Install Phantom, or open this page in a wallet browser.");
      return;
    }
    try {
      setState("paying");
      const connected = await provider.connect();
      const payer: PublicKey = connected.publicKey ?? provider.publicKey;
      if (!payer) throw new Error("Wallet did not return a public key.");

      const res = await fetch("/api/pay/intent", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ mint }),
      });
      const intent = (await res.json()) as Intent & { ok: boolean; error?: string };
      if (!res.ok || !intent.ok) throw new Error(intent.error || "Could not create a payment request.");

      const rpc = intent.cluster === "devnet" ? "https://api.devnet.solana.com" : "https://api.mainnet-beta.solana.com";
      const connection = new Connection(rpc, "confirmed");
      const { blockhash } = await connection.getLatestBlockhash("confirmed");
      const reference = new PublicKey(intent.reference);

      const transfer = SystemProgram.transfer({
        fromPubkey: payer,
        toPubkey: new PublicKey(intent.recipient),
        lamports: intent.lamports,
      });
      // The reference travels as a read-only account so the server can tie this
      // exact payment to this exact report.
      transfer.keys.push({ pubkey: reference, isSigner: false, isWritable: false });

      const tx = new Transaction({ feePayer: payer, recentBlockhash: blockhash }).add(transfer);
      const sent = await provider.signAndSendTransaction(tx);
      const signature: string = sent?.signature ?? sent;
      if (!signature) throw new Error("Wallet did not return a signature.");

      setState("verifying");
      const verify = await fetch("/api/pay/verify", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ mint, signature, reference: intent.reference }),
      });
      const result = (await verify.json()) as { ok: boolean; error?: string };
      if (!verify.ok || !result.ok) throw new Error(result.error || "Payment could not be verified.");
      setState("done");
      router.refresh();
    } catch (e) {
      setState("idle");
      setError(e instanceof Error ? e.message : "Payment failed.");
    }
  }

  return (
    <div>
      <div className="price">{priceSol} SOL</div>
      <p>
        One report, one payment. The memo, the risk register and the full fact ledger unlock for this token as soon as
        the transfer confirms on Solana.
      </p>
      <button className="btn accent" style={{ width: "100%" }} onClick={pay} disabled={state === "paying" || state === "verifying" || state === "done"}>
        {state === "paying" ? "Approve in Phantom…" : state === "verifying" ? "Verifying on-chain…" : state === "done" ? "Unlocked" : "Pay with Phantom"}
      </button>
      {error ? <div className="err">{error}</div> : null}
      <p className="notice" style={{ marginTop: 12 }}>
        Payment goes straight to the treasury wallet on Solana. No account, no email.
      </p>
    </div>
  );
}
