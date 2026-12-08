# Provenance

**Token due diligence where every number has a receipt.**

Paste a ticker, a Solana mint or a Solscan link. Provenance reads the market and onchain record from the CoinGecko API, reads the live mint and freeze authorities straight from a Solana RPC, scores the structure with a fixed public rule set, and writes a memo in which every figure links to the exact API response that produced it. The full report unlocks with a Solana payment verified on-chain.

- **App:** <!-- DEMO_URL -->
- **Demo video:** <!-- VIDEO_URL -->
- **Stack:** Next.js 15 (App Router), TypeScript, `@solana/web3.js`, CoinGecko API (pro / Analyst).

![Report](docs/screenshots/report.png)
![Fact ledger](docs/screenshots/ledger.png)
![Home](docs/screenshots/home.png)

---

## The problem

Long-tail Solana tokens have no analyst. Existing "AI research" tools answer with confident prose and numbers a language model invented. In a market where mint authority, freeze authority, holder concentration and pool depth decide whether you get rugged, that is worse than no answer.

Provenance takes the opposite position: **the numbers are never written by a model.** Every value in a memo is a field returned by an API call or read from the chain, and every sentence quoting a number carries a marker (`F10`, `F12`, ...) linking to the exact endpoint behind it. A test in this repo fails if any digit in a generated memo cannot be traced back to a fetched fact.

## How it works

1. **Resolve.** A ticker goes through CoinGecko search; an address goes through `/coins/solana/contract/{address}`, then the onchain token-info endpoint, then search. Explorer URLs are parsed for the mint.
2. **Gather.**
   - Market data, dilution, volume, drawdown and supply from `/coins/{id}`.
   - Ninety days of daily prices from `/coins/{id}/market_chart` for realised volatility.
   - Pool liquidity, venues and pool age from `/onchain/networks/solana/tokens/{address}/info` and `/pools`.
   - Top-holder concentration from `/onchain/networks/solana/tokens/{address}/top_holders`.
   - Category comparables from `/coins/markets?category=...`.
   - Mint authority, freeze authority, decimals and supply read directly from the Solana mint account.
3. **Score.** A fixed rule set (`lib/risk.ts`) converts structure into findings and a 0-100 score. No model, no sampling: identical inputs, identical verdict.
4. **Write.** `lib/memo.ts` composes the memo only from fetched facts and injects a citation marker per figure. If too little data came back, the report is graded **Unrated** rather than clean.
5. **Unlock.** The first section is free. The rest unlocks with a Solana transfer carrying a one-time reference key; the server verifies recipient balance delta, reference, amount and replay before issuing a signed, mint-bound cookie.

## How the CoinGecko API is used

CoinGecko is the primary data source; the product is not meaningful without it.

| Purpose | Endpoint |
| --- | --- |
| Asset search / resolution | `/search?query=` |
| Market data, dilution, supply, drawdown | `/coins/{id}?localization=false&market_data=true` |
| Volatility | `/coins/{id}/market_chart?vs_currency=usd&days=90` |
| Contract to coin mapping | `/coins/solana/contract/{address}` |
| Pool liquidity and venues | `/onchain/networks/solana/tokens/{address}/info`, `.../pools` |
| Holder concentration | `/onchain/networks/solana/tokens/{address}/top_holders` |
| Category comparables | `/coins/markets?category=...` |

The deployment runs on an Analyst key (`COINGECKO_API_KEY`, sent as `x-cg-pro-api-key` to `pro-api.coingecko.com`). A demo key or the keyless public base URL also covers the market-data layer, but the onchain endpoints need a paid plan and the report says so instead of guessing. Attribution appears on every report and in the footer: **Data by CoinGecko**, linking to `https://www.coingecko.com/en/api`.

## How Solana is used

Three separate integrations, not a wallet badge:

1. **On-chain token state.** `getParsedAccountInfo` on the mint returns mint authority and freeze authority (the two flags that decide whether supply can be inflated or holders frozen), plus decimals and supply. These are facts `F12`, `F13` and `F20`, and they drive the score.
2. **Solana Pay-style payment.** The unlock flow builds a `SystemProgram.transfer` carrying a fresh reference public key, sends it through Phantom, and posts the signature back.
3. **Verification on-chain.** The server fetches the transaction from an RPC, checks the reference is present, the treasury balance delta covers the price, the transaction succeeded, and the signature has not been redeemed. Only then does it sign a cookie bound to that mint.

Nothing about the paywall trusts the client: the browser can send any signature, the RPC decides.

## Run it

```bash
git clone <repo>
cd provenance
cp .env.example .env.local   # fill in the values
npm install
npm run dev
```

Open http://localhost:3000. With `REPORT_PRICE_LAMPORTS=0` the paywall is off, so a judge can read a full report without touching a wallet. With `SOLANA_TREASURY` set and a price above zero, the unlock flow is live.

Environment variables are documented in `.env.example`. No key is committed; `.env*` is gitignored.

### Machine-readable output

```bash
curl 'http://localhost:3000/api/report?q=BONK'
```

Returns the full bundle (facts with endpoint and URL, findings, pools, holders) and the memo. Each fact carries `{ id, display, raw, endpoint, url, fetchedAt }`, so downstream agents can verify a memo without scraping HTML.

## Tests

```bash
npm test
```

- **Grounding:** every digit in a generated memo must appear in a cited fact, or the test fails.
- **Insufficient data** produces `Unrated`, never `Clean`.
- **Risk rules:** a live mint authority, a live freeze authority and concentration cannot grade above `Avoid`.
- **Paywall:** unlock cookies are HMAC-signed and bound to one mint.
- **Resolution:** explorer URLs resolve to their mint.

## Deploy

Any Node host works (Vercel is simplest): set `COINGECKO_API_KEY`, `COINGECKO_PLAN`, `SOLANA_TREASURY`, `REPORT_PRICE_LAMPORTS`, `SESSION_SECRET` and `SOLANA_RPC_URL`. Use a dedicated RPC (Helius, Triton) in production; the public endpoint is rate-limited.

## Limits, honestly

- The rule set encodes structure, not narrative. It cannot price a team, a catalyst or a chart.
- Holder concentration uses the top-ten onchain holders; exchange wallets are not excluded, which can overstate concentration for large caps.
- A report is a snapshot. It is not a price target and not investment advice.
- The free tier of the CoinGecko API does not expose the onchain endpoints; those sections are omitted and the report states why.

## License

MIT.
