import { config } from './config.js';
import { auditToken, AuditError } from './engine/audit.js';
import { scanPools } from './engine/pools.js';
import type { AuditResult } from './types.js';

export const GUARD_POLICY = {
  verdicts: {
    PASS: 'score ≥ 80 with no hard block — safe to proceed at the tested size',
    CAUTION: 'score 55–79 or an unverified source — proceed only with reduced size and slippage limits',
    BLOCKED: 'score < 55 or any hard block — do not sign the swap',
  },
  weights: {
    authorities: 18,
    holders: 18,
    liquidity: 22,
    trades: 14,
    priceIntegrity: 16,
    maturity: 12,
  },
  hardBlocks: [
    'freeze + mint authority both live on a pool with under $250k liquidity',
    'Token-2022 default account state frozen (honeypot)',
    'liquidity below $3,000',
    'round-trip price impact above 8% at the requested size',
    'Jupiter executable price more than 15% away from the CoinGecko pool price',
    'top-10 wallets above 60% of supply',
  ],
  dataSources: ['CoinGecko API (onchain)', 'Solana JSON-RPC (getAccountInfo)', 'Jupiter Quote API'],
  attribution: config.coingecko.attribution,
} as const;

export interface ToolDef {
  name: string;
  title: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

export const TOOLS: ToolDef[] = [
  {
    name: 'audit_solana_token',
    title: 'Audit a Solana token before trading',
    description:
      'Runs a full pre-trade audit of a Solana SPL token: CoinGecko onchain token info, GT score, holder distribution, pools and liquidity, plus Solana RPC mint/freeze authority checks and a Jupiter executable quote. Returns a 0–100 safety score, a PASS / CAUTION / BLOCKED verdict and per-check evidence.',
    inputSchema: {
      type: 'object',
      properties: {
        mint: { type: 'string', description: 'Solana SPL token mint address (base58)' },
        amountSol: { type: 'number', description: 'Ticket size in SOL used for the execution check', default: 1, minimum: 0.001, maximum: 500 },
        slippageBps: { type: 'number', description: 'Slippage tolerance in basis points', default: 100, minimum: 1, maximum: 1000 },
      },
      required: ['mint'],
    },
  },
  {
    name: 'check_swap_guard',
    title: 'Pre-swap guard gate',
    description:
      'Guard gate for trading agents: audits the token and answers whether the swap should be allowed at the requested size. Returns allowed=true/false, the verdict, blocking reasons, and a size suggestion when the ticket is too large for the pool.',
    inputSchema: {
      type: 'object',
      properties: {
        mint: { type: 'string', description: 'Solana SPL token mint address' },
        amountSol: { type: 'number', description: 'Planned swap size in SOL', default: 1, minimum: 0.001, maximum: 500 },
        slippageBps: { type: 'number', description: 'Slippage tolerance in basis points', default: 100, minimum: 1, maximum: 1000 },
        maxPriceImpactPct: { type: 'number', description: 'Agent-side ceiling on price impact; the guard blocks above it', default: 3 },
      },
      required: ['mint', 'amountSol'],
    },
  },
  {
    name: 'scan_new_solana_pools',
    title: 'Scan new Solana pools',
    description:
      'Lists the newest Solana pools from CoinGecko onchain data with liquidity, 24h trades and a fast risk preview, optionally filtered by minimum liquidity and maximum risk score. Use it to pick candidates, then audit the mint with audit_solana_token.',
    inputSchema: {
      type: 'object',
      properties: {
        limit: { type: 'number', description: 'How many pools to return (1–20)', default: 10, minimum: 1, maximum: 20 },
        minLiquidityUsd: { type: 'number', description: 'Drop pools below this reserve', default: 0 },
        maxRiskScore: { type: 'number', description: 'Drop pools whose preview risk score is below this value (0–100)', default: 0 },
      },
    },
  },
  {
    name: 'get_guard_policy',
    title: 'Guard policy',
    description: 'Returns the scoring weights, verdict thresholds and hard-block rules SentinelGecko applies, so an agent can log or display why a swap was refused.',
    inputSchema: { type: 'object', properties: {} },
  },
];

/** Compact, agent-friendly projection of a full audit. */
function toAgentReport(audit: AuditResult) {
  return {
    mint: audit.mint,
    token: { name: audit.token.name, symbol: audit.token.symbol, coingeckoCoinId: audit.token.coingeckoCoinId },
    verdict: audit.verdict,
    score: audit.score,
    confidence: audit.confidence,
    hardBlocks: audit.hardBlocks,
    advisories: audit.advisories,
    checks: audit.checks.map((c) => ({
      id: c.id,
      status: c.status,
      earned: `${c.earned}/${c.weight}`,
      summary: c.summary,
      evidence: c.evidence,
      sources: c.sourceKeys,
    })),
    market: {
      priceUsd: audit.stats.cgPriceUsd,
      liquidityUsd: audit.stats.liquidityUsd,
      deepestPoolUsd: audit.stats.topPoolLiquidityUsd,
      volume24hUsd: audit.stats.volume24hUsd,
      poolCount: audit.stats.poolCount,
      fdvUsd: audit.stats.fdvUsd,
      top10HolderPct: audit.holders.top10Pct,
    },
    authorities: audit.mintAccount
      ? {
          program: audit.mintAccount.programLabel,
          mintAuthority: audit.mintAccount.mintAuthority,
          freezeAuthority: audit.mintAccount.freezeAuthority,
          extensions: audit.mintAccount.extensions,
        }
      : null,
    execution: audit.execution,
    sources: audit.sources.map((s) => ({ provider: s.provider, name: s.name, status: s.status, fetchedAt: s.fetchedAt, latencyMs: s.latencyMs })),
    timingMs: audit.timingMs,
    auditedAt: audit.auditedAt,
    attribution: audit.dataAttribution,
  };
}

export async function callTool(name: string, rawArgs: unknown): Promise<unknown> {
  const args = (rawArgs && typeof rawArgs === 'object' ? rawArgs : {}) as Record<string, unknown>;

  switch (name) {
    case 'audit_solana_token': {
      const mint = String(args.mint || '').trim();
      if (!mint) throw new AuditError('`mint` is required', 400);
      const audit = await auditToken(mint, {
        amountSol: args.amountSol !== undefined ? Number(args.amountSol) : undefined,
        slippageBps: args.slippageBps !== undefined ? Number(args.slippageBps) : undefined,
      });
      return toAgentReport(audit);
    }

    case 'check_swap_guard': {
      const mint = String(args.mint || '').trim();
      if (!mint) throw new AuditError('`mint` is required', 400);
      const amountSol = Number(args.amountSol ?? 1);
      const maxImpact = Number(args.maxPriceImpactPct ?? 3);
      const audit = await auditToken(mint, {
        amountSol,
        slippageBps: args.slippageBps !== undefined ? Number(args.slippageBps) : undefined,
        fresh: true,
      });
      const impact = audit.execution?.priceImpactPct ?? null;
      const impactBlock = impact !== null && impact > maxImpact;
      const allowed = audit.verdict !== 'BLOCKED' && !impactBlock;
      const reasons = [...audit.hardBlocks];
      if (impactBlock && impact !== null) {
        reasons.push(`Price impact ${impact.toFixed(2)}% exceeds the agent ceiling of ${maxImpact}%.`);
      }
      if (audit.verdict === 'CAUTION') reasons.push('Audit returned CAUTION — proceed only with reduced size.');
      const solUsd = audit.execution?.solUsd ?? null;
      const maxSuggestedSol =
        audit.stats.topPoolLiquidityUsd !== null && solUsd
          ? Math.round(((audit.stats.topPoolLiquidityUsd * 0.02) / solUsd) * 1000) / 1000
          : null;
      return {
        mint,
        allowed,
        verdict: audit.verdict,
        score: audit.score,
        amountSol,
        priceImpactPct: impact,
        maxSuggestedSol,
        reasons,
        advisories: audit.advisories,
        receiptId: audit.id,
        auditedAt: audit.auditedAt,
        attribution: audit.dataAttribution,
      };
    }

    case 'scan_new_solana_pools': {
      const limit = Math.min(Math.max(Number(args.limit ?? 10), 1), 20);
      const minLiquidityUsd = Number(args.minLiquidityUsd ?? 0);
      const maxRiskScore = Number(args.maxRiskScore ?? 0);
      const scan = await scanPools('new', 20);
      const pools = scan.pools
        .filter((p) => (p.reserveUsd ?? 0) >= minLiquidityUsd && p.riskScore >= maxRiskScore)
        .slice(0, limit);
      return {
        scannedAt: scan.scannedAt,
        count: pools.length,
        pools: pools.map((p) => ({
          pool: p.address,
          name: p.name,
          mint: p.baseToken.address,
          dex: p.dex,
          ageMinutes: p.ageMinutes,
          priceUsd: p.priceUsd,
          liquidityUsd: p.reserveUsd,
          volume24hUsd: p.volume24hUsd,
          buys24h: p.buys24h,
          sells24h: p.sells24h,
          uniqueTraders24h: p.uniqueTraders24h,
          riskScore: p.riskScore,
          riskLevel: p.riskLevel,
          tags: p.tags,
        })),
        next: 'Call audit_solana_token with a pool mint before trading it.',
        attribution: scan.attribution,
      };
    }

    case 'get_guard_policy':
      return GUARD_POLICY;

    default:
      throw new AuditError(`Unknown tool: ${name}`, 404);
  }
}
