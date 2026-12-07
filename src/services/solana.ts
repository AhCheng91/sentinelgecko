import { config } from '../config.js';
import type { MintAccount, SourceRef } from '../types.js';
import type { ServiceResult } from './coingecko.js';

const TOKEN_PROGRAM = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
const TOKEN_2022_PROGRAM = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb';

interface RpcEnvelope<T> {
  jsonrpc?: string;
  result?: T;
  error?: { code?: number; message?: string };
}

export interface RpcContext<T> {
  value: T;
  slot: number | null;
}

interface ParsedMintInfo {
  decimals?: number;
  supply?: string;
  mintAuthority?: string | null;
  freezeAuthority?: string | null;
  isInitialized?: boolean;
  extensions?: { extension?: string; state?: Record<string, unknown> }[];
}

interface ParsedAccountValue {
  data?: { parsed?: { info?: ParsedMintInfo; type?: string }; program?: string; space?: number };
  owner?: string;
  executable?: boolean;
  lamports?: number;
}

const EXTENSION_NOTES: Record<string, string> = {
  transferFeeConfig: 'Transfer fee is charged on every swap',
  transferHook: 'An external program runs on every transfer and can block it',
  permanentDelegate: 'A third party can move or burn your tokens at will',
  mintCloseAuthority: 'Mint account can be closed by its authority',
  defaultAccountState: 'New token accounts may start frozen',
  nonTransferable: 'Token is soul-bound and cannot be transferred',
  confidentialTransferMint: 'Confidential transfers enabled',
  interestBearingConfig: 'Interest-bearing token',
  pausableConfig: 'Transfers can be paused by an authority',
};

async function rpc<T>(method: string, params: unknown[], name: string, timeoutMs = 12_000): Promise<ServiceResult<RpcContext<T>>> {
  const endpoint = method;
  try {
    const t0 = performance.now();
    const res = await fetch(config.solana.rpcUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    const latencyMs = Math.round(performance.now() - t0);
    const text = await res.text();
    if (!res.ok) throw new Error(`Solana RPC HTTP ${res.status}`);
    const json = JSON.parse(text) as RpcEnvelope<{ context?: { slot?: number }; value?: T }>;
    if (json.error) throw new Error(`Solana RPC error ${json.error.code ?? ''}: ${json.error.message ?? 'unknown'}`);
    const source: SourceRef = {
      provider: 'Solana RPC',
      name,
      endpoint: `${endpoint} @ ${new URL(config.solana.rpcUrl).host}`,
      status: 'ok',
      fetchedAt: new Date().toISOString(),
      latencyMs,
    };
    return {
      ok: true,
      data: { value: json.result?.value as T, slot: json.result?.context?.slot ?? null },
      source,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      error: message,
      source: {
        provider: 'Solana RPC',
        name,
        endpoint: `${endpoint} @ ${new URL(config.solana.rpcUrl).host}`,
        status: 'error',
        fetchedAt: new Date().toISOString(),
        error: message,
      },
    };
  }
}

export async function getMintAccount(mint: string): Promise<ServiceResult<MintAccount>> {
  const res = await rpc<ParsedAccountValue | null>('getAccountInfo', [mint, { encoding: 'jsonParsed' }], 'getAccountInfo (mint)');
  if (!res.ok) return res;
  const account = res.data.value;
  if (!account) {
    return {
      ok: false,
      error: 'Mint account not found on Solana mainnet',
      source: { ...res.source, status: 'error', error: 'Account not found' },
    };
  }
  const info = account.data?.parsed?.info;
  const parsedType = account.data?.parsed?.type;
  if (!info || (parsedType && parsedType !== 'mint')) {
    return {
      ok: false,
      error: 'Account exists but is not an SPL token mint',
      source: { ...res.source, status: 'error', error: 'Not a mint account' },
    };
  }
  const owner = account.owner || '';
  const programLabel = owner === TOKEN_PROGRAM ? 'SPL Token' : owner === TOKEN_2022_PROGRAM ? 'Token-2022' : 'Unknown';
  const decimals = typeof info.decimals === 'number' ? info.decimals : 0;
  const supplyRaw = info.supply || '0';
  const supplyUi = Number(supplyRaw) / 10 ** decimals;

  const extensions = (info.extensions || []).map((ext) => {
    const name = ext.extension || 'unknown';
    let note = EXTENSION_NOTES[name];
    const state = ext.state || {};
    if (name === 'transferFeeConfig') {
      const bps = Number((state.newerTransferFee as { transferFeeBasisPoints?: number } | undefined)?.transferFeeBasisPoints ?? 0);
      note = bps > 0 ? `Transfer fee ${(bps / 100).toFixed(2)}% on every transfer` : 'Transfer fee configured (currently 0%)';
    }
    if (name === 'defaultAccountState') {
      const st = String(state.accountState || state.state || '');
      note = `New token accounts default to: ${st || 'unknown'}`;
    }
    if (name === 'transferHook') {
      const programId = state.programId as string | null | undefined;
      note = programId ? `Transfer hook program ${programId.slice(0, 8)}… runs on every transfer` : 'Transfer hook configured (no program set)';
    }
    return { name, note };
  });

  return {
    ok: true,
    data: {
      address: mint,
      program: owner,
      programLabel,
      decimals,
      supply: supplyRaw,
      supplyUi,
      mintAuthority: info.mintAuthority ?? null,
      freezeAuthority: info.freezeAuthority ?? null,
      isInitialized: Boolean(info.isInitialized),
      extensions,
      slot: res.data.slot,
    },
    source: res.source,
  };
}

export async function getLatestBlockhash(): Promise<ServiceResult<string>> {
  const res = await rpc<{ blockhash?: string }>('getLatestBlockhash', [{ commitment: 'confirmed' }], 'getLatestBlockhash');
  if (!res.ok) return res;
  const blockhash = res.data.value?.blockhash;
  if (!blockhash) {
    return { ok: false, error: 'No blockhash returned', source: { ...res.source, status: 'error' } };
  }
  return { ok: true, data: blockhash, source: res.source };
}

export const solanaPrograms = { TOKEN_PROGRAM, TOKEN_2022_PROGRAM };
