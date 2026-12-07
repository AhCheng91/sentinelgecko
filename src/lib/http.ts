import { redact } from '../config.js';

export class HttpError extends Error {
  readonly status: number;
  readonly url: string;
  readonly body: string;
  constructor(status: number, url: string, body: string) {
    super(`HTTP ${status} for ${url}${body ? ` — ${body.slice(0, 180)}` : ''}`);
    this.name = 'HttpError';
    this.status = status;
    this.url = url;
    this.body = body;
  }
}

export interface JsonResponse<T> {
  data: T;
  status: number;
  latencyMs: number;
  url: string;
}

interface GetOptions {
  headers?: Record<string, string>;
  timeoutMs?: number;
  retries?: number;
  /** Return even on non-2xx instead of throwing. */
  allowError?: boolean;
}

function safeUrl(url: string): string {
  return redact(url);
}

/**
 * Minimal JSON GET with a hard timeout and one retry for transient failures.
 * Never logs request headers (they can carry the API key).
 */
export async function getJson<T>(url: string, opts: GetOptions = {}): Promise<JsonResponse<T>> {
  const { headers = {}, timeoutMs = 12_000, retries = 1, allowError = false } = opts;
  let lastError: unknown;

  for (let attempt = 0; attempt <= retries; attempt++) {
    const started = performance.now();
    try {
      const res = await fetch(url, {
        headers: { accept: 'application/json', ...headers },
        signal: AbortSignal.timeout(timeoutMs),
      });
      const latencyMs = Math.round(performance.now() - started);
      const text = await res.text();

      if (!res.ok && !allowError) {
        // Retry only on 429 / 5xx.
        if ((res.status === 429 || res.status >= 500) && attempt < retries) {
          await sleep(350 * (attempt + 1));
          continue;
        }
        throw new HttpError(res.status, safeUrl(url), redact(text));
      }

      let data: T;
      try {
        data = (text ? JSON.parse(text) : {}) as T;
      } catch {
        throw new HttpError(res.status, safeUrl(url), `Non-JSON response: ${redact(text.slice(0, 200))}`);
      }
      return { data, status: res.status, latencyMs, url: safeUrl(url) };
    } catch (err) {
      lastError = err;
      if (err instanceof HttpError) throw err;
      if (attempt < retries) {
        await sleep(350 * (attempt + 1));
        continue;
      }
      const reason =
        err instanceof Error && err.name === 'TimeoutError'
          ? `Timed out after ${timeoutMs}ms`
          : redact(err instanceof Error ? err.message : String(err));
      throw new Error(`Request failed for ${safeUrl(url)}: ${reason}`);
    }
  }
  throw lastError instanceof Error ? lastError : new Error('Request failed');
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function postJson<T>(url: string, body: unknown, opts: GetOptions = {}): Promise<JsonResponse<T>> {
  const { headers = {}, timeoutMs = 12_000, retries = 0 } = opts;
  const started = performance.now();
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json', ...headers },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const latencyMs = Math.round(performance.now() - started);
  const text = await res.text();
  if (!res.ok) throw new HttpError(res.status, safeUrl(url), redact(text));
  const data = (text ? JSON.parse(text) : {}) as T;
  return { data, status: res.status, latencyMs, url: safeUrl(url) };
}
