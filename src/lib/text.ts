/**
 * Solana token metadata is attacker-controlled. Bidirectional overrides and
 * zero-width characters are a known spoofing trick ("‮KCIK" shows as "KICK"),
 * so strip them before they reach the UI or any report.
 */
const DANGEROUS = /[\u202A-\u202E\u2066-\u2069\u200B-\u200F\uFEFF\u061C]/g;

export function sanitizeText(value: string | null | undefined): string | null {
  if (!value) return value ?? null;
  return value.replace(DANGEROUS, '').normalize('NFKC');
}

export function hasSpoofingChars(value: string | null | undefined): boolean {
  if (!value) return false;
  return DANGEROUS.test(value);
}
