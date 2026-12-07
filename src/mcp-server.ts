#!/usr/bin/env node
/**
 * SentinelGecko MCP server (stdio transport).
 *
 *   claude mcp add sentinelgecko -- npx tsx src/mcp-server.ts
 *
 * Exposes: audit_solana_token, check_swap_guard, scan_new_solana_pools, get_guard_policy
 */
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { createMcpServer } from './mcp-bridge.js';

async function main() {
  const server = createMcpServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
  // Logs go to stderr so they never corrupt the JSON-RPC stream on stdout.
  console.error('[sentinelgecko] MCP server ready on stdio');
}

main().catch((err) => {
  console.error('[sentinelgecko] fatal:', err);
  process.exit(1);
});
