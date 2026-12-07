import { useState } from 'react';
import { Play, Search, RefreshCw, Sparkles } from 'lucide-react';
import type { PoolScanItem } from '../../../src/types';

export const QUICK_TOKENS: { symbol: string; mint: string; note: string }[] = [
  { symbol: 'SOL', mint: 'So11111111111111111111111111111111111111112', note: 'wrapped SOL' },
  { symbol: 'JUP', mint: 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN', note: 'Jupiter' },
  { symbol: 'BONK', mint: 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263', note: 'Bonk' },
  { symbol: 'WIF', mint: 'EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm', note: 'dogwifhat' },
  { symbol: 'USDC', mint: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', note: 'USD Coin' },
];

export function GuardForm({
  mint,
  setMint,
  amountSol,
  setAmountSol,
  slippageBps,
  setSlippageBps,
  onSubmit,
  loading,
  recentPools,
  compact = false,
}: {
  mint: string;
  setMint: (v: string) => void;
  amountSol: number;
  setAmountSol: (v: number) => void;
  slippageBps: number;
  setSlippageBps: (v: number) => void;
  onSubmit: () => void;
  loading: boolean;
  recentPools: PoolScanItem[];
  compact?: boolean;
}) {
  const [showAll, setShowAll] = useState(false);
  const recent = (showAll ? recentPools : recentPools.slice(0, 4)).filter((p) => p.baseToken.address);

  return (
    <div>
      <div className="field">
        <div className="label">
          <span>Token mint</span>
          <span style={{ letterSpacing: 0, textTransform: 'none', color: 'var(--muted-2)' }}>base58 · Solana</span>
        </div>
        <div className="input-wrap">
          <Search />
          <input
            className="input"
            value={mint}
            onChange={(e) => setMint(e.target.value.trim())}
            onKeyDown={(e) => {
              if (e.key === 'Enter') onSubmit();
            }}
            placeholder="Paste any SPL mint, e.g. DezXAZ8z7PnrnRJjz…"
            spellCheck={false}
            autoComplete="off"
          />
        </div>
      </div>

      <div className="chips">
        {QUICK_TOKENS.map((t) => (
          <button
            key={t.symbol}
            className={`token-chip ${mint === t.mint ? 'active' : ''}`}
            onClick={() => setMint(t.mint)}
            title={t.note}
            type="button"
          >
            {t.symbol}
          </button>
        ))}
      </div>

      {!compact && recent.length > 0 && (
        <div style={{ marginTop: 14 }}>
          <div className="label" style={{ marginBottom: 7 }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <Sparkles size={11} /> Live from the new-pool scan
            </span>
            <button className="copy-btn" onClick={() => setShowAll((v) => !v)} type="button">
              {showAll ? 'less' : 'more'}
            </button>
          </div>
          <div className="chips">
            {recent.map((p) => (
              <button
                key={p.address}
                className={`token-chip ${mint === p.baseToken.address ? 'active' : ''}`}
                onClick={() => setMint(p.baseToken.address)}
                title={`${p.baseToken.name || p.name} · ${p.tags.join(', ') || 'new pool'}`}
                type="button"
              >
                {p.baseToken.imageUrl ? <img src={p.baseToken.imageUrl} alt="" /> : null}
                {p.baseToken.symbol || '?'}
                <span style={{ color: p.riskScore >= 50 ? 'var(--warn)' : 'var(--danger)' }}>{p.riskScore}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="input-row" style={{ marginTop: 16 }}>
        <div className="field">
          <div className="label">
            <span>Simulated buy</span>
            <span style={{ letterSpacing: 0, textTransform: 'none', color: 'var(--muted-2)' }}>SOL</span>
          </div>
          <div className="input-wrap">
            <input
              className="input"
              type="number"
              min={0.001}
              max={500}
              step={0.1}
              value={amountSol}
              onChange={(e) => setAmountSol(Number(e.target.value))}
            />
            <span className="input-suffix">SOL</span>
          </div>
        </div>
        <div className="field">
          <div className="label">
            <span>Max slippage</span>
            <span style={{ letterSpacing: 0, textTransform: 'none', color: 'var(--muted-2)' }}>bps</span>
          </div>
          <div className="input-wrap">
            <select
              className="input"
              value={slippageBps}
              onChange={(e) => setSlippageBps(Number(e.target.value))}
              style={{ appearance: 'none', cursor: 'pointer' }}
            >
              <option value={50}>50 (0.5%)</option>
              <option value={100}>100 (1%)</option>
              <option value={200}>200 (2%)</option>
              <option value={500}>500 (5%)</option>
            </select>
          </div>
        </div>
      </div>

      <button className="btn btn-primary" style={{ width: '100%', marginTop: 16, height: 42 }} onClick={onSubmit} disabled={loading || mint.length < 32}>
        {loading ? <RefreshCw size={15} className="spin" style={{ animation: 'spin 0.8s linear infinite' }} /> : <Play size={15} />}
        {loading ? 'Running on-chain checks…' : 'Run pre-trade guard'}
      </button>
      <div className="hint" style={{ marginTop: 9, textAlign: 'center' }}>
        4 CoinGecko calls + Solana RPC + 2 Jupiter quotes · ~0.6s
      </div>

      <div style={{ marginTop: 16, borderTop: '1px solid var(--line)', paddingTop: 12, display: 'grid', gap: 6 }}>
        {[
          ['PASS', 'Score 80–100, no hard block', 'var(--mint)'],
          ['CAUTION', 'Score 55–79 or an unverified source', 'var(--warn)'],
          ['BLOCKED', 'Score < 55 or any hard block', 'var(--danger)'],
        ].map(([k, v, c]) => (
          <div key={k} style={{ display: 'flex', alignItems: 'baseline', gap: 9 }}>
            <span className="mono-sm" style={{ color: c, minWidth: 62, fontSize: 9.5, letterSpacing: '0.08em' }}>{k}</span>
            <span className="hint" style={{ lineHeight: 1.4 }}>{v}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
