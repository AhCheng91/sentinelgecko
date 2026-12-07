import type {
  Check,
  CheckStatus,
  ExecutionPreview,
  HolderStats,
  MintAccount,
  PoolSnapshot,
  SwapQuote,
  Verdict,
  AuditStats,
} from '../types.js';
import type { CgTokenInfo } from '../services/coingecko.js';

export interface ScoreInput {
  amountSol: number;
  tokenInfo: CgTokenInfo | null;
  holders: HolderStats;
  mintAccount: MintAccount | null;
  pools: PoolSnapshot[];
  stats: AuditStats;
  quote: SwapQuote | null;
  referenceQuote: SwapQuote | null;
  /** Reference price per token in USD derived from the 0.01 SOL quote. */
  refPriceUsd: number | null;
  execution: ExecutionPreview | null;
  sourceOk: { coingecko: boolean; solana: boolean; jupiter: boolean };
}

export interface ScoreOutput {
  score: number;
  verdict: Verdict;
  checks: Check[];
  hardBlocks: string[];
  advisories: string[];
  confidence: 'high' | 'medium' | 'low';
}

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));
const round1 = (n: number) => Math.round(n * 10) / 10;
const fmtUsd = (n: number | null): string => {
  if (n === null || !Number.isFinite(n)) return 'n/a';
  if (Math.abs(n) >= 1_000_000) return `$${(n / 1_000_000).toFixed(2)}M`;
  if (Math.abs(n) >= 1_000) return `$${(n / 1_000).toFixed(1)}k`;
  return `$${n.toFixed(2)}`;
};
const fmtPct = (n: number | null, digits = 2): string =>
  n === null || !Number.isFinite(n) ? 'n/a' : `${n > 0 ? '+' : ''}${n.toFixed(digits)}%`;

function statusFromRatio(earned: number, weight: number): CheckStatus {
  const ratio = earned / weight;
  if (ratio >= 0.85) return 'pass';
  if (ratio >= 0.4) return 'warn';
  return 'fail';
}

/** Aggregated pool market stats (all values from CoinGecko onchain pools). */
export function computeStats(
  pools: PoolSnapshot[],
  cgPrice: number | null,
  cgPriceUpdatedAt: string | null,
  gt: { score: number | null; verified: boolean } = { score: null, verified: false },
): AuditStats {
  const withReserve = pools.filter((p) => (p.reserveUsd ?? 0) > 0);
  const totalLiquidity = withReserve.reduce((sum, p) => sum + (p.reserveUsd ?? 0), 0);
  const deepest = [...withReserve].sort((a, b) => (b.reserveUsd ?? 0) - (a.reserveUsd ?? 0))[0] || null;
  const oldest = [...pools].sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt))[0] || null;
  // Aggregate 24h flow across every pool CoinGecko returned for this token —
  // a single shallow pool is not representative of the market as a whole.
  const volumeSum = pools.reduce((sum, p) => sum + (p.volume24hUsd ?? 0), 0);
  const buysSum = pools.reduce((sum, p) => sum + p.buys24h, 0);
  const sellsSum = pools.reduce((sum, p) => sum + p.sells24h, 0);
  const tradersSum = pools.reduce((sum, p) => sum + p.uniqueTraders24h, 0);
  const hasFlow = pools.some((p) => p.buys24h + p.sells24h > 0 || (p.volume24hUsd ?? 0) > 0);
  const turnover = hasFlow && totalLiquidity > 0 ? volumeSum / totalLiquidity : null;
  return {
    liquidityUsd: withReserve.length ? totalLiquidity : null,
    topPoolLiquidityUsd: deepest?.reserveUsd ?? null,
    poolCount: pools.length,
    volume24hUsd: hasFlow ? volumeSum : deepest?.volume24hUsd ?? null,
    buys24h: hasFlow ? buysSum : deepest?.buys24h ?? null,
    sells24h: hasFlow ? sellsSum : deepest?.sells24h ?? null,
    uniqueTraders24h: hasFlow ? tradersSum : deepest?.uniqueTraders24h ?? null,
    fdvUsd: deepest?.fdvUsd ?? null,
    turnover: turnover !== null ? round1(turnover) : null,
    oldestPoolAgeHours: oldest ? round1(oldest.ageMinutes / 60) : null,
    cgPriceUsd: cgPrice,
    cgPriceUpdatedAt,
    gtScore: gt.score,
    gtVerified: gt.verified,
  };
}

export function scoreToken(input: ScoreInput): ScoreOutput {
  const { tokenInfo, holders, mintAccount, pools, stats, quote, referenceQuote, execution, sourceOk } = input;
  const checks: Check[] = [];
  const hardBlocks: string[] = [];
  const advisories: string[] = [];

  // ---------------------------------------------------------------- 1. Authorities (18)
  const authorityWeight = 18;
  let authorityEarned = authorityWeight;
  const authorityStatus: CheckStatus = 'pass';
  const authEvidence: Check['evidence'] = [];
  const freezeOnChain = mintAccount?.freezeAuthority ?? null;
  const mintOnChain = mintAccount?.mintAuthority ?? null;
  const freezeCg = tokenInfo?.freezeAuthorityFlag ?? 'unknown';
  const mintCg = tokenInfo?.mintAuthorityFlag ?? 'unknown';

  if (!mintAccount) {
    authorityEarned = authorityWeight * 0.35;
    authEvidence.push({ label: 'On-chain mint account', value: 'Unavailable — Solana RPC did not return this mint', hint: 'Cannot verify authorities' });
    if (freezeCg !== 'unknown' || mintCg !== 'unknown') {
      authEvidence.push({ label: 'CoinGecko authority snapshot', value: `mint=${mintCg}, freeze=${freezeCg}` });
    }
    advisories.push('Authority checks are unverified: the Solana RPC call failed, so this token cannot be cleared with high confidence.');
  } else {
    authEvidence.push({
      label: 'Mint authority',
      value: mintOnChain ? `${mintOnChain.slice(0, 8)}…${mintOnChain.slice(-4)} (active)` : 'revoked (null)',
      hint: mintOnChain ? 'Supply can still be inflated' : 'Supply is fixed',
    });
    authEvidence.push({
      label: 'Freeze authority',
      value: freezeOnChain ? `${freezeOnChain.slice(0, 8)}…${freezeOnChain.slice(-4)} (active)` : 'revoked (null)',
      hint: freezeOnChain ? 'Issuer can freeze your token account — you may be unable to sell' : 'No one can freeze your balance',
    });
    authEvidence.push({ label: 'Token program', value: `${mintAccount.programLabel} (${mintAccount.program.slice(0, 6)}…)` });
    if (mintOnChain) authorityEarned -= 7;
    if (freezeOnChain) authorityEarned -= 9;

    const extNames = mintAccount.extensions.map((e) => e.name);
    const frozenDefault = mintAccount.extensions.find((e) => e.name === 'defaultAccountState');
    if (frozenDefault) {
      const note = frozenDefault.note || '';
      const isFrozen = /frozen/i.test(note);
      authEvidence.push({ label: 'Extension · defaultAccountState', value: note });
      if (isFrozen) {
        authorityEarned -= 8;
        hardBlocks.push('Token-2022 default account state is frozen — new holders can receive tokens they cannot transfer.');
      }
    }
    for (const ext of mintAccount.extensions) {
      if (ext.name === 'permanentDelegate') {
        authorityEarned -= 6;
        authEvidence.push({ label: 'Extension · permanentDelegate', value: ext.note || 'present' });
        advisories.push('Permanent delegate is enabled: a third party can move or burn holder balances at any time.');
      } else if (ext.name === 'transferHook') {
        const hasProgram = Boolean(ext.note && !/no program/i.test(ext.note));
        if (hasProgram) {
          authorityEarned -= 3;
          authEvidence.push({ label: 'Extension · transferHook', value: ext.note || 'present' });
        }
      } else if (ext.name === 'transferFeeConfig') {
        const bps = /(\d+\.\d+)%/.exec(ext.note || '');
        const pct = bps ? Number(bps[1]) : 0;
        if (pct > 0) {
          authorityEarned -= 2;
          authEvidence.push({ label: 'Extension · transferFeeConfig', value: ext.note || 'present' });
          advisories.push(`Transfer fee ${pct.toFixed(2)}% is charged on every buy and sell.`);
        }
      } else if (ext.name === 'mintCloseAuthority') {
        authEvidence.push({ label: 'Extension · mintCloseAuthority', value: 'mint can be closed by its authority' });
      }
    }
    if (extNames.length === 1 && extNames[0] === 'metadataPointer') {
      authEvidence.push({ label: 'Extensions', value: 'metadataPointer only (informational)' });
    }
    if (freezeCg !== 'unknown' && freezeOnChain !== null && freezeCg !== (freezeOnChain ? 'yes' : 'no')) {
      advisories.push('CoinGecko and the Solana RPC disagree on the freeze authority — the on-chain account is treated as authoritative.');
    }
    if (mintOnChain && freezeOnChain) {
      if ((stats.liquidityUsd ?? 0) < 250_000) {
        hardBlocks.push('Issuer retains BOTH mint and freeze authority: supply can be inflated and your account frozen.');
      } else {
        advisories.push('Issuer keeps both mint and freeze authority. This is a centralized asset — your balance can be frozen or diluted by its issuer.');
      }
    }
  }
  authorityEarned = clamp(round1(authorityEarned), 0, authorityWeight);
  checks.push({
    id: 'authorities',
    title: 'Mint & freeze authority',
    weight: authorityWeight,
    earned: authorityEarned,
    status: !mintAccount ? 'unknown' : statusFromRatio(authorityEarned, authorityWeight),
    summary: !mintAccount
      ? 'Unverified — Solana RPC unavailable'
      : mintOnChain && freezeOnChain
        ? 'Dangerous: both authorities are live'
        : mintOnChain || freezeOnChain
          ? 'One authority is still live'
          : 'Both authorities revoked — supply is fixed and balances cannot be frozen',
    evidence: authEvidence,
    sourceKeys: ['rpc:mint', 'cg:info'],
  });
  void authorityStatus;

  // ---------------------------------------------------------------- 2. Holder concentration (18)
  const holderWeight = 18;
  let holderEarned = holderWeight;
  const holderEvidence: Check['evidence'] = [];
  const top10 = holders.top10Pct;
  // For a large, verified asset, top-wallet dominance is mostly exchange and
  // custody wallets rather than a coordinated insider cluster — flag it, don't
  // treat it as a scam signal.
  const largeCap = Boolean(tokenInfo?.gtVerified) && (stats.fdvUsd ?? 0) >= 100_000_000;
  if (top10 === null) {
    holderEarned = holderWeight * 0.35;
    holderEvidence.push({ label: 'Top-10 concentration', value: 'Not indexed yet', hint: 'CoinGecko has no holder distribution for this token' });
    advisories.push('Holder distribution is not indexed yet (typical for a token minutes old). Concentration risk stays unverified.');
  } else {
    if (top10 <= 20) holderEarned = 18;
    else if (top10 <= 35) holderEarned = 14;
    else if (top10 <= 50) holderEarned = 8;
    else if (top10 <= 65) holderEarned = 3;
    else holderEarned = 0;
    holderEvidence.push({
      label: 'Top-10 wallets',
      value: `${top10.toFixed(2)}% of supply`,
      hint: holders.excluded.length ? `${holders.excluded.length} protocol/pool wallet(s) excluded` : undefined,
    });
    if (holders.top1Pct !== null) {
      holderEvidence.push({ label: 'Largest wallet', value: `${holders.top1Pct.toFixed(2)}%${holders.top1Address ? ` · ${holders.top1Address.slice(0, 6)}…${holders.top1Address.slice(-4)}` : ''}` });
      if (holders.top1Pct > 20) {
        holderEarned -= 3;
        advisories.push(`A single wallet holds ${holders.top1Pct.toFixed(1)}% of supply — one seller can move the price against you.`);
      }
    }
    if (tokenInfo?.holdersCount) holderEvidence.push({ label: 'Holder count', value: tokenInfo.holdersCount.toLocaleString('en-US') });
    if (holders.excluded.length) {
      holderEvidence.push({
        label: 'Excluded wallets',
        value: holders.excluded
          .slice(0, 3)
          .map((e) => `${e.label || 'pool'} ${e.percentage.toFixed(1)}%`)
          .join(', '),
      });
    }
    const devPct = tokenInfo?.developer.holdingPct ?? null;
    if (devPct !== null) {
      holderEvidence.push({ label: 'Developer holding', value: `${devPct.toFixed(2)}%` });
      if (devPct > 10) {
        holderEarned -= 3;
        advisories.push(`Developer wallet holds ${devPct.toFixed(1)}% of supply.`);
      }
    }
    if (top10 > 60 && !largeCap) {
      hardBlocks.push(`Top-10 wallets control ${top10.toFixed(1)}% of supply — extreme concentration.`);
    } else if (largeCap && top10 > 35) {
      advisories.push('Top-10 wallets hold a large share, but for a verified large-cap this is mainly exchange and custody wallets rather than a single insider cluster.');
    }
    if (largeCap) holderEarned = Math.max(holderEarned, 8);
  }
  holderEarned = clamp(round1(holderEarned), 0, holderWeight);
  checks.push({
    id: 'holders',
    title: 'Holder concentration',
    weight: holderWeight,
    earned: holderEarned,
    status: top10 === null ? 'unknown' : statusFromRatio(holderEarned, holderWeight),
    summary:
      top10 === null
        ? 'Unverified — holder distribution not indexed'
        : top10 <= 20
          ? 'Broad distribution, no dominant wallet'
          : top10 <= 50
            ? 'Moderately concentrated'
            : 'Highly concentrated supply',
    evidence: holderEvidence,
    sourceKeys: ['cg:holders', 'cg:info'],
  });

  // ---------------------------------------------------------------- 3. Liquidity depth (22)
  const liqWeight = 22;
  let liqEarned = liqWeight;
  const liq = stats.liquidityUsd;
  const topPool = stats.topPoolLiquidityUsd;
  const liqEvidence: Check['evidence'] = [];
  if (liq === null || liq <= 0) {
    liqEarned = liqWeight * 0.35;
    liqEvidence.push({ label: 'Liquidity', value: 'No priced pools found', hint: 'CoinGecko returned no pool with reserve data' });
    advisories.push('No pool with measurable liquidity was found — a buy may be impossible to exit.');
  } else {
    if (liq >= 500_000) liqEarned = 22;
    else if (liq >= 150_000) liqEarned = 19;
    else if (liq >= 50_000) liqEarned = 15;
    else if (liq >= 15_000) liqEarned = 10;
    else if (liq >= 5_000) liqEarned = 5;
    else if (liq >= 1_500) liqEarned = 2;
    else liqEarned = 0;

    liqEvidence.push({ label: 'Total liquidity', value: fmtUsd(liq), hint: `summed across ${stats.poolCount} pool(s)` });
    liqEvidence.push({ label: 'Deepest pool', value: `${fmtUsd(topPool)} · ${pools.find((p) => p.reserveUsd === topPool)?.dex || 'unknown DEX'}` });
    if (stats.fdvUsd !== null && liq > 0) {
      const ratio = stats.fdvUsd / liq;
      liqEvidence.push({ label: 'FDV / liquidity', value: `${ratio.toFixed(1)}×`, hint: 'how many times the entire pool would need to turn over to absorb the valuation' });
      if (ratio > 25 && liq < 150_000) {
        liqEarned = Math.min(liqEarned, 12);
        advisories.push(`FDV is ${ratio.toFixed(0)}× the available liquidity — paper valuation far exceeds what the pool can absorb.`);
      }
    }
    if (liq < 3_000) {
      hardBlocks.push(`Liquidity is only ${fmtUsd(liq)} — below the $3k floor; a normal ticket would crater the price.`);
    }
  }
  liqEarned = clamp(round1(liqEarned), 0, liqWeight);
  checks.push({
    id: 'liquidity',
    title: 'Liquidity depth',
    weight: liqWeight,
    earned: liqEarned,
    status: liq === null ? 'unknown' : statusFromRatio(liqEarned, liqWeight),
    summary: liq === null ? 'Unverified — no pool data' : `$${Math.round(liq).toLocaleString('en-US')} of pooled liquidity`,
    evidence: liqEvidence,
    sourceKeys: ['cg:pools'],
  });

  // ---------------------------------------------------------------- 4. Trade quality (14)
  const tradeWeight = 14;
  let tradeEarned = tradeWeight;
  const tradeEvidence: Check['evidence'] = [];
  const buys = stats.buys24h;
  const sells = stats.sells24h;
  const traders = stats.uniqueTraders24h;
  if (buys === null || sells === null) {
    tradeEarned = tradeWeight * 0.35;
    tradeEvidence.push({ label: '24h trades', value: 'No trade data in the deepest pool' });
  } else {
    const total = buys + sells;
    const buyShare = total > 0 ? buys / total : 0.5;
    tradeEvidence.push({ label: '24h buys / sells', value: `${buys} / ${sells}`, hint: `${(buyShare * 100).toFixed(0)}% buys across all pools` });
    if (traders !== null) tradeEvidence.push({ label: 'Unique traders (24h)', value: traders.toLocaleString('en-US') });
    if (stats.volume24hUsd !== null) tradeEvidence.push({ label: '24h volume', value: fmtUsd(stats.volume24hUsd) });
    if (stats.turnover !== null) tradeEvidence.push({ label: 'Volume / liquidity', value: `${stats.turnover}×`, hint: 'very high turnover often signals churn or wash trading' });

    if (total < 10) {
      tradeEarned -= 5;
      advisories.push('Almost no trading history in the deepest pool (under 10 trades in 24h).');
    }
    if (traders !== null && traders < 15) tradeEarned -= 4;
    else if (traders !== null && traders < 40) tradeEarned -= 2;
    if (buyShare > 0.95 && (traders ?? 0) < 30) {
      tradeEarned -= 3;
      advisories.push('Almost every trade is a buy with very few distinct wallets — consistent with wash trading or a controlled launch.');
    }
    if (buyShare < 0.35) {
      tradeEarned -= 2;
      advisories.push('Sells dominate 24h flow — holders are exiting faster than buyers arrive.');
    }
    if (stats.turnover !== null && stats.turnover > 60) {
      tradeEarned -= 5;
      advisories.push(`24h volume is ${stats.turnover}× the pool reserve — extreme churn (possible wash trading).`);
    } else if (stats.turnover !== null && stats.turnover > 30) {
      tradeEarned -= 3;
    }
  }
  tradeEarned = clamp(round1(tradeEarned), 0, tradeWeight);
  checks.push({
    id: 'trades',
    title: 'Trading health',
    weight: tradeWeight,
    earned: tradeEarned,
    status: buys === null ? 'unknown' : statusFromRatio(tradeEarned, tradeWeight),
    summary:
      buys === null
        ? 'Unverified — no trade data'
        : `${(buys ?? 0) + (sells ?? 0)} trades in 24h across ${traders ?? '?'} wallet interactions in ${stats.poolCount} pool(s)`,
    evidence: tradeEvidence,
    sourceKeys: ['cg:pools'],
  });

  // ---------------------------------------------------------------- 5. Price integrity / execution (16)
  const priceWeight = 16;
  let priceEarned = priceWeight;
  const priceEvidence: Check['evidence'] = [];
  const cgPrice = stats.cgPriceUsd;
  const refPrice = input.refPriceUsd;
  const spread =
    cgPrice && refPrice && cgPrice > 0 ? ((refPrice - cgPrice) / cgPrice) * 100 : null;
  const impact = quote?.priceImpactPct ?? null;

  priceEvidence.push({ label: 'CoinGecko onchain price', value: cgPrice !== null ? `$${cgPrice.toPrecision(6)}` : 'n/a' });
  if (refPrice !== null) priceEvidence.push({ label: 'Jupiter reference price (0.01 SOL)', value: `$${refPrice.toPrecision(6)}` });
  if (spread !== null) priceEvidence.push({ label: 'Cross-source spread', value: fmtPct(spread), hint: 'Jupiter executable price vs CoinGecko pool price' });
  if (impact !== null) priceEvidence.push({ label: `Price impact @ ${input.amountSol} SOL`, value: `${impact.toFixed(2)}%` });
  if (quote) priceEvidence.push({ label: 'Route', value: quote.routeLabels.length ? quote.routeLabels.join(' → ') : `${quote.routeHops} hop(s)` });

  if (refPrice === null) {
    priceEarned = priceWeight * 0.35;
    advisories.push('No executable Jupiter route was returned — the listed price cannot be validated against a real quote.');
  } else {
    if (spread !== null) {
      const absSpread = Math.abs(spread);
      if (absSpread > 10) priceEarned -= 12;
      else if (absSpread > 4) priceEarned -= 7;
      else if (absSpread > 1.5) priceEarned -= 3;
      if (absSpread > 15) hardBlocks.push(`Executable price differs from CoinGecko's pool price by ${absSpread.toFixed(1)}% — the quote is not trustworthy.`);
    }
    if (impact !== null) {
      if (impact > 5) priceEarned -= 8;
      else if (impact > 3) priceEarned -= 7;
      else if (impact > 1) priceEarned -= 3;
      if (impact > 8) hardBlocks.push(`A ${input.amountSol} SOL order moves the price ${impact.toFixed(1)}% — the ticket is far too large for this pool.`);
    }
  }
  priceEarned = clamp(round1(priceEarned), 0, priceWeight);
  checks.push({
    id: 'price',
    title: 'Price integrity & execution',
    weight: priceWeight,
    earned: priceEarned,
    status: refPrice === null ? 'unknown' : statusFromRatio(priceEarned, priceWeight),
    summary:
      refPrice === null
        ? 'Unverified — no route'
        : spread !== null && Math.abs(spread) > 3
          ? `Quoted price is ${fmtPct(spread)} vs CoinGecko — expensive fill`
          : `Executable at market price (impact ${(impact ?? 0).toFixed(2)}%)`,
    evidence: priceEvidence,
    sourceKeys: ['cg:price', 'jup:quote'],
  });

  // ---------------------------------------------------------------- 6. Market maturity (12)
  const maturityWeight = 12;
  let maturityEarned = 0;
  const maturityEvidence: Check['evidence'] = [];
  const ageH = stats.oldestPoolAgeHours;
  if (ageH !== null) {
    if (ageH >= 720) maturityEarned += 4;
    else if (ageH >= 168) maturityEarned += 3;
    else if (ageH >= 24) maturityEarned += 2;
    else if (ageH >= 1) maturityEarned += 1;
    maturityEvidence.push({
      label: 'Pool age',
      value: ageH >= 24 ? `${(ageH / 24).toFixed(1)} days` : `${ageH.toFixed(1)} hours`,
      hint: 'oldest pool tracked by CoinGecko',
    });
  }
  const gt = tokenInfo?.gtScore ?? null;
  if (gt !== null) {
    if (gt >= 70) maturityEarned += 3;
    else if (gt >= 45) maturityEarned += 2;
    else if (gt >= 20) maturityEarned += 1;
    maturityEvidence.push({ label: 'GT Score', value: gt.toFixed(1), hint: 'CoinGecko/GeckoTerminal trust score (0–100)' });
  }
  if (tokenInfo?.gtVerified) {
    maturityEarned += 1;
    maturityEvidence.push({ label: 'GT verified', value: 'yes' });
  }
  if (tokenInfo?.meta.coingeckoCoinId) {
    maturityEarned += 2;
    maturityEvidence.push({ label: 'Listed on CoinGecko', value: tokenInfo.meta.coingeckoCoinId });
  } else {
    maturityEvidence.push({ label: 'CoinGecko listing', value: 'not listed (onchain data only)' });
  }
  const socialCount = [tokenInfo?.meta.twitter, tokenInfo?.meta.telegram, tokenInfo?.meta.discord, tokenInfo?.meta.websites.length ? 'site' : null].filter(Boolean).length;
  if (socialCount >= 2) maturityEarned += 2;
  else if (socialCount === 1) maturityEarned += 1;
  maturityEvidence.push({ label: 'Social footprint', value: socialCount ? `${socialCount} channel(s)` : 'none found' });
  if ((tokenInfo?.meta.description?.length ?? 0) >= 150) maturityEarned += 1;
  if (tokenInfo?.spoofedName) {
    maturityEarned -= 2;
    advisories.push('Token name/symbol contains bidirectional or zero-width characters — a known trick to make a fake token look like a real one.');
  }
  maturityEarned = clamp(round1(maturityEarned), 0, maturityWeight);
  checks.push({
    id: 'maturity',
    title: 'Market maturity',
    weight: maturityWeight,
    earned: maturityEarned,
    status: statusFromRatio(maturityEarned, maturityWeight),
    summary:
      ageH !== null && ageH < 1
        ? 'Brand-new pool — no track record'
        : tokenInfo?.meta.coingeckoCoinId
          ? 'Established listing with verified metadata'
          : 'Young / unlisted token',
    evidence: maturityEvidence,
    sourceKeys: ['cg:info', 'cg:pools'],
  });

  // ---------------------------------------------------------------- Verdict
  let score = Math.round(checks.reduce((sum, c) => sum + c.earned, 0));
  score = clamp(score, 0, 100);
  let verdict: Verdict = score >= 80 ? 'PASS' : score >= 55 ? 'CAUTION' : 'BLOCKED';

  const knownSources = Number(sourceOk.coingecko) + Number(sourceOk.solana) + Number(sourceOk.jupiter);
  const confidence: ScoreOutput['confidence'] = knownSources === 3 ? 'high' : knownSources === 2 ? 'medium' : 'low';
  if (!sourceOk.solana || !sourceOk.coingecko || !sourceOk.jupiter) {
    if (verdict === 'PASS') verdict = 'CAUTION';
    advisories.push('A data source was unavailable for this audit, so a full PASS is not issued.');
  }

  if (hardBlocks.length > 0) {
    verdict = 'BLOCKED';
    score = Math.min(score, 49);
  }

  const recMax = topPool !== null && topPool > 0 ? topPool * 0.02 : null;
  if (recMax !== null && execution?.amountUsd && execution.amountUsd > recMax) {
    advisories.push(
      `Ticket size ${fmtUsd(execution.amountUsd)} exceeds 2% of the deepest pool (${fmtUsd(recMax)}). Consider splitting the order.`,
    );
  }

  return { score, verdict, checks, hardBlocks, advisories, confidence };
}
