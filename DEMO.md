# 90-second demo script

Console: `http://localhost:8787` (after `npm install && npm run build && npm start`).

## 0:00 — The hook (dashboard)

Open **Sentinel** (`/#sentinel`).

> "A new Solana pool appears every few seconds. This is the live new-pool feed from the CoinGecko onchain API — 20 pools, refreshed every 45 seconds. Every row already carries a risk preview: liquidity, 24h flow, unique traders, pool age."

Point at the tags: `THIN`, `FRESH`, `WASH-RISK`, `SPOOFED-NAME` (unicode trick — `‮KCIK` renders as `KICK`).

> "But a preview from pool aggregates is not a verdict. Press Audit."

## 0:20 — A clean token (BONK)

Open **Guard** (`/#guard`), click **BONK**, keep 1 SOL, press **Run pre-trade guard**.

> "Four CoinGecko calls, one Solana RPC call and two Jupiter quotes in under a second. Score 90, PASS."

Walk the evidence ledger:

- **Authorities 18/18** — mint and freeze authority both revoked, read straight from the mint account on mainnet.
- **Liquidity 22/22** — $742k pooled across 20 pools.
- **Trading health 14/14** — 25k trades, 6k wallet interactions.
- **Price integrity 16/16** — Jupiter executable price is 0.4% off the CoinGecko pool price.

> "Every number has a source, an endpoint and a timestamp — open Source provenance at the bottom."

## 0:45 — The catch (a fresh scam-shaped pool)

Back to **Sentinel**, press **Audit** on the thinnest pool (liquidity under $3k).

> "Same engine, a pool that is minutes old. Score 37, BLOCKED. Hard block: liquidity under $3,000. Holders are not indexed yet, so that check is marked unverified instead of guessed. And the executable price is 200%+ away from the pool price — the quote is not trustworthy at all."

> "This is the whole point: the guard refuses before a wallet ever asks for a signature."

## 1:05 — Agents get the same gate (MCP)

Open **MCP tools** (`/#mcp`).

> "The same engine is an MCP server: audit a token, gate a swap, scan new pools, read the policy."

Show the copy-ready config, then press **Run** in the live tester to show a real `check_swap_guard` response (`allowed`, `reasons`, `maxSuggestedSol`, `receiptId`).

> "A trading agent calls this before signing. If `allowed` is false, it throws. No human in the loop needed for the refusal."

## 1:20 — Wallet-native receipt (Blink)

Optionally open the Blink endpoint in a Blink explorer, or show:

```bash
curl "http://localhost:8787/api/actions/guard?mint=<mint>&amountSol=1"
```

> "The Solana Action returns a signable 0-value transaction with the verdict in a memo — a tamper-evident audit receipt onchain. It moves no funds."

## Close

> "SentinelGecko: one decision, every source on the record. Data by Coingecko API, Solana mainnet state, Jupiter execution."

---

## Recording checklist

- 1680×1050 browser, 125% zoom, dark room (the UI is already dark).
- Pre-warm: open the Guard page once so the first CoinGecko call is warm.
- If a new pool is unusually slow, reload the dashboard before recording.
- Screenshots for the submission are already in `screenshots/` (dashboard, PASS, BLOCKED, MCP, docs, mobile).
