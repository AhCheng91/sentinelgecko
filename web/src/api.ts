import type { AuditResult, PoolScanResponse } from '../../src/types';

export interface HealthResponse {
  ok: boolean;
  name: string;
  version: string;
  hasApiKey: boolean;
  sources: { coingecko: { base: string; network: string }; solana: { rpcHost: string }; jupiter: { quote: string } };
  attribution: string;
  time: string;
}

export interface SolMarket {
  usd: number;
  change24h: number | null;
  fetchedAt: string;
}

export interface ToolDef {
  name: string;
  title: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, { ...init, headers: { accept: 'application/json', 'content-type': 'application/json', ...(init?.headers || {}) } });
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    /* non-JSON error page */
  }
  if (!res.ok) {
    const message =
      body && typeof body === 'object' && 'error' in body
        ? String((body as { error: unknown }).error)
        : `Request failed (HTTP ${res.status})`;
    throw new Error(message);
  }
  return body as T;
}

export const api = {
  health: () => request<HealthResponse>('/api/health'),
  sol: () => request<SolMarket>('/api/market/sol'),
  pools: (source: 'new' | 'megafilter', limit = 20) => request<PoolScanResponse>(`/api/pools?source=${source}&limit=${limit}`),
  audit: (mint: string, amountSol: number, slippageBps: number, fresh = false) =>
    request<AuditResult>(`/api/audit/${encodeURIComponent(mint)}?amountSol=${amountSol}&slippageBps=${slippageBps}${fresh ? '&fresh=1' : ''}`),
  tools: () => request<{ tools: ToolDef[]; attribution: string }>('/api/tools'),
  callTool: (name: string, args: unknown) =>
    request<{ ok: boolean; tool: string; result: unknown }>(`/api/tools/${encodeURIComponent(name)}`, {
      method: 'POST',
      body: JSON.stringify(args),
    }),
  policy: () => request<Record<string, unknown>>('/api/policy'),
};
