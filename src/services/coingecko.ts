import { config } from '../config.js';
import { hasSpoofingChars, sanitizeText } from '../lib/text.js';
import { getJson, HttpError } from '../lib/http.js';
import type { PoolSnapshot, SourceRef, TokenMeta, Holder, HolderStats } from '../types.js';

export interface ServiceOk<T> {
  ok: true;
  data: T;
  source: SourceRef;
}
export interface ServiceErr {
  ok: false;
  error: string;
  source: SourceRef;
}
export type ServiceResult<T> = ServiceOk<T> | ServiceErr;

function num(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : null;
}

function str(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value : null;
}

function pickRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
}

interface RawTxBucket {
  buys?: number;
  sells?: number;
  buyers?: number;
  sellers?: number;
  unique_traders?: number;
}

interface RawPoolAttributes {
  address?: string;
  name?: string;
  pool_created_at?: string;
  base_token_price_usd?: string;
  quote_token_price_usd?: string;
  fdv_usd?: string;
  market_cap_usd?: string;
  reserve_in_usd?: string;
  volume_usd?: Record<string, string>;
  transactions?: Record<string, RawTxBucket>;
  price_change_percentage?: Record<string, string>;
  dex_id?: string;
  base_token_address?: string;
}

interface RawTokenAttributes {
  address?: string;
  name?: string;
  symbol?: string;
  decimals?: number;
  image_url?: string;
  image?: { small?: string; large?: string };
  coingecko_coin_id?: string | null;
  websites?: string[];
  twitter_handle?: string | null;
  telegram_handle?: string | null;
  discord_url?: string | null;
  description?: string | null;
  gt_score?: number | null;
  gt_verified?: boolean | null;
  holders?: {
    count?: number | null;
    distribution_percentage?: Record<string, string> | null;
    last_updated?: string | null;
  } | null;
  mint_authority?: string | null;
  freeze_authority?: string | null;
  is_honeypot?: string | null;
  developer_address?: string | null;
  developer_holding_percentage?: number | null;
}

export interface CgTokenInfo {
  meta: TokenMeta;
  gtScore: number | null;
  gtVerified: boolean;
  gtScoreDetails: Record<string, number> | null;
  holdersCount: number | null;
  top10Pct: number | null;
  holdersUpdatedAt: string | null;
  mintAuthorityFlag: 'yes' | 'no' | 'unknown';
  freezeAuthorityFlag: 'yes' | 'no' | 'unknown';
  honeypot: string | null;
  spoofedName: boolean;
  developer: { address: string | null; holdingPct: number | null };
  rawKeys: string[];
}

export interface CgPrice {
  usd: number | null;
  updatedAt: string;
}

export interface CgPoolBundle {
  pools: PoolSnapshot[];
  top10HolderPct: number | null;
}

const DEX_LABELS: Record<string, string> = {
  'pump-fun': 'Pump.fun',
  pumpswap: 'PumpSwap',
  raydium: 'Raydium',
  'raydium-clmm': 'Raydium CLMM',
  meteora: 'Meteora',
  'meteora-damm-v2': 'Meteora DAMM v2',
  orca: 'Orca',
  fluxbeam: 'Fluxbeam',
  lifinity: 'Lifinity',
  phoenix: 'Phoenix',
};

export function dexLabel(id: string | null | undefined, map: Map<string, string>): string | null {
  if (!id) return null;
  return map.get(id) || DEX_LABELS[id] || id;
}

function normalizePool(
  attrs: RawPoolAttributes,
  dexById: Map<string, string>,
  ourMint: string,
  baseTokenAddress?: string | null,
  quoteSymbol?: string | null,
  dexIdFromRelationship?: string | null,
): PoolSnapshot | null {
  const address = str(attrs.address);
  if (!address) return null;
  const base = baseTokenAddress ?? str(attrs.base_token_address);
  const isBase = Boolean(base && base === ourMint);
  const createdAt = str(attrs.pool_created_at) || new Date(0).toISOString();
  const ageMinutes = Math.max(0, Math.round((Date.now() - Date.parse(createdAt)) / 60_000));
  const tx24 = attrs.transactions?.h24 || {};
  const priceUsd = isBase ? num(attrs.base_token_price_usd) : num(attrs.quote_token_price_usd);
  const dexId = str(attrs.dex_id) || dexIdFromRelationship || null;
  return {
    address,
    name: str(attrs.name) || address,
    dex: dexLabel(dexId, dexById),
    createdAt,
    ageMinutes,
    priceUsd,
    reserveUsd: num(attrs.reserve_in_usd),
    fdvUsd: num(attrs.fdv_usd),
    volume24hUsd: num(attrs.volume_usd?.h24),
    buys24h: num(tx24.buys) ?? 0,
    sells24h: num(tx24.sells) ?? 0,
    uniqueTraders24h: num(tx24.unique_traders) ?? num(tx24.buyers) ?? 0,
    priceChange24hPct: num(attrs.price_change_percentage?.h24),
    baseTokenAddress: base ?? null,
    quoteTokenSymbol: quoteSymbol ?? null,
  };
}

class CoinGeckoClient {
  private baseUrl = config.coingecko.baseUrl;

  private async request<T>(name: string, path: string, params: Record<string, string | number | undefined> = {}): Promise<ServiceResult<T>> {
    const url = new URL(`${this.baseUrl}${path}`);
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== '') url.searchParams.set(k, String(v));
    }
    const endpoint = `${path.replace('/onchain', '/onchain')}${url.search ? '?' + url.searchParams.toString() : ''}`;
    try {
      const res = await getJson<T>(url.toString(), {
        headers: { [config.coingecko.header]: config.coingecko.apiKey },
        timeoutMs: 15_000,
        retries: 1,
      });
      return {
        ok: true,
        data: res.data,
        source: {
          provider: 'CoinGecko',
          name,
          endpoint,
          status: 'ok',
          fetchedAt: new Date().toISOString(),
          latencyMs: res.latencyMs,
        },
      };
    } catch (err) {
      const message =
        err instanceof HttpError
          ? err.status === 401 || err.status === 403
            ? `CoinGecko rejected the API key (HTTP ${err.status}). Check COINGECKO_API_KEY / plan access.`
            : `CoinGecko HTTP ${err.status}`
          : err instanceof Error
            ? err.message
            : String(err);
      return {
        ok: false,
        error: message,
        source: {
          provider: 'CoinGecko',
          name,
          endpoint,
          status: 'error',
          fetchedAt: new Date().toISOString(),
          error: message,
        },
      };
    }
  }

  async tokenInfo(mint: string): Promise<ServiceResult<CgTokenInfo>> {
    const res = await this.request<{ data?: { attributes?: RawTokenAttributes } }>(
      'Token info (GT Score, authorities, holders, socials)',
      `/onchain/networks/${config.coingecko.network}/tokens/${mint}/info`,
    );
    if (!res.ok) return res;
    const attrs = res.data?.data?.attributes;
    if (!attrs) {
      return { ok: false, error: 'Token not indexed by CoinGecko onchain yet', source: { ...res.source, status: 'error', error: 'Token not indexed yet' } };
    }
    const dist = attrs.holders?.distribution_percentage || null;
    const top10 = dist ? num(dist.top_10) : null;
    const meta: TokenMeta = {
      address: str(attrs.address) || mint,
      name: sanitizeText(str(attrs.name)),
      symbol: sanitizeText(str(attrs.symbol)),
      decimals: num(attrs.decimals),
      imageUrl: str(attrs.image_url) || str(attrs.image?.large) || str(attrs.image?.small),
      description: str(attrs.description),
      coingeckoCoinId: str(attrs.coingecko_coin_id),
      websites: Array.isArray(attrs.websites) ? attrs.websites.filter((w): w is string => typeof w === 'string') : [],
      twitter: str(attrs.twitter_handle),
      telegram: str(attrs.telegram_handle),
      discord: str(attrs.discord_url),
    };
    return {
      ok: true,
      data: {
        meta,
        gtScore: num(attrs.gt_score),
        gtVerified: Boolean(attrs.gt_verified),
        gtScoreDetails: attrs.gt_score !== undefined && typeof attrs.gt_score === 'object' ? (attrs.gt_score as unknown as Record<string, number>) : null,
        holdersCount: num(attrs.holders?.count),
        top10Pct: top10,
        holdersUpdatedAt: str(attrs.holders?.last_updated),
        mintAuthorityFlag: attrs.mint_authority === 'yes' ? 'yes' : attrs.mint_authority === 'no' ? 'no' : 'unknown',
        freezeAuthorityFlag: attrs.freeze_authority === 'yes' ? 'yes' : attrs.freeze_authority === 'no' ? 'no' : 'unknown',
        honeypot: str(attrs.is_honeypot),
        spoofedName: hasSpoofingChars(str(attrs.name)) || hasSpoofingChars(str(attrs.symbol)),
        developer: {
          address: str(attrs.developer_address),
          holdingPct: num(attrs.developer_holding_percentage),
        },
        rawKeys: Object.keys(attrs),
      },
      source: res.source,
    };
  }

  async topHolders(mint: string): Promise<ServiceResult<{ holders: Holder[]; updatedAt: string | null }>> {
    const res = await this.request<{ data?: { attributes?: { holders?: RawHolder[]; last_updated_at?: string } } | RawHolder[] }>(
      'Top holders',
      `/onchain/networks/${config.coingecko.network}/tokens/${mint}/top_holders`,
    );
    if (!res.ok) return res;
    const payload = res.data?.data;
    const list: RawHolder[] = Array.isArray(payload) ? payload : payload?.attributes?.holders || [];
    const holders: Holder[] = list.map((h, i) => ({
      rank: num(h.rank) ?? i + 1,
      address: String(h.address || ''),
      label: str(h.label),
      amount: String(h.amount || '0'),
      percentage: num(h.percentage) ?? 0,
      valueUsd: num(h.value),
    }));
    const updatedAt = Array.isArray(payload) ? null : str(payload?.attributes?.last_updated_at);
    return { ok: true, data: { holders, updatedAt }, source: res.source };
  }

  async tokenPools(mint: string): Promise<ServiceResult<CgPoolBundle>> {
    const res = await this.request<{
      data?: { attributes?: RawPoolAttributes; relationships?: Record<string, { data?: { id?: string } }> }[];
      included?: { id?: string; type?: string; attributes?: { name?: string; symbol?: string; address?: string } }[];
    }>('Token pools (liquidity)', `/onchain/networks/${config.coingecko.network}/tokens/${mint}/pools`, {
      page: 1,
      include: 'base_token,quote_token,dex',
    });
    if (!res.ok) return res;
    const dexById = new Map<string, string>();
    const symbolById = new Map<string, string>();
    for (const inc of res.data?.included || []) {
      if (inc.type === 'dex' && inc.id) dexById.set(inc.id, inc.attributes?.name || inc.id);
      if (inc.type === 'token' && inc.id) symbolById.set(inc.id, inc.attributes?.symbol || '');
    }
    const pools = (res.data?.data || [])
      .map((p) => {
        const baseId = p.relationships?.base_token?.data?.id;
        const quoteId = p.relationships?.quote_token?.data?.id;
        const baseAddr = baseId?.replace(/^solana_/, '') || null;
        const quoteSym = quoteId ? symbolById.get(quoteId) || null : null;
        return normalizePool(p.attributes || {}, dexById, mint, baseAddr, quoteSym, p.relationships?.dex?.data?.id || null);
      })
      .filter((p): p is PoolSnapshot => p !== null)
      .sort((a, b) => (b.reserveUsd ?? 0) - (a.reserveUsd ?? 0));
    return { ok: true, data: { pools, top10HolderPct: null }, source: res.source };
  }

  async tokenPrice(mint: string): Promise<ServiceResult<CgPrice>> {
    const res = await this.request<{
      data?: { attributes?: { token_prices?: Record<string, string>; last_updated_at?: string } };
    }>('Onchain token price', `/onchain/simple/networks/${config.coingecko.network}/token_price/${mint}`);
    if (!res.ok) return res;
    const prices = res.data?.data?.attributes?.token_prices || {};
    return {
      ok: true,
      data: {
        usd: num(prices[mint.toLowerCase()]) ?? num(prices[mint]) ?? Object.values(prices).map(num).find((v) => v !== null) ?? null,
        updatedAt: res.source.fetchedAt,
      },
      source: res.source,
    };
  }

  async newPools(page = 1): Promise<
    ServiceResult<{ items: RawPoolEntry[]; dexById: Map<string, string>; tokenById: Map<string, RawTokenEntry> }>
  > {
    const res = await this.request<RawPoolResponse>('New pools', `/onchain/networks/${config.coingecko.network}/new_pools`, {
      page,
      include: 'base_token,quote_token,dex',
    });
    if (!res.ok) return res;
    return { ok: true, data: indexPoolResponse(res.data), source: res.source };
  }

  async megaFilter(params: { page?: number; checks?: string; sort?: string } = {}): Promise<
    ServiceResult<{ items: RawPoolEntry[]; dexById: Map<string, string>; tokenById: Map<string, RawTokenEntry> }>
  > {
    const res = await this.request<RawPoolResponse>('Pools megafilter', '/onchain/pools/megafilter', {
      networks: config.coingecko.network,
      page: params.page ?? 1,
      include: 'base_token,quote_token,dex',
      checks: params.checks,
      sort: params.sort,
    });
    if (!res.ok) return res;
    return { ok: true, data: indexPoolResponse(res.data), source: res.source };
  }

  /** SOL price used to translate the simulated ticket size into USD. */
  async solPrice(): Promise<ServiceResult<{ usd: number; change24h: number | null }>> {
    const res = await this.request<{ solana?: { usd?: number; usd_24h_change?: number } }>(
      'SOL spot price',
      '/simple/price',
      { ids: 'solana', vs_currencies: 'usd', include_24hr_change: 'true', include_last_updated_at: 'true' },
    );
    if (!res.ok) return res;
    const usd = num(res.data?.solana?.usd);
    if (usd === null) {
      return { ok: false, error: 'SOL price missing from response', source: { ...res.source, status: 'error' } };
    }
    return { ok: true, data: { usd, change24h: num(res.data?.solana?.usd_24h_change) }, source: res.source };
  }
}

interface RawHolder {
  rank?: number;
  address?: string;
  label?: string | null;
  amount?: string;
  percentage?: string;
  value?: string;
}

export interface RawPoolEntry {
  id?: string;
  attributes?: RawPoolAttributes;
  relationships?: Record<string, { data?: { id?: string } }>;
}
export interface RawTokenEntry {
  id?: string;
  attributes?: { address?: string; name?: string; symbol?: string; image_url?: string; coingecko_coin_id?: string | null };
}
interface RawPoolResponse {
  data?: RawPoolEntry[];
  included?: { id?: string; type?: string; attributes?: { name?: string; address?: string; symbol?: string; image_url?: string; coingecko_coin_id?: string | null } }[];
}

function indexPoolResponse(res: RawPoolResponse) {
  const dexById = new Map<string, string>();
  const tokenById = new Map<string, RawTokenEntry>();
  for (const inc of res.included || []) {
    if (inc.type === 'dex' && inc.id) dexById.set(inc.id, inc.attributes?.name || inc.id);
    if (inc.type === 'token' && inc.id) tokenById.set(inc.id, { id: inc.id, attributes: inc.attributes });
  }
  return { items: res.data || [], dexById, tokenById };
}

export const coingecko = new CoinGeckoClient();

/** Aggregate the top-10 share while ignoring obvious protocol / pool wallets. */
export function computeHolderStats(
  holders: Holder[],
  distributionTop10: number | null,
  opts: { poolAddresses: string[]; updatedAt: string | null },
): HolderStats {
  const knownPool = new Set(opts.poolAddresses.map((a) => a.toLowerCase()));
  const protocolPattern = /(pool|liquidity|pump\.?fun|raydium|meteora|orca|bonding|vault|locked|treasury|burn|reserve|amm)/i;
  const excluded: HolderStats['excluded'] = [];
  let top10 = 0;
  let counted = 0;
  let top1 = 0;
  let top1Address: string | null = null;

  for (const h of holders) {
    if (counted >= 10) break;
    const isKnownPool = knownPool.has(h.address.toLowerCase());
    const isProtocol = Boolean(h.label && protocolPattern.test(h.label));
    if (isKnownPool || isProtocol) {
      excluded.push({ address: h.address, label: h.label, percentage: h.percentage });
      continue;
    }
    top10 += h.percentage;
    counted += 1;
    if (h.percentage > top1) {
      top1 = h.percentage;
      top1Address = h.address;
    }
  }

  const hasHolders = holders.length > 0;
  return {
    top10Pct: hasHolders ? Math.round(top10 * 100) / 100 : distributionTop10,
    top1Pct: hasHolders ? Math.round(top1 * 100) / 100 : null,
    top1Address,
    excluded,
    count: holders.length,
    updatedAt: opts.updatedAt,
  };
}
