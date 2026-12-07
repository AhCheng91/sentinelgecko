import { BookOpen, Database, ExternalLink, Fingerprint, GitBranch, Layers, Lock, Radio, ShieldCheck, Sigma, Terminal } from 'lucide-react';
import { GUARD_POLICY_WEIGHTS, HARD_BLOCKS } from '../lib/policy';
import { Attribution } from './ui';

const CG_CALLS = [
  { path: '/onchain/networks/solana/new_pools', use: 'Live new-pool sentinel list, reserve, 24h flow' },
  { path: '/onchain/networks/solana/tokens/{mint}/info', use: 'GT score, holder distribution, socials, authority snapshot' },
  { path: '/onchain/networks/solana/tokens/{mint}/top_holders', use: 'Wallet-level concentration and protocol-wallet exclusion' },
  { path: '/onchain/networks/solana/tokens/{mint}/pools', use: 'Per-DEX liquidity, FDV, volume and trade counts' },
  { path: '/onchain/simple/networks/solana/token_price/{mint}', use: 'Onchain price used as the fair-value reference' },
  { path: '/simple/price?ids=solana', use: 'SOL/USD translation for ticket size' },
  { path: '/onchain/pools/megafilter', use: 'Filtered/trending pool source for the console' },
];

const SOLANA_CALLS = [
  { name: 'getAccountInfo (jsonParsed)', use: 'Reads the mint account: decimals, supply, mintAuthority, freezeAuthority and every Token-2022 extension straight from mainnet.' },
  { name: 'getLatestBlockhash', use: 'Anchors the Blink receipt transaction to a real recent blockhash.' },
  { name: 'Jupiter /swap/v1/quote', use: 'Executable price at the requested size plus a 0.01 SOL reference quote to separate real spread from price impact.' },
  { name: 'Memo program transaction', use: 'The Blink returns a signable 0-value transaction whose memo carries the verdict — a tamper-evident audit receipt.' },
];

export function DocsView() {
  return (
    <div className="page page-narrow">
      <div className="hero" style={{ marginBottom: 18 }}>
        <div className="hero-copy">
          <div className="eyebrow">Under the hood</div>
          <h1 className="h1">One decision, every source on the record.</h1>
          <p className="sub">
            SentinelGecko is not a market dashboard. It is a pre-trade gate: it reads the token contract, the order book around it and the
            price you would actually get, then refuses the trade when the evidence says you would be the exit liquidity.
          </p>
        </div>
      </div>

      <div className="doc-grid">
        <div className="panel">
          <div className="panel-head">
            <div className="h3">
              <GitBranch size={15} /> Architecture
            </div>
          </div>
          <div className="panel-body">
            <div className="flowmap">
              <div className="flow-node">
                <span className="ico"><Database size={14} /></span>
                <div>
                  <div className="t">CoinGecko onchain API <span className="tag mint" style={{ marginLeft: 6 }}>Analyst</span></div>
                  <div className="d">Pools, liquidity, holders, GT score, market metadata — the market context.</div>
                </div>
              </div>
              <div className="flow-arrow">↓</div>
              <div className="flow-node">
                <span className="ico"><Layers size={14} /></span>
                <div>
                  <div className="t">Solana mainnet RPC</div>
                  <div className="d">The mint account itself: authorities, decimals, supply, Token-2022 extensions.</div>
                </div>
              </div>
              <div className="flow-arrow">↓</div>
              <div className="flow-node">
                <span className="ico"><Sigma size={14} /></span>
                <div>
                  <div className="t">Jupiter quote engine</div>
                  <div className="d">What you would really pay: route, price impact, execution spread.</div>
                </div>
              </div>
              <div className="flow-arrow">↓</div>
              <div className="flow-node" style={{ borderColor: 'rgba(93,242,176,0.3)' }}>
                <span className="ico"><ShieldCheck size={14} /></span>
                <div>
                  <div className="t">Risk engine · 0–100 score</div>
                  <div className="d">Six weighted checks, hard blocks, and per-item evidence with source + timestamp.</div>
                </div>
              </div>
              <div className="flow-arrow">↓</div>
              <div className="flow-node">
                <span className="ico"><Radio size={14} /></span>
                <div>
                  <div className="t">Three surfaces</div>
                  <div className="d">Web console · MCP tools for agents · Blink guard + on-chain receipt.</div>
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="panel">
          <div className="panel-head">
            <div className="h3">
              <Sigma size={15} /> Scoring model
            </div>
            <div className="right">
              <span className="hint">PASS ≥ 80 · CAUTION 55–79 · BLOCKED &lt; 55</span>
            </div>
          </div>
          <div className="panel-body">
            <div className="source-list" style={{ marginBottom: 14 }}>
              {GUARD_POLICY_WEIGHTS.map((w) => (
                <div className="source-row stack" key={w.id}>
                  <span className="prov">{w.label} · {w.weight}</span>
                  <span className="ep">{w.desc}</span>
                </div>
              ))}
            </div>
            <div className="doc">
              <h3>Hard blocks (override the score)</h3>
              <ul>
                {HARD_BLOCKS.map((b) => (
                  <li key={b}>{b}</li>
                ))}
              </ul>
            </div>
          </div>
        </div>

        <div className="panel">
          <div className="panel-head">
            <div className="h3">
              <Database size={15} /> How the CoinGecko API is used
            </div>
            <div className="right">
              <a className="hint" href="https://docs.coingecko.com/reference/endpoint-overview" target="_blank" rel="noreferrer">
                docs <ExternalLink size={10} />
              </a>
            </div>
          </div>
          <div className="panel-body">
            <div className="source-list">
              {CG_CALLS.map((c) => (
                <div className="source-row stack" key={c.path}>
                  <span className="ep" style={{ color: 'var(--mint)', fontSize: 10.5 }}>{c.path}</span>
                  <span className="ep" style={{ color: 'var(--muted)', fontSize: 10.5 }}>{c.use}</span>
                </div>
              ))}
            </div>
            <p className="hint" style={{ marginTop: 10, lineHeight: 1.7 }}>
              Every figure on screen carries the fetched call and its timestamp in the source ledger. No value is cached beyond the
              response window, and nothing is estimated.
            </p>
          </div>
          <div className="panel-foot">
            <span style={{ marginLeft: 'auto' }}>
              <Attribution />
            </span>
          </div>
        </div>

        <div className="panel">
          <div className="panel-head">
            <div className="h3">
              <Fingerprint size={15} /> How Solana is used
            </div>
          </div>
          <div className="panel-body">
            <div className="source-list">
              {SOLANA_CALLS.map((c) => (
                <div className="source-row stack" key={c.name}>
                  <span className="ep" style={{ color: 'var(--mint)', fontSize: 10.5 }}>{c.name}</span>
                  <span className="ep" style={{ color: 'var(--muted)', fontSize: 10.5 }}>{c.use}</span>
                </div>
              ))}
            </div>
            <div className="alert info" style={{ marginTop: 12 }}>
              <Lock size={14} />
              <div>
                The guard never signs, never holds keys and never submits a trade. The Blink returns an unsigned receipt for the wallet to
                approve; the console only reads.
              </div>
            </div>
          </div>
        </div>

        <div className="panel">
          <div className="panel-head">
            <div className="h3">
              <BookOpen size={15} /> Honest limits
            </div>
          </div>
          <div className="panel-body doc">
            <ul>
              <li><b>New tokens are indexed late.</b> A mint seconds old can have no holder distribution yet; the audit marks that check unverified and caps the verdict at CAUTION.</li>
              <li><b>Quotes are indicative.</b> Jupiter returns a route for the requested size; the actual fill can differ if the pool moves between quote and signature.</li>
              <li><b>Preview risk ≠ audit.</b> The new-pool table shows a cheap heuristic from pool aggregates only. Press <i>Audit</i> for the contract-level verdict.</li>
              <li><b>Public RPC is rate-limited.</b> Set <code>SOLANA_RPC_URL</code> to a private endpoint for production traffic.</li>
            </ul>
            <div className="hint" style={{ marginTop: 4 }}>
              Signals are evidence, not financial advice. A PASS means the measurable risks were acceptable at the tested size — not that the
              token will go up.
            </div>
          </div>
        </div>

        <div className="panel">
          <div className="panel-head">
            <div className="h3">
              <Terminal size={15} /> Run it
            </div>
          </div>
          <div className="panel-body">
            <div className="code">
              <div className="code-head">bash</div>
              <pre>{`cp .env.example .env      # add your CoinGecko Pro key
npm install
npm run build             # builds the console
npm start                 # API + console on :8787
npm run mcp               # MCP server on stdio`}</pre>
            </div>
            <div className="hint" style={{ marginTop: 10, lineHeight: 1.7 }}>
              REST: <code style={{ color: 'var(--mint)' }}>/api/audit/:mint</code> · <code style={{ color: 'var(--mint)' }}>/api/pools</code> ·{' '}
              <code style={{ color: 'var(--mint)' }}>/api/tools/:name</code> · Blink: <code style={{ color: 'var(--mint)' }}>/api/actions/guard</code>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
