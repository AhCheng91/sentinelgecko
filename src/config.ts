import 'dotenv/config';

function trimUrl(value: string | undefined, fallback: string): string {
  return (value && value.trim()) || fallback;
}

const apiKey = (process.env.COINGECKO_API_KEY || '').trim();
const proBase = 'https://pro-api.coingecko.com/api/v3';
const demoBase = 'https://api.coingecko.com/api/v3';

// If a demo key is supplied (keys starting with CG- that fail on pro) we still
// try the Pro base first; the client falls back once to Demo when it sees 401.
const baseUrl = trimUrl(process.env.COINGECKO_BASE_URL, proBase);

export const config = {
  app: {
    name: 'SentinelGecko',
    tagline: 'Pre-trade on-chain guard for Solana',
    version: '1.0.0',
    attribution: 'Data by Coingecko API',
  },
  port: Number(process.env.PORT || 8787),
  coingecko: {
    apiKey,
    baseUrl,
    demoBaseUrl: demoBase,
    header: baseUrl.includes('pro-api') ? 'x-cg-pro-api-key' : 'x-cg-demo-api-key',
    network: 'solana',
    /** Public attribution required by CoinGecko's terms. */
    attribution: 'Data by Coingecko API',
  },
  solana: {
    rpcUrl: trimUrl(process.env.SOLANA_RPC_URL, 'https://api.mainnet-beta.solana.com'),
    explorer: 'https://solscan.io/token',
  },
  jupiter: {
    quoteUrl: trimUrl(process.env.JUPITER_QUOTE_URL, 'https://lite-api.jup.ag/swap/v1/quote'),
    fallbackQuoteUrl: 'https://quote-api.jup.ag/v6/quote',
    solMint: 'So11111111111111111111111111111111111111112',
    usdcMint: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
  },
  limits: {
    defaultAmountSol: 1,
    maxAmountSol: 500,
    defaultSlippageBps: 100,
    maxSlippageBps: 1000,
    auditCacheMs: 8_000,
    poolCacheMs: 12_000,
  },
} as const;

export function hasCoinGeckoKey(): boolean {
  return config.coingecko.apiKey.length > 0;
}

/** Remove anything that looks like a key from text that may be logged. */
export function redact(text: string): string {
  let out = text;
  if (config.coingecko.apiKey) out = out.split(config.coingecko.apiKey).join('[redacted]');
  return out.replace(/CG-[A-Za-z0-9]{6,}/g, 'CG-[redacted]');
}
