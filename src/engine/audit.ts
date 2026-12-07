import { randomBytes } from 'node:crypto';
import { config } from '../config.js';
import { TtlCache } from '../lib/cache.js';
import { coingecko, computeHolderStats, type CgTokenInfo } from '../services/coingecko.js';
import { getMintAccount } from '../services/solana.js';
import { getQuote, getSolUsdFromJupiter, quoteSolToUsdc } from '../services/jupiter.js';
import { scoreToken } from './scoring.js';
import { computeStats } from './scoring.js';
import {
  AuditResult,
  ExecutionPreview,
  HolderStats,
  MintAccount,
  PoolSnapshot,
  SourceRef,
  SwapQuote,
  TokenMeta,
} from '../types.js';

export class AuditError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.name = 'AuditError';
    this.status = status;
  }
}

const MINT_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const cache = new TtlCache<AuditResult>(200);

export interface AuditOptions {
  amountSol?: number;
  slippageBps?: number;
  /** Skip the in-memory cache (used by the live demo refresh button). */
  fresh?: boolean;
}

function emptyHolderStats(): HolderStats {
  return { top10Pct: null, top1Pct: null, top1Address: null, excluded: [], count: 0, updatedAt: null };
}

function solUsdFromPrice(price: { usd: number } | null): number | null {
  return price?.usd ?? null;
}

function buildExecution(args: {
  amountSol: number;
  solUsd: number | null;
  cgPrice: number | null;
  refPrice: number | null;
  quote: SwapQuote | null;
  expectedOut: number | null;
  topPoolLiquidity: number | null;
  slippageBps: number;
  isSol: boolean;
}): ExecutionPreview {
  const amountUsd = args.solUsd !== null ? args.amountSol * args.solUsd : null;
  const effectivePrice = args.isSol
    ? args.refPrice ?? args.solUsd
    : amountUsd !== null && args.expectedOut && args.expectedOut > 0
      ? amountUsd / args.expectedOut
      : null;
  const spreadPct =
    args.cgPrice && args.refPrice && args.cgPrice > 0 ? ((args.refPrice - args.cgPrice) / args.cgPrice) * 100 : null;
  const totalSlippagePct =
    args.cgPrice && effectivePrice ? ((args.cgPrice - effectivePrice) / args.cgPrice) * 100 : null;
  return {
    amountSol: args.amountSol,
    amountUsd,
    solUsd: args.solUsd,
    expectedOut: args.expectedOut,
    effectivePriceUsd: effectivePrice,
    fairPriceUsd: args.cgPrice,
    spreadPct,
    priceImpactPct: args.isSol ? 0 : args.quote?.priceImpactPct ?? null,
    totalSlippagePct,
    routeLabels: args.quote?.routeLabels ?? (args.isSol ? ['SOL (numeraire)'] : []),
    recommendedMaxUsd: args.topPoolLiquidity !== null ? Math.round(args.topPoolLiquidity * 0.02 * 100) / 100 : null,
    maxSlippageBps: args.slippageBps,
  };
}

export async function auditToken(mint: string, opts: AuditOptions = {}): Promise<AuditResult> {
  const started = performance.now();
  if (!MINT_RE.test(mint)) {
    throw new AuditError('That is not a valid Solana mint address (base58, 32–44 characters).', 400);
  }
  const amountSol = Math.min(Math.max(opts.amountSol ?? config.limits.defaultAmountSol, 0.001), config.limits.maxAmountSol);
  const slippageBps = Math.min(Math.max(opts.slippageBps ?? config.limits.defaultSlippageBps, 1), config.limits.maxSlippageBps);
  const cacheKey = `${mint}:${amountSol}:${slippageBps}`;
  if (!opts.fresh) {
    const hit = cache.get(cacheKey);
    if (hit) return hit;
  }

  const isSol = mint === config.jupiter.solMint;
  const sources: SourceRef[] = [];

  const [infoRes, holdersRes, poolsRes, priceRes, mintRes] = await Promise.all([
    coingecko.tokenInfo(mint),
    coingecko.topHolders(mint),
    coingecko.tokenPools(mint),
    coingecko.tokenPrice(mint),
    getMintAccount(mint),
  ]);
  sources.push(infoRes.source, holdersRes.source, poolsRes.source, priceRes.source, mintRes.source);

  if (!infoRes.ok && !mintRes.ok) {
    throw new AuditError(
      'This mint could not be found on Solana or indexed by CoinGecko. Double-check the address and that it is an SPL token mint.',
      404,
    );
  }

  const tokenInfo: CgTokenInfo | null = infoRes.ok ? infoRes.data : null;
  const mintAccount: MintAccount | null = mintRes.ok ? mintRes.data : null;
  const pools: PoolSnapshot[] = poolsRes.ok ? poolsRes.data.pools : [];
  const decimals = mintAccount?.decimals ?? tokenInfo?.meta.decimals ?? (isSol ? 9 : null);
  const cgPrice = priceRes.ok ? priceRes.data.usd : null;

  const holderStats = holdersRes.ok
    ? computeHolderStats(holdersRes.data.holders, tokenInfo?.top10Pct ?? null, {
        poolAddresses: pools.map((p) => p.address),
        updatedAt: holdersRes.data.updatedAt,
      })
    : {
        ...emptyHolderStats(),
        top10Pct: tokenInfo?.top10Pct ?? null,
      };

  let solUsd: number | null = null;
  const solPriceRes = await coingecko.solPrice();
  sources.push(solPriceRes.source);
  if (solPriceRes.ok) solUsd = solUsdFromPrice(solPriceRes.data);
  else {
    const fallback = await getSolUsdFromJupiter();
    sources.push(fallback.source);
    if (fallback.ok) solUsd = fallback.data;
  }

  // ---- Jupiter: reference price + executable quote for the requested size
  let quote: SwapQuote | null = null;
  let referenceQuote: SwapQuote | null = null;
  let refPrice: number | null = null;
  let expectedOut: number | null = null;

  if (decimals !== null) {
    if (isSol) {
      const ref = await quoteSolToUsdc(0.01, 50);
      sources.push(ref.source);
      if (ref.ok) {
        referenceQuote = ref.data;
        refPrice = ref.data.outUi / 0.01;
      }
      expectedOut = amountSol;
    } else {
      const refSize = 0.01;
      const [ref, sized] = await Promise.all([getQuote(mint, refSize, decimals, 50), getQuote(mint, amountSol, decimals, slippageBps)]);
      sources.push(ref.source, sized.source);
      if (ref.ok) {
        referenceQuote = ref.data;
        refPrice = solUsd !== null ? (refSize * solUsd) / ref.data.outUi : null;
      }
      if (sized.ok) {
        quote = sized.data;
        expectedOut = sized.data.outUi;
      }
    }
  }

  const stats = computeStats(pools, cgPrice, priceRes.ok ? priceRes.data.updatedAt : null, {
    score: tokenInfo?.gtScore ?? null,
    verified: tokenInfo?.gtVerified ?? false,
  });
  const execution = buildExecution({
    amountSol,
    solUsd,
    cgPrice,
    refPrice,
    quote,
    expectedOut,
    topPoolLiquidity: stats.topPoolLiquidityUsd,
    slippageBps,
    isSol,
  });

  const scored = scoreToken({
    amountSol,
    tokenInfo,
    holders: holderStats,
    mintAccount,
    pools,
    stats,
    quote,
    referenceQuote,
    refPriceUsd: refPrice,
    execution,
    sourceOk: {
      coingecko: infoRes.ok,
      solana: mintRes.ok,
      jupiter: Boolean(quote || referenceQuote),
    },
  });

  const meta: TokenMeta = tokenInfo?.meta ?? {
    address: mint,
    name: null,
    symbol: null,
    decimals,
    imageUrl: null,
    description: null,
    coingeckoCoinId: null,
    websites: [],
    twitter: null,
    telegram: null,
    discord: null,
  };

  const result: AuditResult = {
    id: `aud_${randomBytes(6).toString('hex')}`,
    mint,
    network: 'solana',
    verdict: scored.verdict,
    score: scored.score,
    confidence: scored.confidence,
    token: meta,
    stats,
    holders: holderStats,
    mintAccount,
    pools,
    execution,
    checks: scored.checks,
    hardBlocks: scored.hardBlocks,
    advisories: scored.advisories,
    sources,
    dataAttribution: config.coingecko.attribution,
    timingMs: Math.round(performance.now() - started),
    auditedAt: new Date().toISOString(),
  };

  cache.set(cacheKey, result, config.limits.auditCacheMs);
  return result;
}
