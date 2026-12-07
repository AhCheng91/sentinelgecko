import { config } from '../config.js';
import { hasSpoofingChars, sanitizeText } from '../lib/text.js';
import { coingecko, dexLabel, type RawPoolEntry, type RawTokenEntry } from '../services/coingecko.js';
import type { PoolScanItem, PoolScanResponse } from '../types.js';

function num(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function str(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value : null;
}

interface RawPoolAttrs {
  address?: string;
  name?: string;
  pool_created_at?: string;
  base_token_price_usd?: string;
  fdv_usd?: string;
  reserve_in_usd?: string;
  volume_usd?: Record<string, string>;
  transactions?: Record<string, { buys?: number; sells?: number; unique_traders?: number; buyers?: number }>;
  price_change_percentage?: Record<string, string>;
  dex_id?: string;
}

/** Cheap risk preview from pool aggregates only — the full audit does the deep checks. */
function previewRisk(item: Omit<PoolScanItem, 'riskScore' | 'riskLevel' | 'tags'>): { riskScore: number; riskLevel: PoolScanItem['riskLevel']; tags: string[] } {
  let score = 100;
  const tags: string[] = [];
  const liq = item.reserveUsd ?? 0;
  const tx = item.buys24h + item.sells24h;
  const buyShare = tx > 0 ? item.buys24h / tx : 0.5;

  if (liq < 1_500) {
    score -= 42;
    tags.push('THIN');
  } else if (liq < 5_000) {
    score -= 26;
    tags.push('SHALLOW');
  } else if (liq < 15_000) score -= 14;
  else if (liq < 50_000) score -= 5;

  if (item.ageMinutes < 10) {
    score -= 16;
    tags.push('FRESH');
  } else if (item.ageMinutes < 60) {
    score -= 9;
    tags.push('NEW');
  } else if (item.ageMinutes < 360) score -= 3;

  if (tx < 5) {
    score -= 12;
    tags.push('NO-TRADES');
  } else if (tx < 20) score -= 5;

  if (buyShare > 0.95 && item.uniqueTraders24h < 12 && tx > 3) {
    score -= 11;
    tags.push('WASH-RISK');
  }
  if (buyShare < 0.3 && tx > 5) {
    score -= 7;
    tags.push('SELL-HEAVY');
  }
  if ((item.priceChange24hPct ?? 0) < -60) {
    score -= 8;
    tags.push('DUMPING');
  }
  if (liq > 250_000 && item.ageMinutes > 1440) {
    tags.push('DEEP');
  }

  const riskScore = Math.max(0, Math.min(100, Math.round(score)));
  const riskLevel: PoolScanItem['riskLevel'] =
    riskScore >= 75 ? 'LOW' : riskScore >= 50 ? 'MEDIUM' : riskScore >= 25 ? 'HIGH' : 'CRITICAL';
  return { riskScore, riskLevel, tags: [...new Set(tags)].slice(0, 4) };
}

function normalize(
  entry: RawPoolEntry,
  dexById: Map<string, string>,
  tokenById: Map<string, RawTokenEntry>,
): PoolScanItem | null {
  const a = (entry.attributes || {}) as RawPoolAttrs;
  const address = str(a.address);
  if (!address) return null;
  const name = str(a.name) || address;
  const baseId = entry.relationships?.base_token?.data?.id;
  const quoteId = entry.relationships?.quote_token?.data?.id;
  const baseToken = baseId ? tokenById.get(baseId) : undefined;
  const quoteToken = quoteId ? tokenById.get(quoteId) : undefined;
  const baseSymbolRaw = str(baseToken?.attributes?.symbol) || name.split('/')[0]?.trim() || '?';
  const quoteSymbol = str(quoteToken?.attributes?.symbol) || name.split('/')[1]?.trim() || null;
  const spoofed = hasSpoofingChars(baseSymbolRaw) || hasSpoofingChars(name);
  const baseSymbol = sanitizeText(baseSymbolRaw) || '?';
  const createdAt = str(a.pool_created_at) || new Date().toISOString();
  const ageMinutes = Math.max(0, Math.round((Date.now() - Date.parse(createdAt)) / 60_000));
  const tx24 = a.transactions?.h24 || {};
  const base: Omit<PoolScanItem, 'riskScore' | 'riskLevel' | 'tags'> = {
    address,
    name: sanitizeText(name) || address,
    baseToken: {
      address: str(baseToken?.attributes?.address) || baseId?.replace(/^solana_/, '') || '',
      symbol: baseSymbol,
      name: str(baseToken?.attributes?.name) || null,
      imageUrl: str(baseToken?.attributes?.image_url) || null,
      coingeckoCoinId: str(baseToken?.attributes?.coingecko_coin_id) || null,
    },
    quoteSymbol,
    dex: dexLabel(str(a.dex_id) || entry.relationships?.dex?.data?.id, dexById),
    createdAt,
    ageMinutes,
    priceUsd: num(a.base_token_price_usd),
    reserveUsd: num(a.reserve_in_usd),
    fdvUsd: num(a.fdv_usd),
    volume24hUsd: num(a.volume_usd?.h24),
    buys24h: num(tx24.buys) ?? 0,
    sells24h: num(tx24.sells) ?? 0,
    uniqueTraders24h: num(tx24.unique_traders) ?? num(tx24.buyers) ?? 0,
    priceChange24hPct: num(a.price_change_percentage?.h24),
  };
  const preview = previewRisk(base);
  if (spoofed) {
    preview.riskScore = Math.max(0, preview.riskScore - 10);
    preview.riskLevel = preview.riskScore >= 75 ? 'LOW' : preview.riskScore >= 50 ? 'MEDIUM' : preview.riskScore >= 25 ? 'HIGH' : 'CRITICAL';
    preview.tags = [...new Set(['SPOOFED-NAME', ...preview.tags])].slice(0, 4);
  }
  return { ...base, ...preview };
}

export async function scanPools(source: 'new' | 'megafilter', limit = 20): Promise<PoolScanResponse> {
  const res = source === 'new' ? await coingecko.newPools(1) : await coingecko.megaFilter({ page: 1 });
  if (!res.ok) {
    throw new Error(res.error);
  }
  const items = res.data.items
    .map((entry) => normalize(entry, res.data.dexById, res.data.tokenById))
    .filter((x): x is PoolScanItem => x !== null)
    .slice(0, limit);
  return {
    source: source === 'new' ? 'new_pools' : 'megafilter',
    pools: items,
    scannedAt: res.source.fetchedAt,
    total: items.length,
    attribution: config.coingecko.attribution,
  };
}
