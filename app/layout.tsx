import type { Metadata } from "next";
import Link from "next/link";
import "./globals.css";

export const metadata: Metadata = {
  title: "Provenance — token due diligence with receipts",
  description:
    "Every figure in a Provenance report is a field returned by the CoinGecko API or read from the Solana blockchain, linked to the exact endpoint that produced it.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=Fraunces:ital,opsz,wght@0,9..144,300..600;1,9..144,300..500&family=IBM+Plex+Mono:wght@400;500&family=Inter:wght@400;500;600&display=swap"
          rel="stylesheet"
        />
      </head>
      <body>
        <div className="wrap">
          <nav className="topbar">
            <Link href="/" className="brand">
              <strong>Provenance</strong>
              <span>due diligence</span>
            </Link>
            <div className="navlinks">
              <Link href="/agent">Agent</Link>
              <a href="https://github.com/anam9wd867-cpu/provenance" target="_blank" rel="noreferrer">Repo</a>
              <a href="https://www.coingecko.com/en/api" target="_blank" rel="noreferrer">CoinGecko API</a>
            </div>
          </nav>
          {children}
          <footer className="foot">
            <span>Data by CoinGecko · onchain reads from Solana</span>
            <span>
              <a href="https://www.coingecko.com/en/api" target="_blank" rel="noreferrer">api.coingecko.com</a>
              {" · "}
              <a href="https://solana.com" target="_blank" rel="noreferrer">solana</a>
            </span>
          </footer>
        </div>
      </body>
    </html>
  );
}
