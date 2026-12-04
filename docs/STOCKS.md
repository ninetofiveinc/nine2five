# Paying desks in tokenised stock

**Status, 4 December 2026: ready to switch on. Nothing is registered, bought or funded yet.**

Levels 3, 4 and 5 were built to pay an asset each and have paid nothing since launch. This is the
work that fills them, with wrapped xStocks. No contract changes and no redeploy: the owner registers
each stock on the reward pool, the pool is funded with it, and the page and the daily draw both pick
it up from the contract.

## The three stocks

| Tier | Ticker | What it is | On Elysium |
| --- | --- | --- | --- |
| 3 | `wNVDAx` | Wrapped NVIDIA xStock | `0x11265018bF2d5a99fb71EFaE73aD670203C1dF44` |
| 4 | `wQQQx` | Wrapped Nasdaq xStock | `0x9039Ebd84eE2a0e198EB265E692390762995872C` |
| 5 | `wSPYx` | Wrapped SP500 xStock | `0x437c847644ff22Cbcf0eA56896aA25504Aad93b4` |

All three have 18 decimals. The tier is a choice, not a property: `tools/set-asset.mjs` takes
another one, and the page shows whatever tier the contract ends up holding.

The single source for these addresses is [`src/assets.js`](../src/assets.js). The page, the
publisher and the tools read that file; nothing else carries an address.

### Why the wrapped form

A plain xStock rebases: when a dividend lands its `balanceOf` goes up by a multiplier. The reward
pool counts what it owes in fixed amounts, so a balance that moves under it would leave the books
and the balance disagreeing. The wrapped form is an ERC-4626 share of the same stock that never
rebases. The dividend shows up in what a share is worth instead (one `wNVDAx` was 1.0028 `NVDAx` on
4 December), which is what a pool can hold.

## What was checked, and how to check it again

| Claim | How it was checked | Check again with |
| --- | --- | --- |
| The Elysium tokens are the canonical bridge's copies of the HyperEVM wrappers | Each Elysium token's `l1Address()` names its parent; the HyperEVM gateway's `calculateL2TokenAddress(parent)` maps back to it | `node tools/set-asset.mjs wNVDAx` (re-reads the parent on every run) |
| The wrappers hold the stock they name | `asset()` on each wrapper is the xStock (`NVDAx` `0xc845…849d`, `QQQx` `0xa753…50af`, `SPYx` `0x90A2…dD48`), and the xStock's balance of the wrapper equals the wrapper's `totalAssets()` | read on HyperEVM |
| Those are Backed's xStocks | The same three addresses hold `NVIDIA xStock`, `Nasdaq xStock` and `SP500 xStock` on Ethereum and Arbitrum; the wrapper and the stock share an owner on HyperEVM | read on each chain |
| The reward pool can take them in and pay them out whole | The owner registers each, half a share is moved out of Uniswap's own reserves, funded, published and claimed; every hop must deliver exactly what was sent | `forge test --match-contract ForkTest --fork-url https://rpc.elysium.kinetiq.xyz` |
| The publisher draws and roots them correctly | The real script was run against mainnet with one level-5 desk and the stocks answered as listed; its root equalled the contract's leaf and it committed exactly 4% of the bucket | `node tools/check-drops.mjs` covers the list and the ladder |
| They can be bought | A Uniswap v4 buy is quoted and then rehearsed through Multicall3 with the balance read on either side | `node tools/buy-stock.mjs wNVDAx 0.4` |

xStocks' own site does not print contract addresses in a form that could be read here, so the
provenance above rests on the chain: the wrapper, the stock inside it, and the same stock at the
same address on two other networks.

## Switching it on

Every command is a dry run until `--send` is added.

1. **Gas for the owner.** `setAsset` is the owner's alone and the owner wallet was generated empty.

   ```
   node tools/send-hype.mjs owner 0.01 --send
   ```

2. **Register the stocks.** This is the switch. The page shows the asset on its next read of the
   chain, and the next daily draw includes it.

   ```
   node tools/set-asset.mjs wNVDAx --send
   node tools/set-asset.mjs wQQQx --send
   node tools/set-asset.mjs wSPYx --send
   ```

3. **Buy and fund.** Buying prints the exact funding command for what arrived.

   ```
   node tools/buy-stock.mjs wNVDAx 0.4 --send
   node tools/fund-pool.mjs wNVDAx <what arrived>
   ```

4. **Then make the words agree.** Set `listed: true` on the three entries in `src/assets.js` so the
   sample floor shows them, and update the copy that still says levels 3 to 5 pay nothing:
   `README.md` (Known limits), `docs/PROTOCOL.md`, the landing page, `TIERS` in
   `public/watch.mjs`, and the tier notes in `tools/figures.mjs`.

Steps 2 and 3 can go in either order. A registered stock with an empty bucket pays nothing; a funded
stock that is not registered cannot be funded at all, because `fund` refuses an unlisted asset.

## How much to buy

Each bucket releases 4% of itself a day, and only to desks whose level opens it. Stock bought today
waits for a level-3 desk: with nobody seated it pays nobody, and it is not coming back out in a
hurry either, since the owner's withdrawal has a 48-hour delay.

A dry run of `tools/publish-drops.mjs` prints what the next top-up should be split into, from the
levels actually on the floor. Follow that printout rather than a fixed ratio.

## Limits

- **One asset per desk per epoch.** A desk draws a single asset from the ones its level opens, so a
  level-5 desk is paid one of five each day, not all five.
- **The pools are small.** Each stock's HYPE pool held $10–20k a side on 4 December 2026.
  `tools/buy-stock.mjs` refuses a buy that moves the price more than 2%. For a larger top-up, buy on
  HyperEVM where the pools are deeper and bridge through the ERC-20 gateway.
- **The dollar figures on the page are read off those pools.** A single trade nudges them. They
  price a display; a desk is paid in the stock itself.
- **Who may hold an xStock is not the pool's to decide.** Backed states that xStocks are not
  intended for distribution in the United States, to US persons, or in other restricted
  jurisdictions, and that partner integrations are subject to an eligibility review
  ([docs.xstocks.fi](https://docs.xstocks.fi/), [xstocks.fi](https://xstocks.fi/)). The tokens
  themselves have no transfer restriction and the pool pays any address. Whether to tell holders,
  restrict the page, or talk to Backed first is a decision for the project, not something in this
  code.
