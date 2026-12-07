import express, { type NextFunction, type Request, type Response } from 'express';
import cors from 'cors';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { PublicKey, Transaction, TransactionInstruction } from '@solana/web3.js';
import { config, hasCoinGeckoKey } from './config.js';
import { TtlCache } from './lib/cache.js';
import { auditToken, AuditError } from './engine/audit.js';
import { scanPools } from './engine/pools.js';
import { callTool, TOOLS, GUARD_POLICY } from './tools.js';
import { createMcpServer } from './mcp-bridge.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { getLatestBlockhash } from './services/solana.js';
import { coingecko } from './services/coingecko.js';
import type { PoolScanResponse } from './types.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');

const app = express();
app.disable('x-powered-by');
app.use(cors());
app.use(express.json({ limit: '200kb' }));

const poolCache = new TtlCache<PoolScanResponse>(20);
const solCache = new TtlCache<{ usd: number; change24h: number | null; fetchedAt: string }>(5);

// ---------------------------------------------------------------------------
// Meta
// ---------------------------------------------------------------------------
app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    name: config.app.name,
    version: config.app.version,
    hasApiKey: hasCoinGeckoKey(),
    sources: {
      coingecko: { base: config.coingecko.baseUrl, network: config.coingecko.network },
      solana: { rpcHost: new URL(config.solana.rpcUrl).host },
      jupiter: { quote: new URL(config.jupiter.quoteUrl).host },
    },
    attribution: config.coingecko.attribution,
    time: new Date().toISOString(),
  });
});

app.get('/api/market/sol', async (_req, res, next) => {
  try {
    const cached = solCache.get('sol');
    if (cached) return res.json(cached);
    const price = await coingecko.solPrice();
    if (!price.ok) throw new Error(price.error);
    const payload = { usd: price.data.usd, change24h: price.data.change24h, fetchedAt: price.source.fetchedAt };
    solCache.set('sol', payload, 15_000);
    res.json({ ...payload, attribution: config.coingecko.attribution });
  } catch (err) {
    next(err);
  }
});

// ---------------------------------------------------------------------------
// Pool scanning
// ---------------------------------------------------------------------------
app.get('/api/pools', async (req, res, next) => {
  try {
    const source = req.query.source === 'megafilter' ? 'megafilter' : 'new';
    const limit = Math.min(Math.max(Number(req.query.limit || 20), 1), 20);
    const key = `${source}:${limit}`;
    const cached = poolCache.get(key);
    if (cached) return res.json({ ...cached, cached: true });
    const scan = await scanPools(source, limit);
    poolCache.set(key, scan, config.limits.poolCacheMs);
    res.json(scan);
  } catch (err) {
    next(err);
  }
});

// ---------------------------------------------------------------------------
// Audits
// ---------------------------------------------------------------------------
app.get('/api/audit/:mint', async (req, res, next) => {
  try {
    const audit = await auditToken(req.params.mint, {
      amountSol: Number(req.query.amountSol ?? config.limits.defaultAmountSol),
      slippageBps: Number(req.query.slippageBps ?? config.limits.defaultSlippageBps),
      fresh: req.query.fresh === '1',
    });
    res.json(audit);
  } catch (err) {
    next(err);
  }
});

// ---------------------------------------------------------------------------
// MCP tools over REST (used by the console's live tool test panel)
// ---------------------------------------------------------------------------
app.get('/api/tools', (_req, res) => {
  res.json({ tools: TOOLS, attribution: config.coingecko.attribution });
});

app.post('/api/tools/:name', async (req, res, next) => {
  try {
    const result = await callTool(req.params.name, req.body || {});
    res.json({ ok: true, tool: req.params.name, result });
  } catch (err) {
    next(err);
  }
});

app.get('/api/policy', (_req, res) => {
  res.json(GUARD_POLICY);
});

// ---------------------------------------------------------------------------
// MCP over Streamable HTTP (stateless): POST /mcp
// ---------------------------------------------------------------------------
app.post('/mcp', async (req: Request, res: Response) => {
  const server = createMcpServer();
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
  res.on('close', () => {
    transport.close().catch(() => undefined);
    server.close().catch(() => undefined);
  });
  try {
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  } catch (err) {
    console.error('[mcp-http] error:', err);
    if (!res.headersSent) {
      res.status(500).json({ jsonrpc: '2.0', error: { code: -32603, message: 'Internal MCP error' }, id: null });
    }
  }
});
app.get('/mcp', (_req, res) => {
  res.status(405).json({ jsonrpc: '2.0', error: { code: -32000, message: 'Use POST for the stateless MCP endpoint' }, id: null });
});

// ---------------------------------------------------------------------------
// Solana Actions / Blink guard
// ---------------------------------------------------------------------------
const MEMO_PROGRAM_ID = new PublicKey('MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr');

function absoluteBase(req: Request): string {
  const proto = (req.headers['x-forwarded-proto'] as string) || req.protocol || 'http';
  return `${proto}://${req.get('host')}`;
}

app.get('/api/actions/guard', (req, res) => {
  const base = absoluteBase(req);
  const mint = typeof req.query.mint === 'string' ? req.query.mint : '';
  const amountSol = typeof req.query.amountSol === 'string' ? req.query.amountSol : '1';
  if (!mint) {
    return res.status(400).json({ message: 'Add ?mint=<Solana mint address> to the guard action URL.' });
  }
  const href = `${base}/api/actions/guard?mint=${encodeURIComponent(mint)}&amountSol=${encodeURIComponent(amountSol)}`;
  res.json({
    type: 'action',
    icon: `${base}/icon.svg`,
    title: 'SentinelGecko pre-trade guard',
    description:
      'Audit this Solana token with CoinGecko onchain data, Solana RPC authority checks and a live Jupiter quote. Sign the memo transaction to keep a tamper-evident audit receipt on-chain.',
    label: 'Run guard + get receipt',
    links: {
      actions: [
        {
          type: 'transaction',
          href,
          label: 'Sign audit receipt',
        },
        {
          type: 'external-link',
          href: `${base}/?mint=${encodeURIComponent(mint)}&amountSol=${encodeURIComponent(amountSol)}`,
          label: 'Open full report',
        },
      ],
    },
  });
});

app.post('/api/actions/guard', async (req, res, next) => {
  try {
    const base = absoluteBase(req);
    const mint = String(req.query.mint || req.body?.mint || '');
    const amountSol = Number(req.query.amountSol || req.body?.amountSol || 1);
    const account = String(req.body?.account || '');

    if (!account) {
      return res.status(400).json({ message: 'Missing `account` (the wallet that will sign the receipt).' });
    }
    let payer: PublicKey;
    try {
      payer = new PublicKey(account);
    } catch {
      return res.status(400).json({ message: '`account` is not a valid Solana public key.' });
    }

    const audit = await auditToken(mint, { amountSol, fresh: true });
    const summary = {
      v: 1,
      app: 'SentinelGecko',
      mint: audit.mint,
      verdict: audit.verdict,
      score: audit.score,
      amountSol,
      impactPct: audit.execution?.priceImpactPct ?? null,
      auditedAt: audit.auditedAt,
      receipt: audit.id,
    };

    const blockhash = await getLatestBlockhash();
    if (!blockhash.ok) {
      return res.status(502).json({ message: `Solana RPC unavailable: ${blockhash.error}` });
    }

    const tx = new Transaction({ feePayer: payer, recentBlockhash: blockhash.data });
    tx.add(
      new TransactionInstruction({
        programId: MEMO_PROGRAM_ID,
        keys: [],
        data: Buffer.from(`SentinelGecko ${JSON.stringify(summary)}`, 'utf8'),
      }),
    );
    const serialized = tx.serialize({ requireAllSignatures: false, verifySignatures: false }).toString('base64');

    const headline =
      audit.verdict === 'BLOCKED'
        ? `BLOCKED — ${audit.hardBlocks[0] || audit.advisories[0] || 'risk score below the safety floor'}. The receipt records the refusal; do not swap.`
        : audit.verdict === 'CAUTION'
          ? `CAUTION — score ${audit.score}/100. Sign to store the receipt; reduce size or slippage before swapping.`
          : `PASS — score ${audit.score}/100. Sign to store the audit receipt, then swap with a ${amountSol} SOL ticket.`;

    res.json({
      type: 'transaction',
      transaction: serialized,
      message: headline,
      description: `SentinelGecko audit · ${audit.verdict} · score ${audit.score}/100 · ${config.coingecko.attribution}`,
      links: {
        next: {
          type: 'post',
          href: `${base}/api/actions/guard?mint=${encodeURIComponent(audit.mint)}&amountSol=${encodeURIComponent(String(amountSol))}`,
          label: 'Re-audit and refresh receipt',
        },
      },
    });
  } catch (err) {
    next(err);
  }
});

app.get('/actions.json', (req, res) => {
  res.type('application/json');
  res.send(
    JSON.stringify(
      {
        rules: [{ pathPattern: '/api/actions/**', apiPath: '/api/actions/**' }],
        origin: absoluteBase(req),
      },
      null,
      2,
    ),
  );
});

// ---------------------------------------------------------------------------
// Static console
// ---------------------------------------------------------------------------
const webDist = path.join(root, 'web', 'dist');
const webPublic = path.join(root, 'web', 'public');
if (fs.existsSync(webDist)) app.use(express.static(webDist));
app.use(express.static(webPublic, { index: false }));

app.get('*', (req, res, next) => {
  if (req.path.startsWith('/api/') || req.path === '/mcp') return next();
  const indexFile = path.join(webDist, 'index.html');
  if (fs.existsSync(indexFile)) return res.sendFile(indexFile);
  res
    .status(200)
    .type('html')
    .send(
      '<!doctype html><html><body style="font-family:ui-monospace;background:#07090c;color:#d8ffe9;padding:40px">' +
        '<h1>SentinelGecko API is running</h1>' +
        '<p>The web console is not built yet. Run <code>npm run build:web</code> (or <code>npm run dev:web</code> for the Vite dev server).</p>' +
        '<p>API: <code>/api/health</code> · <code>/api/pools</code> · <code>/api/audit/&lt;mint&gt;</code></p>' +
        '</body></html>',
    );
});

// ---------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------
app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  const status = err instanceof AuditError ? err.status : 500;
  const message = err instanceof Error ? err.message : 'Unexpected error';
  if (status >= 500) console.error('[server] error:', message);
  res.status(status).json({
    ok: false,
    error: message,
    ...(status === 500 ? { hint: 'Check /api/health and the server log.' } : {}),
  });
});

if (!hasCoinGeckoKey()) {
  console.warn('[sentinelgecko] COINGECKO_API_KEY is not set — onchain endpoints will fail.');
}

app.listen(config.port, () => {
  console.log(`[sentinelgecko] console + API on http://localhost:${config.port}`);
  console.log(`[sentinelgecko] MCP over HTTP: POST http://localhost:${config.port}/mcp`);
  console.log(`[sentinelgecko] ${config.coingecko.attribution}`);
});
