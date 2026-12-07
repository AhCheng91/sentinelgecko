import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Braces,
  BookOpen,
  ChevronRight,
  CircleDot,
  Radar,
  RefreshCw,
  ShieldCheck,
  Siren,
  Timer,
  TrendingUp,
  ArrowUpRight,
  AlertTriangle,
} from 'lucide-react';
import type { AuditResult, PoolScanItem, PoolScanResponse } from '../../src/types';
import { api, type HealthResponse, type SolMarket } from './api';
import { age, compact, pct, price, usd } from './lib/format';
import { GuardForm } from './components/GuardForm';
import { AuditReport } from './components/AuditReport';
import { PoolTable } from './components/PoolTable';
import { McpView } from './components/McpView';
import { DocsView } from './components/DocsView';
import { Attribution, RiskBar, Skeleton, Spinner, Tags } from './components/ui';

type Section = 'sentinel' | 'guard' | 'mcp' | 'docs';

const SECTIONS: { id: Section; label: string; icon: typeof Radar; kbd: string }[] = [
  { id: 'sentinel', label: 'Sentinel', icon: Radar, kbd: '1' },
  { id: 'guard', label: 'Guard', icon: ShieldCheck, kbd: '2' },
  { id: 'mcp', label: 'MCP tools', icon: Braces, kbd: '3' },
  { id: 'docs', label: 'Docs', icon: BookOpen, kbd: '4' },
];

function sectionFromHash(): Section {
  const h = window.location.hash.replace('#', '');
  return (['sentinel', 'guard', 'mcp', 'docs'] as Section[]).includes(h as Section) ? (h as Section) : 'sentinel';
}

function useClock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, []);
  return now;
}

function Logo() {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M12 2 20 5v6.2c0 4.7-3.2 8.3-8 10.3-4.8-2-8-5.6-8-10.3V5z" stroke="#5df2b0" strokeWidth="1.3" />
      <circle cx="9.5" cy="9.4" r="1.15" fill="#8fffd6" />
      <circle cx="14.5" cy="9.4" r="1.15" fill="#8fffd6" />
      <path d="M8.9 14.1c.9.9 2 1.3 3.1 1.3s2.2-.4 3.1-1.3" stroke="#8fffd6" strokeWidth="1.2" strokeLinecap="round" />
    </svg>
  );
}

export default function App() {
  const [section, setSection] = useState<Section>(sectionFromHash);
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [sol, setSol] = useState<SolMarket | null>(null);
  const [scan, setScan] = useState<PoolScanResponse | null>(null);
  const [poolsLoading, setPoolsLoading] = useState(true);
  const [poolsError, setPoolsError] = useState<string | null>(null);
  const [liqFilter, setLiqFilter] = useState(0);
  const [lastScanAt, setLastScanAt] = useState<number>(Date.now());
  const [secondsToRefresh, setSecondsToRefresh] = useState(45);

  const [mint, setMint] = useState('');
  const [amountSol, setAmountSol] = useState(1);
  const [slippageBps, setSlippageBps] = useState(100);
  const [audit, setAudit] = useState<AuditResult | null>(null);
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditError, setAuditError] = useState<string | null>(null);
  const [auditStartedAt, setAuditStartedAt] = useState<number>(0);
  const reportRef = useRef<HTMLDivElement>(null);

  const now = useClock();

  // Screenshot/e2e mode: static chrome so full-page captures are not offset.
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get('capture') === '1') {
      document.body.classList.add('capture');
    }
  }, []);

  // ---------------------------------------------------------------- data
  const loadPools = useCallback(async () => {
    setPoolsLoading(true);
    setPoolsError(null);
    try {
      const res = await api.pools('new', 20);
      setScan(res);
      setLastScanAt(Date.now());
      setSecondsToRefresh(45);
    } catch (err) {
      setPoolsError(err instanceof Error ? err.message : String(err));
    } finally {
      setPoolsLoading(false);
    }
  }, []);

  useEffect(() => {
    api.health().then(setHealth).catch(() => undefined);
    api.sol().then(setSol).catch(() => undefined);
    loadPools();
  }, [loadPools]);

  useEffect(() => {
    const id = setInterval(() => {
      api.sol().then(setSol).catch(() => undefined);
      setSecondsToRefresh((s) => {
        if (s <= 1) {
          loadPools();
          return 45;
        }
        return s - 1;
      });
    }, 1000);
    return () => clearInterval(id);
  }, [loadPools]);

  // ---------------------------------------------------------------- routing
  useEffect(() => {
    const onHash = () => setSection(sectionFromHash());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const go = (s: Section) => {
    setSection(s);
    window.location.hash = s;
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
      const hit = SECTIONS.find((s) => s.kbd === e.key);
      if (hit) go(hit.id);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // ---------------------------------------------------------------- audit
  const runAudit = useCallback(
    async (targetMint?: string) => {
      const m = (targetMint ?? mint).trim();
      if (!m) return;
      setMint(m);
      setAuditLoading(true);
      setAuditError(null);
      setAuditStartedAt(Date.now());
      try {
        const res = await api.audit(m, amountSol, slippageBps);
        setAudit(res);
        setAuditLoading(false);
        setTimeout(() => reportRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 80);
      } catch (err) {
        setAudit(null);
        setAuditError(err instanceof Error ? err.message : String(err));
        setAuditLoading(false);
      }
    },
    [mint, amountSol, slippageBps],
  );

  // deep-link / mint → guard
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const m = params.get('mint');
    if (m) {
      setMint(m);
      setSection('guard');
      window.location.hash = 'guard';
      const amt = Number(params.get('amountSol') || 1);
      setAmountSol(Number.isFinite(amt) && amt > 0 ? amt : 1);
      setTimeout(() => runAudit(m), 60);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const openAudit = (m: string) => {
    setSection('guard');
    window.location.hash = 'guard';
    setMint(m);
    runAudit(m);
  };

  // ---------------------------------------------------------------- derived
  const stats = useMemo(() => {
    const pools = scan?.pools ?? [];
    const liq = pools.reduce((s, p) => s + (p.reserveUsd ?? 0), 0);
    const risky = pools.filter((p) => p.riskLevel === 'HIGH' || p.riskLevel === 'CRITICAL').length;
    const sorted = [...pools].sort((a, b) => a.riskScore - b.riskScore);
    const median = sorted.length ? sorted[Math.floor(sorted.length / 2)]?.riskScore ?? 0 : 0;
    return { count: pools.length, liq, risky, median, riskiest: sorted.slice(0, 4) };
  }, [scan]);

  const visiblePools = useMemo(
    () => (scan?.pools ?? []).filter((p) => (p.reserveUsd ?? 0) >= liqFilter),
    [scan, liqFilter],
  );

  const solChange = sol?.change24h ?? null;

  // ---------------------------------------------------------------- render
  return (
    <div className="shell">
      <aside className="rail">
        <div className="brand">
          <div className="brand-mark"><Logo /></div>
          <div>
            <div className="brand-name">Sentinel<span>Gecko</span></div>
            <div className="brand-sub">Solana pre-trade guard</div>
          </div>
        </div>

        <div className="nav">
          <div className="nav-label">Console</div>
          {SECTIONS.map((s) => {
            const Icon = s.icon;
            return (
              <button key={s.id} className={`nav-item ${section === s.id ? 'active' : ''}`} onClick={() => go(s.id)}>
                <Icon /> {s.label}
                <span className="kbd">{s.kbd}</span>
              </button>
            );
          })}
        </div>

        <div className="rail-foot">
          <div className="status-card">
            <div className="status-row">
              <span className={`dot ${health?.hasApiKey ? '' : 'err'}`} />
              CoinGecko {health?.hasApiKey ? 'key live' : 'key missing'}
            </div>
            <div className="status-row">
              <span className={`dot ${health ? '' : 'idle'}`} />
              Solana RPC
            </div>
            <div className="status-row">
              <span className="dot" />
              MCP · 4 tools
            </div>
          </div>
          <div className="rail-attr">
            <b>Data by Coingecko API</b>
            <br />
            v{health?.version || '1.0.0'} · Solana mainnet
          </div>
        </div>
      </aside>

      <div className="main">
        <header className="topbar">
          <div className="crumbs">
            <span>Sentinel</span>
            <ChevronRight size={11} className="hide-sm" />
            <b>{SECTIONS.find((s) => s.id === section)?.label}</b>
          </div>
          <span className="live-pill">
            <span className="dot" /> live
          </span>
          <div className="topbar-right">
            <span className="chip">
              <CircleDot size={11} style={{ color: 'var(--mint)' }} />
              SOL <b>{sol ? price(sol.usd) : '—'}</b>
              {solChange !== null && (
                <span className={solChange >= 0 ? 'up' : 'down'}>{pct(solChange)}</span>
              )}
            </span>
            <span className="chip">
              <DatabaseDot /> Data by Coingecko API
            </span>
            <span className="clock">{now.toLocaleTimeString('en-GB', { hour12: false })}</span>
          </div>
        </header>

        {section === 'sentinel' && (
          <div className="page">
            <div className="hero">
              <div className="hero-copy">
                <div className="eyebrow">Live new-pool sentinel · Solana</div>
                <h1 className="h1">Know before you sign.</h1>
                <p className="sub">
                  Every new Solana pool, screened before your money touches it. Liquidity, holders, contract authorities and the price you
                  would actually get — one verdict, with the evidence attached.
                </p>
              </div>
              <div className="hero-stats">
                <div className="hero-stat">
                  <div className="v">{stats.count}</div>
                  <div className="k">pools scanned</div>
                </div>
                <div className="hero-stat">
                  <div className="v">${compact(stats.liq)}</div>
                  <div className="k">liquidity tracked</div>
                </div>
                <div className="hero-stat">
                  <div className="v" style={{ color: stats.risky > 0 ? 'var(--danger)' : 'var(--mint)' }}>{stats.risky}</div>
                  <div className="k">high risk</div>
                </div>
                <div className="hero-stat">
                  <div className="v">{stats.median}</div>
                  <div className="k">median preview</div>
                </div>
              </div>
            </div>

            <div className="split">
              <div className="panel">
                <div className="panel-head">
                  <div className="h3">
                    <Radar size={15} /> New Solana pools
                  </div>
                  <div className="right">
                    <div className="seg">
                      {[0, 5000, 25000].map((v) => (
                        <button key={v} className={liqFilter === v ? 'active' : ''} onClick={() => setLiqFilter(v)}>
                          {v === 0 ? 'all' : `≥$${v / 1000}k`}
                        </button>
                      ))}
                    </div>
                    <span className="hint" style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                      <Timer size={11} /> {secondsToRefresh}s
                    </span>
                    <button className="btn btn-ghost btn-sm" onClick={loadPools} disabled={poolsLoading}>
                      <RefreshCw size={12} className={poolsLoading ? 'spin' : ''} style={poolsLoading ? { animation: 'spin .8s linear infinite' } : undefined} />
                      Refresh
                    </button>
                  </div>
                </div>
                {poolsError && (
                  <div className="panel-body" style={{ paddingBottom: 0 }}>
                    <div className="alert"><AlertTriangle /><div>{poolsError}</div></div>
                  </div>
                )}
                <PoolTable pools={visiblePools} loading={poolsLoading} onAudit={openAudit} />
                <div className="panel-foot">
                  <Activity size={11} />
                  <span>
                    {scan ? `${visiblePools.length}/${scan.total} pools · scanned ${new Date(scan.scannedAt).toLocaleTimeString('en-GB', { hour12: false })}` : 'scanning…'}
                  </span>
                  <span style={{ marginLeft: 'auto' }}>
                    <Attribution compact />
                  </span>
                </div>
              </div>

              <div className="grid" style={{ gap: 14, alignContent: 'start' }}>
                <div className="panel">
                  <div className="panel-head">
                    <div className="h3">
                      <Siren size={15} /> Top threats right now
                    </div>
                    <div className="right">
                      <span className="tag danger">preview</span>
                    </div>
                  </div>
                  <div className="panel-body tight">
                    {stats.riskiest.length === 0 && <div className="hint">Waiting for scan…</div>}
                    {stats.riskiest.map((p) => (
                      <div
                        key={p.address}
                        style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 4px', borderBottom: '1px solid rgba(140,255,205,0.05)', cursor: 'pointer' }}
                        onClick={() => p.baseToken.address && openAudit(p.baseToken.address)}
                      >
                        {p.baseToken.imageUrl ? (
                          <img src={p.baseToken.imageUrl} alt="" style={{ width: 24, height: 24, borderRadius: 99, border: '1px solid var(--line)' }} />
                        ) : (
                          <span className="tok-avatar tok-avatar-ph" style={{ width: 24, height: 24, fontSize: 9 }}>
                            {(p.baseToken.symbol || '?').slice(0, 2)}
                          </span>
                        )}
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div className="tok-name ellipsis" style={{ fontSize: 12 }}>{p.baseToken.symbol || '?'}</div>
                          <div className="tok-meta">{usd(p.reserveUsd)} liq · {age(p.ageMinutes)}</div>
                        </div>
                        <RiskBar score={p.riskScore} level={p.riskLevel} />
                        <ArrowUpRight size={13} style={{ color: 'var(--muted-2)' }} />
                      </div>
                    ))}
                    <button className="btn btn-ghost btn-sm" style={{ width: '100%', marginTop: 10 }} onClick={() => go('guard')}>
                      Open the guard <ChevronRight size={12} />
                    </button>
                  </div>
                  <div className="panel-foot">
                    <span>Pool aggregates only — press Audit for the contract-level verdict.</span>
                  </div>
                </div>

                <div className="panel">
                  <div className="panel-head">
                    <div className="h3">
                      <TrendingUp size={15} /> What the gate checks
                    </div>
                  </div>
                  <div className="panel-body tight">
                    {[
                      ['Contract', 'Mint & freeze authority, Token-2022 hooks, delegate, fees'],
                      ['Holders', 'Top-10 concentration, developer bag, protocol wallets excluded'],
                      ['Depth', 'Pooled liquidity, FDV ratio, single-pool dependence'],
                      ['Flow', 'Buys vs sells, unique wallets, turnover'],
                      ['Execution', 'Jupiter quote vs pool price, impact at your size'],
                    ].map(([k, v]) => (
                      <div key={k} style={{ display: 'flex', gap: 12, padding: '8px 2px', borderBottom: '1px solid rgba(140,255,205,0.05)' }}>
                        <span className="mono-sm" style={{ minWidth: 74, color: 'var(--mint-dim)' }}>{k}</span>
                        <span style={{ fontSize: 11.5, color: 'var(--muted)' }}>{v}</span>
                      </div>
                    ))}
                    <div className="hint" style={{ marginTop: 10, lineHeight: 1.6 }}>
                      Six weighted checks → 0–100 → PASS / CAUTION / BLOCKED, with hard blocks that override the score.
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <div className="footer">
              <Attribution />
              <span className="sep">·</span>
              <span>Solana mainnet · Jupiter quotes</span>
              <span className="sep">·</span>
              <span>audits are evidence, not investment advice</span>
            </div>
          </div>
        )}

        {section === 'guard' && (
          <div className="page">
            <div className="hero" style={{ marginBottom: 18 }}>
              <div className="hero-copy">
                <div className="eyebrow">Pre-trade guard</div>
                <h1 className="h1">Run the checkpoint.</h1>
                <p className="sub">
                  Paste any Solana mint. The guard reads the contract, the pools around it and a live Jupiter quote for your size, then
                  issues a receipt you can act on.
                </p>
              </div>
            </div>

            <div className="split-guard">
              <div className="panel" style={{ position: 'sticky', top: 74 }}>
                <div className="panel-head">
                  <div className="h3">
                    <ShieldCheck size={15} /> New audit
                  </div>
                  <div className="right">
                    <span className="tag mint">read-only</span>
                  </div>
                </div>
                <div className="panel-body">
                  <GuardForm
                    mint={mint}
                    setMint={setMint}
                    amountSol={amountSol}
                    setAmountSol={setAmountSol}
                    slippageBps={slippageBps}
                    setSlippageBps={setSlippageBps}
                    onSubmit={() => runAudit()}
                    loading={auditLoading}
                    recentPools={scan?.pools ?? []}
                  />
                </div>
                <div className="panel-foot">
                  <span>Never signs · never trades</span>
                  <span style={{ marginLeft: 'auto' }}>
                    <Attribution compact />
                  </span>
                </div>
              </div>

              <div ref={reportRef}>
                {auditError && (
                  <div className="panel fade-up">
                    <div className="panel-body">
                      <div className="alert">
                        <AlertTriangle />
                        <div>
                          <b>Audit failed.</b> {auditError}
                        </div>
                      </div>
                      <div className="hint" style={{ marginTop: 12 }}>
                        Check the address is a Solana SPL mint (not a wallet or pool) and try a token that has been indexed by CoinGecko.
                      </div>
                    </div>
                  </div>
                )}

                {auditLoading && (
                  <div className="panel">
                    <div className="scan-line" />
                    <div className="panel-body">
                      <div className="audit-top">
                        <div style={{ width: 168, height: 168, display: 'grid', placeItems: 'center' }}>
                          <Spinner />
                        </div>
                        <div style={{ width: '100%' }}>
                          <Skeleton w="45%" h={26} />
                          <div style={{ marginTop: 14, display: 'grid', gap: 8 }}>
                            <Skeleton w="80%" h={12} />
                            <Skeleton w="62%" h={12} />
                            <Skeleton w="70%" h={12} />
                          </div>
                          <div style={{ marginTop: 18 }}>
                            <Skeleton w="100%" h={64} />
                          </div>
                        </div>
                      </div>
                      <div className="hint" style={{ marginTop: 18 }}>
                        {['CoinGecko token info', 'Top holders', 'Pools & liquidity', 'Solana mint account', 'Jupiter quote'][
                          Math.min(4, Math.floor((Date.now() - auditStartedAt) / 180))
                        ] || 'Finalising verdict'}{' '}
                        …
                      </div>
                    </div>
                  </div>
                )}

                {!auditLoading && audit && <AuditReport audit={audit} />}

                {!auditLoading && !audit && !auditError && (
                  <div className="panel">
                    <div className="panel-body">
                      <div className="empty" style={{ padding: '54px 24px' }}>
                        <ShieldCheck />
                        <div className="t">No token loaded</div>
                        <div className="d">
                          Pick a token on the left or a live pool from the sentinel. The verdict appears here with every source, weight and
                          timestamp.
                        </div>
                        <div className="chips" style={{ justifyContent: 'center', marginTop: 6 }}>
                          {[
                            ['BONK', 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263'],
                            ['JUP', 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN'],
                            ['WIF', 'EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm'],
                          ].map(([sym, m]) => (
                            <button key={sym} className="token-chip" onClick={() => openAudit(m)}>
                              Audit {sym}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                    <div className="panel-foot">
                      <span>Data by Coingecko API · Solana RPC · Jupiter</span>
                    </div>
                  </div>
                )}
              </div>
            </div>

            <div className="footer">
              <Attribution />
              <span className="sep">·</span>
              <span>verdicts: PASS ≥ 80 · CAUTION 55–79 · BLOCKED &lt; 55 or any hard block</span>
            </div>
          </div>
        )}

        {section === 'mcp' && <McpView />}
        {section === 'docs' && <DocsView />}

        {(section === 'mcp' || section === 'docs') && (
          <div className="page" style={{ paddingTop: 0 }}>
            <div className="footer">
              <Attribution />
              <span className="sep">·</span>
              <span>SentinelGecko · Solana Long Tail hackathon build</span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function DatabaseDot() {
  return <span className="dot" style={{ background: 'var(--mint)' }} />;
}
