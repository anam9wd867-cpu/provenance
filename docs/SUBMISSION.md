# Submission copy

Everything below is written to paste straight into the Superteam Earn form.

## Track

**Long Tail: AI Agents with CoinGecko Data** — one project, one track.

## Project name

Provenance

## One-liner (under 120 characters)

A due-diligence agent for Solana tokens that cites every number, then trades only what it can defend.

## Short description

Provenance writes a token memo where the supply, the pool depth, the authorities and the recent large swaps are each printed next to the endpoint they came from, then scores the token from those flags alone. The same ledger drives an agent that either executes through Jupiter or refuses and records the fact that refused it. Every refusal is auditable, and a benchmark shows what the same money would have bought with the policy removed.

## What it does

- **Resolves a token from anything.** A ticker, a name, a CoinGecko id or a Solana mint. The contract address is what makes it unambiguous.
- **Builds a 27-fact ledger.** Market data, dilution, drawdown, 30-day volatility, onchain pool depth, top-holder concentration, mint and freeze authority streamed straight from the account, and the newest large swap. Each fact stores the endpoint and the raw value.
- **Scores from the flags, not from a model.** Arithmetic over the ledger, 0–100, graded Clean / Watch / Caution / Avoid, with the reasons named. A token with too few facts is Unrated rather than guessed.
- **Writes the memo.** Every figure cites its fact id and endpoint. No figure appears without one.
- **Charges in SOL.** A Solana Pay-style transfer carrying a fresh reference key unlocks the full memo, verified server-side against the RPC: reference present, treasury delta covers the price, signature not already redeemed.
- **Acts on it.** An agent quotes the live trade twice through Jupiter (best route and a single-venue route), runs nine gates over the same facts, and either signs a swap or logs the refusal with the gate and fact ids that stopped it.
- **Prices the refusal.** A benchmark runs the same money through the same quotes with no policy, so the table shows what a reader who checks nothing would have paid.

## The Coingecko data

CoinGecko is not a decoration here; removing it removes the product. Every memo field traces to one of:

```
/search?query=
/coins/{id}?localization=false&market_data=true
/coins/{id}/market_chart?vs_currency=usd&days=90
/coins/solana/contract/{address}
/coins/markets?category=
/onchain/networks/solana/tokens/{address}/info
/onchain/networks/solana/tokens/{address}/pools
/onchain/networks/solana/tokens/{address}/top_holders
/onchain/networks/solana/tokens/{address}/trades
```

The deployment uses an Analyst key over `x-cg-pro-api-key`. A demo key or the keyless public base URL still serves the market-data layer; the onchain endpoints need a paid plan and the memo says so instead of inventing a number. Attribution is on every report: **Data by CoinGecko**.

## The Solana integration

Not a wallet badge. Three real integrations:

1. Mint and freeze authority read from the mint account (`getParsedAccountInfo`) — the two flags that decide whether supply can be inflated or holders frozen. They drive the score, the memo and three of the agent gates.
2. Payment: `SystemProgram.transfer` with a fresh reference key, signed in Phantom, 0.005 SOL.
3. Verification: the server fetches the transaction and checks the reference, the treasury delta and single use before signing an HMAC cookie bound to that mint. The RPC decides, never the browser.
4. Execution: Jupiter swap built server-side, signed locally, sent with `sendRawTransaction`. Token decimals read from the mint account, never assumed.

## Why it is different from the other agent entries

The crowded version of this idea is one gate: compare a DEX quote to a CEX price, refuse when they differ. On the benchmark run of 9 December 2026, seven of the eight fills landed within 1% of the CoinGecko price; the one that did not was WIF, which is the venue case below. So the gate is not what refuses these trades. The refusals come from structure: a live mint authority, liquidity under 1% of market cap, a Caution score.

What the price gate does catch is a venue problem. WIF quotes 17.3% above its CoinGecko price confined to Meteora DLMM, while the best route is 15.1% cheaper. The agent refuses it and prints the basis points it gave up by choosing that venue, rather than hiding the choice behind a filter.

## Numbers from the live run (9 Dec 2026)

| | |
| --- | --- |
| Watchlist scored | 8 |
| Passed all nine gates | 0 |
| Refused, with the gate recorded | 8 |
| Open exposure | $0 |
| Worst fill in the no-policy benchmark | WIF, +17.26% |
| Best fill in the no-policy benchmark | ORCA, −0.08% |

## Links

- Repo: https://github.com/anam9wd867-cpu/provenance
- Demo: <!-- DEMO_URL -->
- Video: <!-- VIDEO_URL -->

## What a judge should try first

1. Open `/report/BONK`. The facts table is the product: every row has an endpoint.
2. Open `/agent` and press **Run a cycle**. It takes about 25 seconds and costs nothing.
3. Press **Run benchmark** to see the same money spent without the reading.

Paper mode is the default and the deployed console cannot sign. Live orders need an explicit `SOLANA_AGENT_KEYPAIR` and `TRADING_MODE=live` in a local `.env.local`.

## Honest limits

- The agent trades long only, no leverage, so it only profits if a gated long goes up.
- The entry rule is structural, not predictive: it refuses fragile tokens, it does not forecast which safe one will run.
- Exit slippage is real and not modelled.
- Exits are not gated on purpose. A stop that waits for a good grade is not a stop.
- The onchain endpoints need a paid CoinGecko plan; on the keyless path those facts are reported as unavailable, and the gates treat missing data as a failure, not as safe.
