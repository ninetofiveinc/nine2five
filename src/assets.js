// Every asset the reward pool can pay, in one place: the page, the drop publisher and the funding
// tools all read this list, so an address is typed once.
//
// The contract decides which of these is live. StockDrop.allowed(asset) and tierOf(asset) are set
// by the owner through setAsset, and both the page and the publisher ask the contract. `listed`
// here is only what was true when this file was last edited: it is what the sample floor draws,
// and what the live page shows until its first read of the chain replaces it. So adding an entry
// pays nobody, and registering one on chain needs no new build - the next sync picks it up. All
// five were listed on the pool on 4 December 2026, when the owner registered the three stocks.
//
// The three wrapped xStocks are the canonical Elysium bridge's copies (`address`) of the ERC-4626
// wrappers Backed deploys on HyperEVM (`parent`). Each was walked on chain from both ends on
// 4 December 2026: the Elysium token names its parent, the HyperEVM gateway maps the parent back
// to it, and the wrapper holds, share for share, the xStock it names - whose address is the one
// that token has on Ethereum and Arbitrum too. They are the wrapped form on purpose: a plain
// xStock rebases its balance when a dividend lands, and a pool that counts what it owes in fixed
// amounts cannot hold that. The wrapper keeps the balance still and lets the share price carry it.
//
// `pool` is the Uniswap v4 pool each trades in against native HYPE on Elysium (0.3%, spacing 60,
// no hook; the key was recovered from the PoolManager's Initialize event and hashed back). It is
// where tools/buy-stock.mjs buys and what the page prices the bucket by.
//
// ponytail: `samplePrice` is a round figure for the sample floor, not a quote. The live page prices
// from the pools instead; nothing is ever paid out at these numbers.
export const HYPE = '0x0000000000000000000000000000000000000000';

export const ASSETS = [
  { symbol: 'USDC', name: 'USD Coin', address: '0xb47c4C8F73F009CC0C0d3f92B388d13E293F0B65', decimals: 6, tier: 1, listed: true, stable: true, samplePrice: 1 },
  { symbol: 'HYPE', name: 'Hyperliquid', address: HYPE, decimals: 18, tier: 2, listed: true, samplePrice: 60 },
  {
    symbol: 'wNVDAx', name: 'NVIDIA xStock', address: '0x11265018bF2d5a99fb71EFaE73aD670203C1dF44', decimals: 18, tier: 3, listed: true, samplePrice: 144,
    parent: '0xa8ddb5Cd96b5222AFe198316E9A57CAA642850D5', pool: '0x3c916432c8fe3ad1faaee2223e8d1e3fb3a3894ce93218a86e69884efcc229dc',
  },
  {
    symbol: 'wQQQx', name: 'Nasdaq xStock', address: '0x9039Ebd84eE2a0e198EB265E692390762995872C', decimals: 18, tier: 4, listed: true, samplePrice: 655,
    parent: '0x4C1AE29c159838fC1b224636E28E086EB69101f7', pool: '0x8b7d407d46cf79729eb5c6e36d53b065feb5bab7c13ae87dbc6bd35b0a3220d2',
  },
  {
    symbol: 'wSPYx', name: 'SP500 xStock', address: '0x437c847644ff22Cbcf0eA56896aA25504Aad93b4', decimals: 18, tier: 5, listed: true, samplePrice: 735,
    parent: '0xE7E553Cd128F0011777323A0b44a7b96EA1CB540', pool: '0xd94125778d903b6eff55896e4b86a1a2ce62a38aca095a3e460d0b4cdc523a85',
  },
];

/// An asset by its ticker or its address, either in any case. Undefined for anything else.
export const assetBy = (key) => {
  const k = String(key ?? '').toLowerCase();
  return ASSETS.find((a) => a.symbol.toLowerCase() === k || a.address.toLowerCase() === k);
};
