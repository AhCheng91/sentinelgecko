/**
 * End-to-end smoke test of the audit engine (no HTTP server needed).
 *   npx tsx scripts/smoke.ts [mint...]
 */
import { auditToken } from '../src/engine/audit.js';
import { scanPools } from '../src/engine/pools.js';

const DEFAULTS = [
  // Wrapped SOL
  'So11111111111111111111111111111111111111112',
  // BONK
  'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263',
  // PYUSD (Token-2022 with permanent delegate + transfer fee)
  '2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo',
];

async function main() {
  const mints = process.argv.slice(2).length ? process.argv.slice(2) : DEFAULTS;

  const scan = await scanPools('new', 5);
  console.log(`\n=== NEW POOLS (${scan.total}) — ${scan.attribution}`);
  for (const p of scan.pools) {
    console.log(
      `  ${p.baseToken.symbol?.padEnd(10)} liq=$${Math.round(p.reserveUsd ?? 0).toLocaleString()} ` +
        `age=${p.ageMinutes}m risk=${p.riskScore}/${p.riskLevel} tags=${p.tags.join(',')} mint=${p.baseToken.address}`,
    );
  }

  for (const mint of mints) {
    const t0 = Date.now();
    try {
      const a = await auditToken(mint, { amountSol: 1, slippageBps: 100, fresh: true });
      console.log(`\n=== ${a.token.symbol || a.mint} — ${a.verdict} ${a.score}/100 (${a.confidence}) in ${Date.now() - t0}ms`);
      console.log(`  price=$${a.stats.cgPriceUsd} liq=$${a.stats.liquidityUsd} pools=${a.stats.poolCount} top10=${a.holders.top10Pct}%`);
      console.log(`  mintAuth=${a.mintAccount?.mintAuthority} freezeAuth=${a.mintAccount?.freezeAuthority} program=${a.mintAccount?.programLabel}`);
      console.log(`  impact=${a.execution?.priceImpactPct}% spread=${a.execution?.spreadPct}% out=${a.execution?.expectedOut}`);
      for (const c of a.checks) console.log(`    [${c.status.padEnd(7)}] ${c.title.padEnd(28)} ${c.earned}/${c.weight} — ${c.summary}`);
      if (a.hardBlocks.length) console.log(`  HARD BLOCKS: ${a.hardBlocks.join(' | ')}`);
      if (a.advisories.length) console.log(`  advisories: ${a.advisories.join(' | ')}`);
      console.log(`  sources: ${a.sources.map((s) => `${s.provider}:${s.status}`).join(', ')}`);
    } catch (err) {
      console.log(`\n=== ${mint} FAILED: ${err instanceof Error ? err.message : err}`);
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
