import { config } from '../config.js';
import { getJson } from '../lib/http.js';
import type { SourceRef, SwapQuote } from '../types.js';
import type { ServiceResult } from './coingecko.js';

interface RawQuote {
  inputMint?: string;
  outputMint?: string;
  inAmount?: string;
  outAmount?: string;
  otherAmountThreshold?: string;
  slippageBps?: number;
  priceImpactPct?: string;
  contextSlot?: number;
  routePlan?: { swapInfo?: { label?: string; ammKey?: string } }[];
  error?: string;
  errorCode?: string;
}

function labelsOf(raw: RawQuote): string[] {
  const labels = new Set<string>();
  for (const hop of raw.routePlan || []) {
    const label = hop.swapInfo?.label;
    if (label) labels.add(label);
  }
  return [...labels];
}

async function callQuote(
  inputMint: string,
  outputMint: string,
  amountLamports: number,
  slippageBps: number,
): Promise<{ raw: RawQuote; latencyMs: number; endpoint: string }> {
  const endpoints = [config.jupiter.quoteUrl, config.jupiter.fallbackQuoteUrl];
  let lastError: unknown;
  for (const base of endpoints) {
    const url = new URL(base);
    url.searchParams.set('inputMint', inputMint);
    url.searchParams.set('outputMint', outputMint);
    url.searchParams.set('amount', String(amountLamports));
    url.searchParams.set('slippageBps', String(slippageBps));
    url.searchParams.set('swapMode', 'ExactIn');
    url.searchParams.set('restrictIntermediateTokens', 'true');
    try {
      const res = await getJson<RawQuote>(url.toString(), { timeoutMs: 10_000, retries: 0 });
      if (res.data?.error || !res.data?.outAmount) {
        throw new Error(`Jupiter: ${res.data?.error || 'no route returned'}`);
      }
      return { raw: res.data, latencyMs: res.latencyMs, endpoint: `${new URL(base).host}${new URL(base).pathname}` };
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError instanceof Error ? lastError : new Error('Jupiter quote failed');
}

export async function getQuoteGeneric(opts: {
  inputMint: string;
  inputDecimals: number;
  outputMint: string;
  outputDecimals: number;
  amountUi: number;
  slippageBps: number;
  name?: string;
}): Promise<ServiceResult<SwapQuote>> {
  const lamports = Math.max(1, Math.round(opts.amountUi * 10 ** opts.inputDecimals));
  try {
    const { raw, latencyMs, endpoint } = await callQuote(opts.inputMint, opts.outputMint, lamports, opts.slippageBps);
    const outRaw = Number(raw.outAmount || '0');
    const outUi = outRaw / 10 ** opts.outputDecimals;
    const source: SourceRef = {
      provider: 'Jupiter',
      name: opts.name || 'Swap quote',
      endpoint,
      status: 'ok',
      fetchedAt: new Date().toISOString(),
      latencyMs,
    };
    return {
      ok: true,
      data: {
        amountInLamports: String(lamports),
        amountInSol: opts.inputMint === config.jupiter.solMint ? opts.amountUi : 0,
        outAmount: String(outRaw),
        outUi,
        pricePerTokenUsd: null,
        priceImpactPct: Number(raw.priceImpactPct ?? '0') * 100,
        slippageBps: raw.slippageBps ?? opts.slippageBps,
        routeLabels: labelsOf(raw),
        routeHops: (raw.routePlan || []).length,
        contextSlot: raw.contextSlot ? String(raw.contextSlot) : null,
        endpoint,
      },
      source,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      error: message,
      source: {
        provider: 'Jupiter',
        name: opts.name || 'Swap quote',
        endpoint: config.jupiter.quoteUrl,
        status: 'error',
        fetchedAt: new Date().toISOString(),
        error: message,
      },
    };
  }
}

export async function getQuote(
  mint: string,
  amountSol: number,
  decimals: number,
  slippageBps: number,
): Promise<ServiceResult<SwapQuote>> {
  return getQuoteGeneric({
    inputMint: config.jupiter.solMint,
    inputDecimals: 9,
    outputMint: mint,
    outputDecimals: decimals,
    amountUi: amountSol,
    slippageBps,
    name: 'Swap quote (SOL → token)',
  });
}

/** Reference quote at a tiny size, used to separate real spread from price impact. */
export async function getReferencePrice(mint: string, decimals: number): Promise<ServiceResult<{ priceUsd: number; quote: SwapQuote }>> {
  const res = await getQuote(mint, 0.01, decimals, 50);
  if (!res.ok) return res;
  return {
    ok: true,
    data: { priceUsd: 0, quote: res.data },
    source: res.source,
  };
}

/** SOL priced against USDC — used for the reference price and as a SOL/USD fallback. */
export async function quoteSolToUsdc(amountSol: number, slippageBps = 50): Promise<ServiceResult<SwapQuote>> {
  return getQuoteGeneric({
    inputMint: config.jupiter.solMint,
    inputDecimals: 9,
    outputMint: config.jupiter.usdcMint,
    outputDecimals: 6,
    amountUi: amountSol,
    slippageBps,
    name: 'SOL → USDC quote',
  });
}

/** Fallback SOL/USD price: quote 1 SOL into USDC. */
export async function getSolUsdFromJupiter(): Promise<ServiceResult<number>> {
  const res = await quoteSolToUsdc(1);
  if (!res.ok) return res;
  return { ok: true, data: res.data.outUi, source: res.source };
}
