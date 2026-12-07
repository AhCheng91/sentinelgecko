import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { config } from './config.js';
import { callTool } from './tools.js';

function asText(value: unknown) {
  return [{ type: 'text' as const, text: JSON.stringify(value, null, 2) }];
}

function asError(err: unknown) {
  return {
    isError: true,
    content: [{ type: 'text' as const, text: `Error: ${err instanceof Error ? err.message : String(err)}` }],
  };
}

/** One server factory shared by the stdio MCP entry point and the HTTP transport. */
export function createMcpServer(): McpServer {
  const server = new McpServer({
    name: 'sentinelgecko',
    version: config.app.version,
    title: 'SentinelGecko — Solana pre-trade guard',
  });

  server.registerTool(
    'audit_solana_token',
    {
      title: 'Audit a Solana token before trading',
      description:
        'Full pre-trade audit of a Solana SPL token using CoinGecko onchain data, Solana RPC authority checks and a live Jupiter quote. Returns a 0–100 safety score, PASS/CAUTION/BLOCKED verdict and per-check evidence.',
      inputSchema: {
        mint: z.string().describe('Solana SPL token mint address (base58)'),
        amountSol: z.number().min(0.001).max(500).optional().describe('Ticket size in SOL for the execution check'),
        slippageBps: z.number().min(1).max(1000).optional().describe('Slippage tolerance in basis points'),
      },
    },
    async (args) => {
      try {
        return { content: asText(await callTool('audit_solana_token', args)) };
      } catch (err) {
        return asError(err);
      }
    },
  );

  server.registerTool(
    'check_swap_guard',
    {
      title: 'Pre-swap guard gate',
      description:
        'Guard gate for trading agents: audits the token and returns allowed=true/false for the requested size, with blocking reasons and a size suggestion when the ticket is too large for the pool.',
      inputSchema: {
        mint: z.string().describe('Solana SPL token mint address'),
        amountSol: z.number().min(0.001).max(500).describe('Planned swap size in SOL'),
        slippageBps: z.number().min(1).max(1000).optional().describe('Slippage tolerance in basis points'),
        maxPriceImpactPct: z.number().min(0).max(100).optional().describe('Agent ceiling on price impact'),
      },
    },
    async (args) => {
      try {
        return { content: asText(await callTool('check_swap_guard', args)) };
      } catch (err) {
        return asError(err);
      }
    },
  );

  server.registerTool(
    'scan_new_solana_pools',
    {
      title: 'Scan new Solana pools',
      description:
        'Newest Solana pools from CoinGecko onchain data with liquidity, 24h flow and a fast risk preview. Filter by minimum liquidity or minimum risk score, then audit a mint with audit_solana_token.',
      inputSchema: {
        limit: z.number().min(1).max(20).optional().describe('How many pools to return'),
        minLiquidityUsd: z.number().min(0).optional().describe('Drop pools below this reserve in USD'),
        maxRiskScore: z.number().min(0).max(100).optional().describe('Drop pools whose preview risk score is below this value'),
      },
    },
    async (args) => {
      try {
        return { content: asText(await callTool('scan_new_solana_pools', args)) };
      } catch (err) {
        return asError(err);
      }
    },
  );

  server.registerTool(
    'get_guard_policy',
    {
      title: 'Guard policy',
      description: 'Scoring weights, verdict thresholds and hard-block rules used by SentinelGecko.',
      inputSchema: {},
    },
    async () => {
      try {
        return { content: asText(await callTool('get_guard_policy', {})) };
      } catch (err) {
        return asError(err);
      }
    },
  );

  return server;
}
