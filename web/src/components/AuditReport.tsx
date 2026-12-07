import { useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  ChevronDown,
  Clock,
  Database,
  ExternalLink,
  Fingerprint,
  Gauge,
  Layers,
  ShieldAlert,
  ShieldCheck,
  ShieldX,
  Waves,
  Zap,
} from 'lucide-react';
import type { AuditResult, Check } from '../../../src/types';
import { age, clockTime, compact, pct, price, shortAddr, sig, timeAgo, usd } from '../lib/format';
import { Attribution, CheckIcon, ScoreRing, VerdictBadge } from './ui';

function CheckRow({ check, defaultOpen }: { check: Check; defaultOpen: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  const pctVal = Math.round((check.earned / check.weight) * 100);
  const color =
    check.status === 'pass' ? 'var(--mint)' : check.status === 'warn' ? 'var(--warn)' : check.status === 'fail' ? 'var(--danger)' : 'var(--muted)';
  return (
    <div className="check">
      <div className="check-head" onClick={() => setOpen((v) => !v)}>
        <span className={`check-ico ${check.status}`}>
          <CheckIcon status={check.status} />
        </span>
        <div className="check-main">
          <div className="check-title">{check.title}</div>
          <div className="check-sum">{check.summary}</div>
        </div>
        <div className="meter">
          <i style={{ width: `${pctVal}%`, background: color }} />
        </div>
        <span className="check-score">
          {check.earned}/{check.weight}
        </span>
        <ChevronDown size={14} className={`chev ${open ? 'open' : ''}`} />
      </div>
      {open && (
        <div className="check-body fade-up">
          <div className="evidence">
            {check.evidence.map((ev, i) => (
              <div className="ev-row" key={i}>
                <span className="ev-k">{ev.label}</span>
                <span className="ev-v">
                  {ev.value}
                  {ev.hint && <div className="ev-hint">{ev.hint}</div>}
                </span>
              </div>
            ))}
          </div>
          <div className="hint" style={{ marginTop: 10 }}>
            source · {check.sourceKeys.join(' · ')}
          </div>
        </div>
      )}
    </div>
  );
}

function StatBox({ k, v, hint }: { k: string; v: string; hint?: string }) {
  return (
    <div>
      <div className="k">{k}</div>
      <div className="v">{v}</div>
      {hint && <div className="hint" style={{ marginTop: 2 }}>{hint}</div>}
    </div>
  );
}

export function AuditReport({ audit }: { audit: AuditResult }) {
  const [showAllSources, setShowAllSources] = useState(false);
  const token = audit.token;
  const verdictWord =
    audit.verdict === 'PASS'
      ? 'Cleared for this size'
      : audit.verdict === 'CAUTION'
        ? 'Proceed only with limits'
        : 'Do not sign this swap';
  const sources = showAllSources ? audit.sources : audit.sources.slice(0, 6);

  return (
    <div className="grid fade-up">
      {/* ---------------------------------------------------------- top card */}
      <div className="panel">
        <div className="panel-head">
          <div className="h3">
            <Fingerprint size={15} /> Audit receipt
          </div>
          <div className="right">
            <span className="chip">
              <Clock size={11} /> {clockTime(audit.auditedAt)} · {audit.timingMs}ms
            </span>
            <span className={`tag ${audit.confidence === 'high' ? 'mint' : audit.confidence === 'medium' ? 'warn' : 'danger'}`}>
              {audit.confidence} confidence
            </span>
          </div>
        </div>
        <div className="panel-body">
          <div className="audit-top">
            <ScoreRing score={audit.score} verdict={audit.verdict} />
            <div style={{ minWidth: 0 }}>
              <div className="token-head" style={{ marginBottom: 12 }}>
                {token.imageUrl ? (
                  <img src={token.imageUrl} alt="" />
                ) : (
                  <span className="ph">{(token.symbol || '?').slice(0, 2)}</span>
                )}
                <div style={{ minWidth: 0 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                    <span className="sym">{token.symbol || 'UNKNOWN'}</span>
                    <VerdictBadge verdict={audit.verdict} />
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 4, flexWrap: 'wrap' }}>
                    <span className="muted" style={{ fontSize: 12.5 }}>{token.name || 'Unlisted token'}</span>
                    <span className="sep" style={{ color: 'var(--muted-2)' }}>·</span>
                    <a
                      className="addr"
                      href={`https://solscan.io/token/${audit.mint}`}
                      target="_blank"
                      rel="noreferrer"
                      onClick={(e) => e.stopPropagation()}
                    >
                      {shortAddr(audit.mint, 6, 6)} <ExternalLink size={10} />
                    </a>
                  </div>
                </div>
              </div>

              <div className="verdict-line">
                <span className="verdict-copy">
                  <b style={{ color: audit.verdict === 'PASS' ? 'var(--mint)' : audit.verdict === 'CAUTION' ? 'var(--warn)' : 'var(--danger)' }}>
                    {verdictWord}
                  </b>{' '}
                  — {audit.checks.length} weighted checks, {audit.sources.filter((s) => s.status === 'ok').length}/{audit.sources.length} sources live.
                </span>
              </div>

              <div className="kv" style={{ marginTop: 14 }}>
                <StatBox k="Price" v={price(audit.stats.cgPriceUsd)} hint="CoinGecko onchain" />
                <StatBox k="Liquidity" v={usd(audit.stats.liquidityUsd)} hint={`${audit.stats.poolCount} pools`} />
                <StatBox k="Top-10 hold" v={audit.holders.top10Pct !== null ? `${audit.holders.top10Pct.toFixed(1)}%` : '—'} hint="excl. pools" />
                <StatBox k="Impact" v={audit.execution?.priceImpactPct !== null && audit.execution?.priceImpactPct !== undefined ? `${audit.execution.priceImpactPct.toFixed(2)}%` : '—'} hint={`@ ${audit.execution?.amountSol ?? '—'} SOL`} />
              </div>
            </div>
          </div>

          {audit.hardBlocks.length > 0 && (
            <div className="alert" style={{ marginTop: 16 }}>
              <ShieldX />
              <div>
                {audit.hardBlocks.map((b, i) => (
                  <div key={i}>
                    <b>Hard block:</b> {b}
                  </div>
                ))}
              </div>
            </div>
          )}

          {audit.advisories.length > 0 && (
            <div className="alert warn" style={{ marginTop: 10 }}>
              <ShieldAlert />
              <div>
                {audit.advisories.map((a, i) => (
                  <div key={i}>{a}</div>
                ))}
              </div>
            </div>
          )}
        </div>
        <div className="panel-foot">
          <span className="mono-sm">receipt {audit.id}</span>
          <span style={{ marginLeft: 'auto' }}>
            <Attribution compact />
          </span>
        </div>
      </div>

      {/* ---------------------------------------------------------- checks + side */}
      <div className="split" style={{ alignItems: 'start' }}>
        <div className="panel">
          <div className="panel-head">
            <div className="h3">
              <ShieldCheck size={15} /> Evidence ledger
            </div>
            <div className="right">
              <span className="hint">weighted 0–100</span>
            </div>
          </div>
          <div className="panel-body" style={{ paddingTop: 14 }}>
            {audit.checks.map((c) => (
              <CheckRow key={c.id} check={c} defaultOpen={c.status === 'fail'} />
            ))}
          </div>
          <div className="panel-foot">
            <span>Weights: authorities 18 · holders 18 · liquidity 22 · trades 14 · price 16 · maturity 12</span>
          </div>
        </div>

        <div className="grid" style={{ gap: 14 }}>
          {/* execution */}
          <div className="panel">
            <div className="panel-head">
              <div className="h3">
                <Zap size={15} /> Execution preview
              </div>
              <div className="right">
                <span className="tag cyan">{audit.execution?.routeLabels.slice(0, 2).join(' → ') || 'no route'}</span>
              </div>
            </div>
            <div className="panel-body tight">
              <div className="kv" style={{ border: 'none', gridTemplateColumns: '1fr 1fr' }}>
                <StatBox k="Ticket" v={audit.execution ? `${audit.execution.amountSol} SOL` : '—'} hint={audit.execution?.amountUsd ? usd(audit.execution.amountUsd) : undefined} />
                <StatBox k="Expected out" v={audit.execution?.expectedOut ? `${compact(audit.execution.expectedOut)} ${token.symbol || ''}` : '—'} />
                <StatBox k="Effective price" v={price(audit.execution?.effectivePriceUsd)} hint="incl. impact" />
                <StatBox k="Pool price" v={price(audit.execution?.fairPriceUsd)} hint="CoinGecko onchain" />
                <StatBox
                  k="Spread vs CG"
                  v={pct(audit.execution?.spreadPct)}
                  hint={(audit.execution?.spreadPct ?? 0) > 1 ? 'you pay above pool price' : 'cross-source check'}
                />
                <StatBox
                  k="Round-trip slip"
                  v={audit.execution?.totalSlippagePct !== null && audit.execution?.totalSlippagePct !== undefined ? `${audit.execution.totalSlippagePct.toFixed(2)}%` : '—'}
                  hint={`cap ${audit.execution?.maxSlippageBps ?? 100} bps`}
                />
              </div>
              {audit.execution?.recommendedMaxUsd !== null && audit.execution?.recommendedMaxUsd !== undefined && (
                <div className="hint" style={{ marginTop: 10, lineHeight: 1.6 }}>
                  Size guide · 2% of the deepest pool = <b style={{ color: 'var(--text-2)' }}>{usd(audit.execution.recommendedMaxUsd)}</b> ({audit.execution.solUsd ? (audit.execution.recommendedMaxUsd / audit.execution.solUsd).toFixed(2) : '—'} SOL).
                </div>
              )}
            </div>
          </div>

          {/* authorities */}
          <div className="panel">
            <div className="panel-head">
              <div className="h3">
                <Layers size={15} /> On-chain contract
              </div>
              <div className="right">
                <span className="tag violet">{audit.mintAccount?.programLabel || 'unverified'}</span>
              </div>
            </div>
            <div className="panel-body tight">
              {audit.mintAccount ? (
                <>
                  <div className="ev-row" style={{ marginBottom: 7 }}>
                    <span className="ev-k">Mint authority</span>
                    <span className="ev-v" style={{ color: audit.mintAccount.mintAuthority ? 'var(--warn)' : 'var(--mint)' }}>
                      {audit.mintAccount.mintAuthority ? `${shortAddr(audit.mintAccount.mintAuthority, 8, 6)} · live` : 'revoked'}
                    </span>
                  </div>
                  <div className="ev-row" style={{ marginBottom: 7 }}>
                    <span className="ev-k">Freeze authority</span>
                    <span className="ev-v" style={{ color: audit.mintAccount.freezeAuthority ? 'var(--danger)' : 'var(--mint)' }}>
                      {audit.mintAccount.freezeAuthority ? `${shortAddr(audit.mintAccount.freezeAuthority, 8, 6)} · live` : 'revoked'}
                    </span>
                  </div>
                  <div className="ev-row" style={{ marginBottom: 7 }}>
                    <span className="ev-k">Decimals / supply</span>
                    <span className="ev-v">
                      {audit.mintAccount.decimals} · {compact(audit.mintAccount.supplyUi)} {token.symbol || ''}
                    </span>
                  </div>
                  <div className="ev-row">
                    <span className="ev-k">Extensions</span>
                    <span className="ev-v">
                      {audit.mintAccount.extensions.length === 0 ? (
                        <span style={{ color: 'var(--mint)' }}>none</span>
                      ) : (
                        audit.mintAccount.extensions.map((e) => (
                          <span key={e.name} className="tag warn" style={{ marginRight: 4, marginBottom: 4 }} title={e.note}>
                            {e.name}
                          </span>
                        ))
                      )}
                    </span>
                  </div>
                </>
              ) : (
                <div className="hint">Solana RPC did not return this mint. Authority risk is unverified.</div>
              )}
            </div>
          </div>

          {/* market */}
          <div className="panel">
            <div className="panel-head">
              <div className="h3">
                <Waves size={15} /> Market depth
              </div>
              <div className="right">
                <span className="hint">{audit.stats.oldestPoolAgeHours !== null ? `oldest pool ${age(audit.stats.oldestPoolAgeHours * 60)}` : 'age n/a'}</span>
              </div>
            </div>
            <div className="panel-body tight">
              <div className="kv" style={{ border: 'none', gridTemplateColumns: '1fr 1fr' }}>
                <StatBox k="Deepest pool" v={usd(audit.stats.topPoolLiquidityUsd)} />
                <StatBox k="24h volume" v={usd(audit.stats.volume24hUsd)} />
                <StatBox k="Buys / sells" v={`${audit.stats.buys24h ?? '—'} / ${audit.stats.sells24h ?? '—'}`} />
                <StatBox k="Turnover" v={audit.stats.turnover !== null ? `${audit.stats.turnover}×` : '—'} />
                <StatBox k="FDV" v={usd(audit.stats.fdvUsd)} />
                <StatBox k="GT score" v={audit.stats.gtScore !== null ? audit.stats.gtScore.toFixed(1) : '—'} hint={audit.stats.gtVerified ? 'verified' : 'unverified'} />
              </div>
              {audit.pools.length > 0 && (
                <div style={{ marginTop: 12 }}>
                  {audit.pools.slice(0, 3).map((p) => (
                    <div key={p.address} className="ev-row" style={{ marginBottom: 6 }}>
                      <span className="ev-k">{p.dex || 'pool'}</span>
                      <span className="ev-v" style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                        <span>{usd(p.reserveUsd)}</span>
                        <span className="muted">{age(p.ageMinutes)} old</span>
                        <span className="muted">{p.name}</span>
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* ---------------------------------------------------------- sources */}
      <div className="panel">
        <div className="panel-head">
          <div className="h3">
            <Database size={15} /> Source provenance
          </div>
          <div className="right">
            <button className="copy-btn" onClick={() => setShowAllSources((v) => !v)}>
              {showAllSources ? 'show less' : `all ${audit.sources.length} calls`}
            </button>
          </div>
        </div>
        <div className="panel-body tight">
          <div className="source-list">
            {sources.map((s, i) => (
              <div className="source-row" key={`${s.name}-${i}`}>
                <span className="prov">{s.provider}</span>
                <span className="ep" title={s.endpoint}>
                  {s.name} <span style={{ opacity: 0.5 }}>· {s.endpoint}</span>
                </span>
                <span className="lat">{s.latencyMs !== undefined ? `${s.latencyMs} ms` : '—'}</span>
                <span className="st">
                  {s.status === 'ok' ? <span className="tag mint">200</span> : <span className="tag danger">error</span>}
                </span>
              </div>
            ))}
          </div>
          {!showAllSources && audit.sources.length > 6 && (
            <div className="hint" style={{ marginTop: 8 }}>
              +{audit.sources.length - 6} more calls (holder distribution, SOL price, quotes…)
            </div>
          )}
        </div>
        <div className="panel-foot">
          <Fingerprint size={11} />
          <span>audited {timeAgo(audit.auditedAt)}</span>
          <span style={{ marginLeft: 'auto' }}>
            <Attribution compact />
          </span>
        </div>
      </div>
    </div>
  );
}
