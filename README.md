# SentinelGecko 🦎🛡️

**A pre-trade onchain guard for Solana.** Paste any SPL token mint and SentinelGecko reads the contract, the pools around it and a live Jupiter quote for your size — then returns **PASS / CAUTION / BLOCKED** with the evidence, weights and timestamps behind every point.

Built for the **Solana × CoinGecko "Long Tail" hackathon — AI Agents track**.

**▶ Demo video (1:22):** https://youtu.be/QY-9Jui84Mk · **Build in public:** https://x.com/jaycee9178/status/2129858616064721339

> **Data by Coingecko API.** Every market, pool and holder figure in the console and reports comes from a live CoinGecko call recorded in the source ledger. Nothing is seeded, estimated or mocked.

![Sentinel dashboard](screenshots/sentinel.png)

---

## Why

A new Solana pool appears every few seconds. Most of them are not tokens you can exit: the mint can still be inflated, the issuer can freeze your account, liquidity is $2k deep, the top wallet holds half the supply, or the price you can actually get is 12% below the chart.

Wallets show you a balance. DEXs show you a price. Nobody shows you the *exit* before you sign.

SentinelGecko is that gate:

- **For humans** — a dark, terminal-grade web console that scans new pools and audits any mint in ~0.5–0.8s.
- **For agents** — an MCP server (`audit_solana_token`, `check_swap_guard`, `scan_new_solana_pools`, `get_guard_policy`) so a trading agent can refuse a swap before it is broadcast.
- **For wallets & Blinks** — a Solana Action that returns a signable memo transaction carrying the verdict as a tamper-evident onchain receipt.

It never signs, never holds keys and never submits a trade.

---

## Screens

| Guard — cleared | Guard — blocked |
|---|---|
| ![PASS](screenshots/guard-pass.png) | ![BLOCKED](screenshots/guard-risky.png) |

| MCP tools + live tester | Docs |
|---|---|
| ![MCP](screenshots/mcp.png) | ![Docs](screenshots/docs.png) |

Mobile layout is included (`screenshots/mobile.png`). A 90-second walkthrough script lives in [`DEMO.md`](DEMO.md).

---

## Quick start

```bash
cd long-tail-hackathon

cp .env.example .env
# put your CoinGecko Pro/Analyst key in COINGECKO_API_KEY

npm install
npm run build     # builds the React console → web/dist
npm start         # API + console on http://localhost:8787
# or: ./start.sh   (installs/builds if needed, adds bundled Node to PATH)
```

Development:

```bash
npm run dev        # API with watch (port 8787)
npm run dev:web    # Vite dev server with /api proxy (port 5173)
npm run mcp        # MCP server on stdio
npm run typecheck  # tsc --noEmit
npm run smoke      # audits SOL / BONK / a Token-2022 mint and prints the verdicts
```

`.env` is git-ignored. Only `.env.example` is committed; it contains no key.

### Environment

| Variable | Default | Purpose |
|---|---|---|
| `COINGECKO_API_KEY` | — (required) | CoinGecko Pro / Analyst key, sent as `x-cg-pro-api-key` |
| `COINGECKO_BASE_URL` | `https://pro-api.coingecko.com/api/v3` | Override for Demo / self-hosted base |
| `SOLANA_RPC_URL` | `https://api.mainnet-beta.solana.com` | Any Solana JSON-RPC endpoint |
| `JUPITER_QUOTE_URL` | `https://lite-api.jup.ag/swap/v1/quote` | Jupiter quote endpoint (v6 fallback built in) |
| `PORT` | `8787` | HTTP port |

---

## How it decides

Six weighted checks add up to **0–100**:

| Check | Weight | What is measured |
|---|---:|---|
| **Authorities** | 18 | `mintAuthority`, `freezeAuthority`, Token-2022 `permanentDelegate`, `transferHook`, `transferFeeConfig`, `defaultAccountState`, `mintCloseAuthority` |
| **Holders** | 18 | Top-10 supply share (protocol/pool wallets excluded), largest wallet, developer bag |
| **Liquidity** | 22 | Pooled USD depth, deepest pool, FDV-to-liquidity ratio |
| **Trading health** | 14 | 24h buys/sells, unique wallet interactions, volume turnover |
| **Price integrity** | 16 | Jupiter executable price vs CoinGecko pool price, price impact at your ticket size |
| **Maturity** | 12 | Pool age, GT score, CoinGecko listing, social footprint, spoofed-name characters |

**Verdict:** `PASS ≥ 80` · `CAUTION 55–79` · `BLOCKED < 55`

**Hard blocks override the score:**

1. Mint **and** freeze authority both live on a pool under $250k liquidity
2. Token-2022 default account state **frozen** (honeypot: you can buy but not sell)
3. Liquidity under **$3,000**
4. Round-trip price impact above **8%** at your size
5. Jupiter price more than **15%** away from the CoinGecko pool price
6. Top-10 wallets above **60%** of supply

Missing data is never guessed: an unindexed holder distribution or a failed RPC call earns partial credit, is labelled `unknown`, and caps the verdict at `CAUTION` with a visible advisory.

### Real examples (2026-12-07, live calls)

| Token | Verdict | Score | Why |
|---|---|---:|---|
| **BONK** `DezXAZ…B263` | PASS | 90 | Both authorities revoked, $742,770 pooled across 20 pools, 25,380 trades / 6,091 wallet interactions in 24h, 0.00% impact at 1 SOL |
| **QUARTZ** `HgSmne…pump` | BLOCKED | 37 | $3.5k liquidity in a 0-hour-old pool, only 1 trade, holders not indexed yet, 4.05% impact at 1 SOL |
| **PYUSD** `2b1kV6…4GXo` | CAUTION | 72 | Deep liquidity and a CoinGecko listing, but Token-2022 `permanentDelegate`, live mint/freeze authority and 84% top-10 supply |

Each verdict ships with the exact evidence lines, e.g. *“Freeze authority: revoked (null)”*, *“Top-10 wallets: 40.78% of supply · 3 protocol/pool wallets excluded”*, *“Spread vs CoinGecko: −0.14%”*.

---

## How the CoinGecko API is used

Base: `https://pro-api.coingecko.com/api/v3`, header `x-cg-pro-api-key`, network `solana`.

| Endpoint | Used for |
|---|---|
| `/onchain/networks/solana/new_pools` | Live new-pool sentinel: reserve, FDV, 24h volume, buys/sells, unique traders |
| `/onchain/networks/solana/tokens/{mint}/info` | Name, symbol, decimals, socials, GT score + details, **holder distribution**, authority flags, honeypot flag, developer holding |
| `/onchain/networks/solana/tokens/{mint}/top_holders` | Wallet-level concentration; protocol/pool wallets are detected and excluded from the top-10 sum |
| `/onchain/networks/solana/tokens/{mint}/pools` | Per-DEX liquidity, FDV, volume, pool age, trade counts (up to 20 pools) |
| `/onchain/simple/networks/solana/token_price/{mint}` | Onchain price used as the fair-value reference |
| `/simple/price?ids=solana` | SOL/USD translation for the simulated ticket |
| `/onchain/pools/megafilter` | Filtered pool source (available for the console's “trending” mode) |

Attribution **“Data by Coingecko API”** appears in the top bar, on every panel footer, in each audit receipt, in MCP tool output and in the Blink response. Server-side TTL caches (12s pools / 8s audits) keep the console well inside the 500 RPM allowance.

## How Solana is used

- **`getAccountInfo` (jsonParsed) on mainnet** — reads the mint account itself: program (`spl-token` vs `Token-2022`), decimals, supply, `mintAuthority`, `freezeAuthority` and every Token-2022 extension. This is treated as authoritative when it disagrees with the CoinGecko snapshot.
- **Token-2022 extension risk** — `permanentDelegate`, `transferHook` with a program set, non-zero `transferFeeConfig`, frozen `defaultAccountState` and `mintCloseAuthority` are scored and explained individually.
- **`getLatestBlockhash`** — anchors the Blink receipt transaction.
- **Memo program** — the Blink returns an unsigned, 0-value transaction whose memo contains the verdict JSON (`{v, mint, verdict, score, amountSol, impactPct, auditedAt, receipt}`). Signing it stores a tamper-evident audit receipt onchain; it moves no funds.
- **Jupiter `/swap/v1/quote`** — two quotes per audit: a 0.01 SOL reference (to separate real spread from price impact) and the user's ticket size (impact, route, expected out). v6 `/quote` is the automatic fallback.

---

## Architecture

```
CoinGecko onchain API ─┐
Solana JSON-RPC ───────┼──▶  risk engine (src/engine)
Jupiter Quote API ─────┘       6 weighted checks + hard blocks
                                      │
                    ┌─────────────────┼──────────────────┐
                    ▼                 ▼                  ▼
             Web console        MCP server          Solana Action
             (React/Vite)     stdio + HTTP         /api/actions/guard
```

```
src/
  server.ts            Express API + static console + Blink + MCP-over-HTTP
  mcp-server.ts        stdio MCP entry point
  mcp-bridge.ts        one McpServer factory used by both transports
  tools.ts             tool registry + agent-facing projections + guard policy
  engine/
    audit.ts           orchestration, source ledger, execution preview
    scoring.ts         weighted checks, hard blocks, verdict
    pools.ts           new-pool scan + cheap risk preview
  services/
    coingecko.ts       typed onchain client, normalizers, holder math
    solana.ts          JSON-RPC, mint parsing, Token-2022 extensions
    jupiter.ts         quotes, reference price, SOL/USD fallback
  lib/                 fetch with timeout, TTL cache, text sanitising
web/                   React console (Vite)
scripts/               smoke test, Playwright e2e, Chromium deps helper
```

---

## MCP server

Four tools, all backed by the same engine as the console:

| Tool | Purpose |
|---|---|
| `audit_solana_token` | Full audit → verdict, score, six checks, execution, sources |
| `check_swap_guard` | Gate for agents → `allowed`, blocking reasons, `maxSuggestedSol` |
| `scan_new_solana_pools` | New pools with liquidity/flow/risk preview, filterable |
| `get_guard_policy` | Weights, thresholds and hard-block rules for logging |

**Claude Code**

```bash
claude mcp add sentinelgecko -- npx tsx "$PWD/src/mcp-server.ts"
```

**mcp.json**

```json
{
  "mcpServers": {
    "sentinelgecko": {
      "command": "npx",
      "args": ["tsx", "/absolute/path/long-tail-hackathon/src/mcp-server.ts"],
      "env": { "COINGECKO_API_KEY": "your-coingecko-pro-api-key" }
    }
  }
}
```

**Streamable HTTP** — the running server already exposes a stateless endpoint:

```json
{ "mcpServers": { "sentinelgecko": { "type": "http", "url": "http://localhost:8787/mcp" } } }
```

Example guard call (verified against the running server):

```json
// tools/call → check_swap_guard
{ "mint": "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263", "amountSol": 1, "maxPriceImpactPct": 2 }
```

```json
{
  "allowed": true,
  "verdict": "PASS",
  "score": 90,
  "priceImpactPct": 0.07,
  "maxSuggestedSol": 61.5,
  "reasons": [],
  "receiptId": "aud_ff0de13a0705",
  "attribution": "Data by Coingecko API"
}
```

An agent that refuses to trade on a red gate is four lines:

```ts
const gate = await mcp.call('check_swap_guard', { mint, amountSol: 2, maxPriceImpactPct: 1 });
if (!gate.allowed) throw new Error(gate.reasons.join('; '));
await wallet.signAndSend(swap);
```

The console's **MCP tools** screen includes copy-ready config, the tool registry, the agent loop and a live tester that calls the same handlers over `POST /api/tools/:name`.

---

## REST API

| Route | Description |
|---|---|
| `GET /api/health` | Version, key presence, source hosts |
| `GET /api/pools?source=new\|megafilter&limit=20` | New-pool sentinel |
| `GET /api/audit/:mint?amountSol=1&slippageBps=100` | Full audit (`&fresh=1` bypasses cache) |
| `GET /api/market/sol` | SOL/USD + 24h change |
| `GET /api/tools` · `POST /api/tools/:name` | MCP registry and the same handlers over REST |
| `GET /api/policy` | Scoring policy |
| `GET/POST /mcp` | MCP Streamable HTTP (stateless) |
| `GET/POST /api/actions/guard` | Solana Action (Blink) |
| `GET /actions.json` | Blink rules mapping |

A full audit response includes `verdict`, `score`, `confidence`, `token`, `stats`, `holders`, `mintAccount`, `pools`, `execution`, `checks[]` (with `evidence[]` and `sourceKeys[]`), `hardBlocks[]`, `advisories[]`, and `sources[]` (provider, endpoint, status, latency, timestamp).

## Solana Action / Blink

`GET /api/actions/guard?mint=<mint>&amountSol=1` returns Action metadata. The POST handler takes `{ account }` and returns a base64 legacy transaction with a single Memo instruction — verified to decode with `@solana/web3.js` (fee payer = wallet, real recent blockhash, memo = verdict JSON). `BLOCKED` verdicts still return a receipt, whose message says the trade was refused; wallets display the message before signing.

Tested with curl against a generated keypair:

```
POST /api/actions/guard?mint=DezXAZ…B263&amountSol=1  → 200
type=transaction  bytes=410  memo={"v":1,"app":"SentinelGecko","verdict":"PASS","score":90,…}
```

---

## Verification

- `npm run smoke` — real audits of SOL, BONK and a Token-2022 stablecoin; prints verdicts, scores, per-check status and source health.
- `python3 scripts/e2e.py` — starts from the built console, opens every screen in headless Chromium (Playwright), exercises the MCP tester, and **fails on any console error, page error or 4xx/5xx API response**. Last run: **0 problems**, screenshots regenerated in `screenshots/`.
- MCP stdio handshake (`initialize` → `tools/list`), MCP HTTP (`initialize`, `tools/list`, `tools/call`) and the Blink POST were each verified against the running server.

`scripts/install-chromium-deps.py` is only needed on rootless images where the bundled Chromium lacks `libnss3` etc.; it unpacks the required Debian libraries under `/workspace/.local/chromedeps` without touching the system.

## Safety & privacy

- API keys live only in `.env` (git-ignored) and are never printed, logged, embedded in the client bundle or returned by the API.
- The server is read-only onchain: no private keys, no transaction submission, no wallet connection.
- Token metadata is attacker-controlled: bidirectional/zero-width characters are stripped and flagged (`SPOOFED-NAME`), because `‮KCIK` renders as `KICK`.
- Rate limits: CoinGecko calls are cached briefly; Jupiter quotes are per-request and fall back gracefully; public Solana RPC is rate-limited — set `SOLANA_RPC_URL` for production.

## Limitations

- Tokens seconds old are not indexed by CoinGecko yet; the holder check is marked unverified and the verdict is capped at CAUTION.
- Quotes are indicative; the fill can move between quote and signature.
- The new-pool table is a cheap preview from pool aggregates — the contract-level verdict requires **Audit**.
- Verdicts are evidence, not financial advice. PASS means the measurable risks were acceptable at the tested size.

## Attribution

Market, pool, holder and price data: **Data by Coingecko API** (CoinGecko Pro / Analyst, onchain endpoints).
Execution quotes: Jupiter. Chain state: Solana mainnet. Blink receipt: SPL Memo program.

MIT licensed.
