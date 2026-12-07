import { ArrowUpRight, Radar } from 'lucide-react';
import type { PoolScanItem } from '../../../src/types';
import { age, compact, price, pct } from '../lib/format';
import { RiskBar, Skeleton, Tags } from './ui';

function Avatar({ item }: { item: PoolScanItem }) {
  if (item.baseToken.imageUrl) {
    return <img className="tok-avatar" src={item.baseToken.imageUrl} alt="" loading="lazy" />;
  }
  return <span className="tok-avatar tok-avatar-ph">{(item.baseToken.symbol || '?').slice(0, 2).toUpperCase()}</span>;
}

const HEAD = (
  <tr>
    <th>Token</th>
    <th className="num">Price</th>
    <th className="num">Liquidity</th>
    <th className="num">24h vol</th>
    <th>Flow 24h</th>
    <th>Risk preview</th>
    <th />
  </tr>
);

export function PoolTable({
  pools,
  loading,
  onAudit,
}: {
  pools: PoolScanItem[];
  loading: boolean;
  onAudit: (mint: string) => void;
}) {
  if (loading && pools.length === 0) {
    return (
      <div className="table-wrap">
        <table className="data">
          <thead>{HEAD}</thead>
          <tbody>
            {Array.from({ length: 6 }).map((_, i) => (
              <tr key={i} style={{ cursor: 'default' }}>
                <td>
                  <div className="tok">
                    <Skeleton w={28} h={28} style={{ borderRadius: 99 }} />
                    <div>
                      <Skeleton w={70} h={11} />
                      <div style={{ marginTop: 5 }}>
                        <Skeleton w={110} h={8} />
                      </div>
                    </div>
                  </div>
                </td>
                <td className="num"><Skeleton w={54} h={10} /></td>
                <td className="num"><Skeleton w={64} h={10} /></td>
                <td className="num"><Skeleton w={48} h={10} /></td>
                <td><Skeleton w={70} h={10} /></td>
                <td><Skeleton w={92} h={10} /></td>
                <td />
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  if (pools.length === 0) {
    return (
      <div className="empty">
        <Radar />
        <div className="t">No pools in this window</div>
        <div className="d">CoinGecko returned no Solana pools for the current filter. Refresh in a moment.</div>
      </div>
    );
  }

  return (
    <div className="table-wrap">
      <table className="data">
        <thead>{HEAD}</thead>
        <tbody>
          {pools.map((p) => (
            <tr key={p.address} onClick={() => p.baseToken.address && onAudit(p.baseToken.address)}>
              <td>
                <div className="tok">
                  <Avatar item={p} />
                  <div style={{ minWidth: 0 }}>
                    <div className="tok-name ellipsis">
                      {p.baseToken.symbol || '?'}
                      {p.baseToken.coingeckoCoinId && <span className="tag mint" style={{ marginLeft: 6 }}>listed</span>}
                    </div>
                    <div className="tok-meta ellipsis">
                      {p.baseToken.name || p.name} · <span style={{ color: 'var(--muted)' }}>{p.dex || 'unknown dex'}</span> ·{' '}
                      <span style={{ color: 'var(--muted-2)' }}>{age(p.ageMinutes)}</span>
                    </div>
                  </div>
                </div>
              </td>
              <td className="num">
                {price(p.priceUsd)}
                <div className="hint" style={{ color: (p.priceChange24hPct ?? 0) >= 0 ? 'var(--mint)' : 'var(--danger)' }}>
                  {pct(p.priceChange24hPct)}
                </div>
              </td>
              <td className="num">
                ${compact(p.reserveUsd)}
                <div className="hint">FDV ${compact(p.fdvUsd)}</div>
              </td>
              <td className="num">
                ${compact(p.volume24hUsd)}
                <div className="hint">{p.uniqueTraders24h} traders</div>
              </td>
              <td>
                <div className="flow">
                  <span className="b">{p.buys24h}</span>
                  <span className="sep">/</span>
                  <span className="s">{p.sells24h}</span>
                  <span className="sep">·</span>
                  <span className="muted">{p.buys24h + p.sells24h} tx</span>
                </div>
                <div style={{ marginTop: 5, display: 'flex', gap: 4 }}>
                  <Tags tags={p.tags.slice(0, 2)} />
                </div>
              </td>
              <td>
                <RiskBar score={p.riskScore} level={p.riskLevel} />
                <div className="hint" style={{ color: p.riskLevel === 'LOW' ? 'var(--mint)' : p.riskLevel === 'MEDIUM' ? 'var(--warn)' : 'var(--danger)' }}>
                  {p.riskLevel}
                </div>
              </td>
              <td>
                <button
                  className="btn btn-ghost btn-sm btn-icon"
                  onClick={(e) => {
                    e.stopPropagation();
                    if (p.baseToken.address) onAudit(p.baseToken.address);
                  }}
                  disabled={!p.baseToken.address}
                  title="Audit this mint"
                >
                  <ArrowUpRight size={13} />
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
