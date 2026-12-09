# Provenance

**Token due diligence where every number has a receipt.**

Paste a ticker, a Solana mint or a Solscan link. Provenance reads the market and onchain record from the CoinGecko API, reads the live mint and freeze authorities straight from a Solana RPC, scores the structure with a fixed public rule set, and writes a memo in which every figure links to the exact API response that produced it. The full report unlocks with a Solana payment verified on-chain.

- **App:** <!-- DEMO_URL -->
- **Demo video:** <!-- VIDEO_URL -->
- **Stack:** Next.js 15 (App Router), TypeScript, `@solana/web3.js`, Jupiter, CoinGecko API (pro / Analyst).

![Report](docs/screenshots/report.png)
![Home](docs/screenshots/home.png)
![Agent console](docs/screenshots/agent.png)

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

## The agent: trades only what it can cite

A report a human has to act on is still a human acting. **Provenance Autopilot** closes the loop: the same fact ledger that writes the memo decides whether to trade, and the order is either executed on Solana or refused with the fact that refused it.

The agent lives at `/agent`. One cycle:

1. **Score the watchlist** (JUP, WIF, BONK, PYTH, RAY, ORCA, JTO, WEN) with the identical `buildBundle` and `assess` code the report uses, so the agent cannot see a number the memo would not print.

2. **Quote the live trade** through Jupiter twice: best route, and the same order restricted to Meteora DLMM. The quote yields a fill price in USD (SOL leg priced by CoinGecko) and the basis points given up by confining the order to one venue.
3. **Run nine gates** (`lib/policy.ts`). Each gate names the fact markers it read, so a refusal is auditable:

| Gate | Fails when | Facts |
| --- | --- | --- |
| Structural grade | score below Watch | FV |
| Exit depth | liquidity / market cap under 1% | F16, F10 |
| Mint authority | supply can still be inflated | F12 |
| Freeze authority | holders can be frozen | F13 |
| Fill against CoinGecko | fill deviates more than 100 bps from the CoinGecko price | F1 |
| Venue impact | the order moves its own pool more than 3% | — |
| Recent flow | newest large swap older than four hours | F26 |
| Position cap | entry or total exposure over the limit | — |
| SOL reserve | wallet below the fee reserve | — |

4. **Act or record.** A pass signs and sends a Jupiter swap. Anything else is written to the decision log with the failing gate and the fact ids behind it, before any signing happens.

A gate that cannot see its data fails. Missing liquidity, a missing route or an absent price is never treated as safe.

### Why this is not another price guard

The crowded version of this idea compares a DEX quote against a CEX price and refuses when they differ. That is one gate, and most Solana agents in this hackathon already have it. In the benchmark run on 9 December 2026, seven of the eight fills landed within 1% of the CoinGecko price, and the one that did not was WIF — the venue case below. So the price gate is not what refuses these trades: the refusals come from the structure — a live mint authority, liquidity under 1% of market cap, a Caution score. **The price gate is the last line, not the argument.**

The interesting number is the one the gate does catch. WIF quotes 17.3% above its CoinGecko price through Meteora DLMM while the same order on the best route costs 15.1% less: the venue the agent confined itself to is the expensive part. So every quote reports the basis points given up against the best route, on screen, and the policy refuses the order rather than hiding the choice behind a `dexes` filter.

### The benchmark

"Run benchmark" puts the same money on every watchlist name through the same quote engine with no policy in the way, and the table shows what a buyer who reads nothing would have paid next to what the agent did. That is the claim the agent is graded on: **refusing has to be cheaper than not refusing**, and the comparison is on screen rather than asserted.

No `dexes` filter is applied to the benchmark, on purpose: the point is to see the whole book, including the venues the policy refuses on cost. The gaps move with the book, so a judge's numbers will not match this table to the basis point; the shape holds.

### A bug this design caught

The first version of the price gate read token decimals as six everywhere. BONK has five and JTO has nine, so the gate reported a ten-times divergence on BONK and a thousandth on JTO — exactly the powers of ten that mean "your unit is wrong", not "the market is wrong". Decimals now come from the mint account itself (`getMintInfo`), because a number that decides whether money moves should not be assumed.

### Paper by default

`TRADING_MODE` defaults to `paper`. In paper mode the agent quotes, gates and logs exactly as it does live, and never holds a key: no signing path is reachable without an explicit `SOLANA_AGENT_KEYPAIR` and `TRADING_MODE=live`. A missing or mistyped value resolves to paper (`tests/mode.test.ts`). The deployed URL has no spending authority, and a judge can run cycles that cost nothing.

Live orders are opt-in and local: put a keypair in your own `.env.local`, set `TRADING_MODE=live`, and the agent spends from `SOLANA_AGENT_WALLET` in positions capped in USD.

### Limits of the agent, honestly

- It trades one direction. No shorting, no leverage, so it only profits if a gated long goes up.
- The entry rule is structural, not predictive. It refuses fragile tokens; it does not forecast which safe token will run.
- Positions close on target, stop, or a six-hour time limit, marked from CoinGecko. Exit slippage is real and is not modelled.
- Exits are deliberately not gated: a stop that waits for a good grade is not a stop.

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

4. **Trade execution.** The agent routes through Jupiter, quoting both the best route and the Meteora DLMM route, and signs with a local keypair only when `TRADING_MODE=live`. Token decimals are read from the mint account, not assumed.

Nothing about the paywall trusts the client: the browser can send any signature, the RPC decides. Nothing about the agent trusts a model either: the gates are arithmetic over the same facts the memo prints.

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