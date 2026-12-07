/**
 * Shared types for SentinelGecko.
 * Every market figure in these structures comes from a live API response —
 * nothing here is seeded, mocked or estimated.
 */

export type Provider = 'CoinGecko' | 'Solana RPC' | 'Jupiter';

export type SourceStatus = 'ok' | 'error';

export interface SourceRef {
  provider: Provider;
  /** Human readable name of the call, e.g. "Token info" */
  name: string;
  /** Path (without the API key) that produced the data. */
  endpoint: string;
  status: SourceStatus;
  fetchedAt: string; // ISO
  latencyMs?: number;
  error?: string;
}

export type Verdict = 'PASS' | 'CAUTION' | 'BLOCKED';
export type CheckStatus = 'pass' | 'warn' | 'fail' | 'unknown';

export interface EvidenceItem {
  label: string;
  value: string;
  hint?: string;
}

export interface Check {
  id: string;
  title: string;
  /** Weight in the 0–100 score. */
  weight: number;
  /** Points actually awarded. */
  earned: number;
  status: CheckStatus;
  summary: string;
  evidence: EvidenceItem[];
  /** Which source keys back this check. */
  sourceKeys: string[];
}

export interface TokenMeta {
  address: string;
  name: string | null;
  symbol: string | null;
  decimals: number | null;
  imageUrl: string | null;
  description: string | null;
  coingeckoCoinId: string | null;
  websites: string[];
  twitter: string | null;
  telegram: string | null;
  discord: string | null;
}

export interface Holder {
  rank: number;
  address: string;
  label: string | null;
  amount: string;
  percentage: number;
  valueUsd: number | null;
}

export interface HolderStats {
  /** Sum of the top-10 percentages after removing protocol / pool wallets. */
  top10Pct: number | null;
  top1Pct: number | null;
  top1Address: string | null;
  excluded: { address: string; label: string | null; percentage: number }[];
  count: number;
  updatedAt: string | null;
}

export interface PoolSnapshot {
  address: string;
  name: string;
  dex: string | null;
  createdAt: string;
  ageMinutes: number;
  priceUsd: number | null;
  reserveUsd: number | null;
  fdvUsd: number | null;
  volume24hUsd: number | null;
  buys24h: number;
  sells24h: number;
  uniqueTraders24h: number;
  priceChange24hPct: number | null;
  baseTokenAddress: string | null;
  quoteTokenSymbol: string | null;
}

export interface MintAccount {
  address: string;
  program: string;
  programLabel: 'SPL Token' | 'Token-2022' | 'Unknown';
  decimals: number;
  supply: string;
  supplyUi: number;
  mintAuthority: string | null;
  freezeAuthority: string | null;
  isInitialized: boolean;
  extensions: { name: string; note?: string }[];
  slot: number | null;
}

export interface SwapQuote {
  amountInLamports: string;
  amountInSol: number;
  outAmount: string;
  outUi: number;
  pricePerTokenUsd: number | null;
  priceImpactPct: number;
  slippageBps: number;
  routeLabels: string[];
  routeHops: number;
  contextSlot: string | null;
  endpoint: string;
}

export interface ExecutionPreview {
  amountSol: number;
  amountUsd: number | null;
  solUsd: number | null;
  expectedOut: number | null;
  effectivePriceUsd: number | null;
  fairPriceUsd: number | null;
  spreadPct: number | null;
  priceImpactPct: number | null;
  totalSlippagePct: number | null;
  routeLabels: string[];
  recommendedMaxUsd: number | null;
  maxSlippageBps: number;
}

export interface AuditStats {
  liquidityUsd: number | null;
  topPoolLiquidityUsd: number | null;
  poolCount: number;
  volume24hUsd: number | null;
  buys24h: number | null;
  sells24h: number | null;
  uniqueTraders24h: number | null;
  fdvUsd: number | null;
  turnover: number | null;
  oldestPoolAgeHours: number | null;
  cgPriceUsd: number | null;
  cgPriceUpdatedAt: string | null;
  gtScore: number | null;
  gtVerified: boolean;
}

export interface AuditResult {
  id: string;
  mint: string;
  network: 'solana';
  verdict: Verdict;
  score: number;
  confidence: 'high' | 'medium' | 'low';
  token: TokenMeta;
  stats: AuditStats;
  holders: HolderStats;
  mintAccount: MintAccount | null;
  pools: PoolSnapshot[];
  execution: ExecutionPreview | null;
  checks: Check[];
  hardBlocks: string[];
  advisories: string[];
  sources: SourceRef[];
  dataAttribution: string;
  timingMs: number;
  auditedAt: string;
}

export interface PoolScanItem {
  address: string;
  name: string;
  baseToken: {
    address: string;
    symbol: string | null;
    name: string | null;
    imageUrl: string | null;
    coingeckoCoinId: string | null;
  };
  quoteSymbol: string | null;
  dex: string | null;
  createdAt: string;
  ageMinutes: number;
  priceUsd: number | null;
  reserveUsd: number | null;
  fdvUsd: number | null;
  volume24hUsd: number | null;
  buys24h: number;
  sells24h: number;
  uniqueTraders24h: number;
  priceChange24hPct: number | null;
  /** Cheap heuristic computed from pool aggregates only (no extra calls). */
  riskScore: number;
  riskLevel: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  tags: string[];
}

export interface PoolScanResponse {
  source: 'new_pools' | 'megafilter';
  pools: PoolScanItem[];
  scannedAt: string;
  total: number;
  attribution: string;
}
