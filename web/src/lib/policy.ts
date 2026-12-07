export const GUARD_POLICY_WEIGHTS = [
  { id: 'authorities', label: 'Authorities', weight: 18, desc: 'Mint / freeze authority, Token-2022 delegate, hook and fee extensions' },
  { id: 'holders', label: 'Holders', weight: 18, desc: 'Top-10 supply concentration and developer holdings' },
  { id: 'liquidity', label: 'Liquidity', weight: 22, desc: 'Pooled USD depth, deepest pool and FDV-to-liquidity ratio' },
  { id: 'trades', label: 'Trades', weight: 14, desc: '24h buys/sells, unique wallets, volume turnover' },
  { id: 'price', label: 'Price', weight: 16, desc: 'Jupiter executable price vs CoinGecko pool price, impact at size' },
  { id: 'maturity', label: 'Maturity', weight: 12, desc: 'Pool age, GT score, CoinGecko listing, social footprint' },
];

export const HARD_BLOCKS = [
  'Mint and freeze authority both live on a pool with under $250k liquidity',
  'Token-2022 default account state frozen (a honeypot: you can buy but not sell)',
  'Liquidity below the $3,000 floor',
  'Round-trip price impact above 8% at the requested ticket size',
  'Jupiter executable price more than 15% away from the CoinGecko pool price',
  'Top-10 wallets controlling more than 60% of supply',
];
