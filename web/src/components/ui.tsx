import { useState, type ReactNode } from 'react';
import { Check, Copy, ShieldAlert, ShieldCheck, ShieldX, AlertTriangle, Info } from 'lucide-react';
import type { Verdict, CheckStatus } from '../../../src/types';

export function CopyButton({ value, label = 'copy' }: { value: string; label?: string }) {
  const [done, setDone] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setDone(true);
      setTimeout(() => setDone(false), 1400);
    } catch {
      setDone(false);
    }
  };
  return (
    <button className={`copy-btn ${done ? 'done' : ''}`} onClick={copy} type="button">
      {done ? <Check size={11} /> : <Copy size={11} />}
      {done ? 'copied' : label}
    </button>
  );
}

export function Attribution({ compact = false }: { compact?: boolean }) {
  return (
    <span className="attr">
      <svg className="gecko" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M12 2.5 20 5.4v6.2c0 4.6-3.2 8.1-8 10-4.8-1.9-8-5.4-8-10V5.4z" stroke="currentColor" strokeWidth="1.4" />
        <circle cx="9.4" cy="9.4" r="1.1" fill="currentColor" />
        <circle cx="14.6" cy="9.4" r="1.1" fill="currentColor" />
        <path d="M8.8 14.2c1 .9 2.1 1.3 3.2 1.3s2.2-.4 3.2-1.3" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
      </svg>
      {compact ? 'Data by Coingecko API' : 'Market, pool and holder data by Coingecko API'}
    </span>
  );
}

const verdictIcon: Record<Verdict, ReactNode> = {
  PASS: <ShieldCheck size={14} />,
  CAUTION: <ShieldAlert size={14} />,
  BLOCKED: <ShieldX size={14} />,
};

export function VerdictBadge({ verdict, size = 'md' }: { verdict: Verdict; size?: 'md' | 'sm' }) {
  return (
    <span className={`verdict ${verdict.toLowerCase()}`} style={size === 'sm' ? { height: 24, fontSize: 9.5, padding: '0 9px' } : undefined}>
      {verdictIcon[verdict]}
      {verdict}
    </span>
  );
}

const ringColor: Record<Verdict, [string, string]> = {
  PASS: ['#7bffc9', '#22c58c'],
  CAUTION: ['#ffd98a', '#e09a2a'],
  BLOCKED: ['#ff8a92', '#d63a4a'],
};

export function ScoreRing({ score, verdict, size = 168 }: { score: number; verdict: Verdict; size?: number }) {
  const stroke = 9;
  const r = (size - stroke) / 2 - 4;
  const c = 2 * Math.PI * r;
  const pctVal = Math.max(0, Math.min(100, score)) / 100;
  const [from, to] = ringColor[verdict];
  const id = `ring-${verdict}`;
  return (
    <div className="ring-wrap" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} style={{ transform: 'rotate(-90deg)' }}>
        <defs>
          <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor={from} />
            <stop offset="100%" stopColor={to} />
          </linearGradient>
          <filter id={`${id}-glow`} x="-30%" y="-30%" width="160%" height="160%">
            <feGaussianBlur stdDeviation="4" result="b" />
            <feMerge>
              <feMergeNode in="b" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="rgba(255,255,255,0.06)" strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={`url(#${id})`}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - pctVal)}
          filter={`url(#${id}-glow)`}
          style={{ transition: 'stroke-dashoffset 0.9s cubic-bezier(0.2, 0.8, 0.2, 1)' }}
        />
        <circle cx={size / 2} cy={size / 2} r={r - 12} fill="none" stroke="rgba(140,255,205,0.06)" strokeWidth="1" strokeDasharray="2 6" />
      </svg>
      <div className="ring-label">
        <div className="ring-score" style={{ color: from }}>
          {score}
        </div>
        <div className="ring-of">/ 100</div>
      </div>
    </div>
  );
}

export function RiskBar({ score, level }: { score: number; level: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL' }) {
  const on = Math.max(1, Math.round(score / 10));
  const cls = level === 'LOW' ? 'on-low' : level === 'MEDIUM' ? 'on-med' : level === 'HIGH' ? 'on-high' : 'on-crit';
  const color = level === 'LOW' ? 'var(--mint)' : level === 'MEDIUM' ? 'var(--warn)' : level === 'HIGH' ? 'var(--danger-2)' : 'var(--danger)';
  return (
    <div className="riskbar" title={`preview risk score ${score}/100`}>
      <div className="bars">
        {Array.from({ length: 10 }).map((_, i) => (
          <span key={i} className={`bar ${i < on ? cls : ''}`} />
        ))}
      </div>
      <span className="val" style={{ color }}>
        {score}
      </span>
    </div>
  );
}

export function CheckIcon({ status }: { status: CheckStatus }) {
  if (status === 'pass') return <Check size={13} />;
  if (status === 'warn') return <AlertTriangle size={13} />;
  if (status === 'fail') return <ShieldX size={13} />;
  return <Info size={13} />;
}

export function Spinner() {
  return <span className="spinner" aria-label="loading" />;
}

export function Skeleton({ w = '100%', h = 12, style }: { w?: string | number; h?: number; style?: React.CSSProperties }) {
  return <span className="skeleton" style={{ display: 'inline-block', width: w, height: h, ...style }} />;
}

export function Tags({ tags }: { tags: string[] }) {
  const tone = (t: string) =>
    ['THIN', 'WASH-RISK', 'DUMPING', 'NO-TRADES', 'SELL-HEAVY', 'SPOOFED-NAME'].includes(t)
      ? 'danger'
      : ['SHALLOW', 'FRESH', 'NEW'].includes(t)
        ? 'warn'
        : 'mint';
  return (
    <>
      {tags.map((t) => (
        <span key={t} className={`tag ${tone(t)}`}>
          {t.replace('-', ' ')}
        </span>
      ))}
    </>
  );
}
