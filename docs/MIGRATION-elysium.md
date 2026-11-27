# Moving Nine2Five to Elysium

Elysium is Kinetiq's L2 on Hyperliquid: an Arbitrum Orbit chain that settles to HyperEVM, with HYPE
as gas. Mainnet opened 9 November 2026. This file is what has to change, what must not, and what is
still unanswered. Written against the docs as read on 27 November 2026 — check anything marked
**OPEN** before you spend gas on it.

## The short version

The contracts are already portable. The economics are not.

`Nine2Five.sol` and `StockDrop.sol` take the token and the asset catalogue as constructor arguments
and hardcode neither, so neither contract contains a single Robinhood-Chain-specific line. What is
chain-specific lives in `contracts/script/Deploy.s.sol`, `src/chain.js`, and the prose.

The two things that do not survive the move are **Pons** — which created `$925` and pays a creator
fee into the reward pool — and **USDG**. Both need replacing before anything is deployed.

## 1. What does not change

**The contracts compile and behave unchanged.** Elysium runs ArbOS 61, which Kinetiq describes as
stock, off-the-shelf. Solidity compiles as it does on any Orbit chain, and Foundry, viem and the
anvil-fork tests all work the way they already do here.

**No `block.number` anywhere.** This is the one that usually breaks a port to an Arbitrum chain:
`block.number` there returns the *settlement* chain's block height, not the L2's, so anything
counting L2 blocks silently measures the wrong clock. Nine2Five never asks. Every deadline in both
contracts — `EPOCH`, `refurbishedAt`, `CHALLENGE_DELAY`, `WITHDRAW_DELAY`, `lastPublishAt` — is
`block.timestamp`, which is ordinary L2 wall-clock time. `EPOCH = 1 days` means the same day it
meant before, and 100 ms blocks change nothing about it.

**The drop mechanism is untouched.** `StockDrop`'s roots are computed off chain and the proofs ship
as a static file, so `tools/publish-drops.mjs` and the publisher workflow carry over as they are.

**The wallet's chain check needs no edit.** `src/wallet.js` derives `CHAIN_HEX` from `rh.id`, so
changing the id in one place gives `0x1863d` everywhere.

## 2. What must change

### 2.1 The chain definition — `src/chain.js`

| Field | Now | Elysium |
| --- | --- | --- |
| `id` | 4663 | **99901** (testnet 99801) |
| `name` | Robinhood Chain | Elysium |
| `nativeCurrency` | Ether / ETH | **HYPE**, 18 decimals |
| `rpcUrls` | `robinhood-rpc.publicnode.com` | `https://rpc.elysium.kinetiq.xyz` |
| `blockExplorers` | `robinhoodchain.blockscout.com` | `https://elysium.kinetiq.xyz/explorer` |

**Do not confuse the chain ids.** 999 and 998 are HyperEVM mainnet and testnet — the chain Elysium
*settles to*, not Elysium. And 1338/1339 belong to an unrelated chain that is also called Elysium.
Three different things answer to that name; only 99901 is this one.

The public RPC is shared by every user. Use Alchemy or QuickNode for anything the app depends on.

The exported symbol is `rh` and is imported by `wallet.js` and `mining.js`. Rename it or leave it;
leaving it is one less diff, renaming it is one less lie in the code.

### 2.2 The asset catalogue — `Deploy.s.sol` and `ASSET_NAMES`

Four addresses are hardcoded in `Deploy.s.sol` and mirrored in `src/chain.js`. Every one of them is
a Robinhood Chain address and none of them exists on Elysium.

| Tier | Now | Elysium |
| --- | --- | --- |
| 1 | `address(0)` — native ETH | `address(0)` — now native **HYPE** |
| 1 | USDG `0x5fc5…1d168`, 6 decimals | **USDC `0xb47c4C8F73F009CC0C0d3f92B388d13E293F0B65`** |
| 2 | MSFT `0xe932…2e74` | **OPEN** — see §3.1 |
| 3 | AAPL `0xaf3d…93f9` | **OPEN** |
| 4 | NVDA `0xd060…9eec` | **OPEN** |
| 5 | nothing, by design | leave empty; new listings go in through `setAsset` |

Two notes on the stablecoin swap. Confirm **USDC's decimals on Elysium** before touching
`ASSET_NAMES` or `tools/fund-pool.mjs`: USDG is 6, and the drop amounts are computed against that
figure. And Kinetiq warns in its own docs that look-alike tokens exist — check the address against
`https://elysium.kinetiq.xyz/docs/contract-addresses` rather than against a block explorer search.

The tier-1 native slot stops meaning "paid in ether" and starts meaning "paid in HYPE". That is a
copy change in the app, the landing page and `docs/PROTOCOL.md`, not a contract change.

### 2.3 `$925` has no launchpad here

`$925` was to be created by Pons, and `TOKEN_925` is immutable in the Nine2Five constructor. Pons
does not exist on Elysium. Three ways out, in order of how little they cost:

1. **Deploy a plain fixed-supply ERC-20.** No launchpad, no creator fee, full control of supply.
   Simplest, and the office does not care where the token came from — it only ever reads balances
   and burns fees.
2. **Launch on Volta**, the Uniswap v4 launchpad already running on Elysium. Closest to the Pons
   model, and the one that might reproduce a creator fee.
3. **Launch on Uniswap v4 directly** — but see §3.2, because Uniswap's presence is not confirmed.

Whichever is chosen, **the reward pool loses one of its two funding legs.** `NOTES-reward-math.md`
budgets $200 a week from the dev *and* from the creator fee `$925` earns on Pons. Drop Pons and the
dev carries the whole $200 unless something replaces it. One candidate: Kinetiq has committed **25%
of Elysium's sequencer revenue to builders whose applications drive network activity**. That is a
different shape of income — recurring, usage-linked, no token sale — and it is worth reading the
terms before assuming it fills the gap.

### 2.4 Deployment plumbing

- `.env.deploy.example`: `RH_RPC` becomes the Elysium RPC, and the deployer needs **HYPE**, not ETH.
  HYPE bridges 1:1 from HyperEVM; there is no wrapper.
- `tools/deploy.ps1`, `fund-pool.mjs`, `record-deploy.mjs`: every RPC and chain-id reference.
- `LAUNCH.md` asserts chain 4663 and quotes **4,858,758 gas, about 0.0002 ETH at 0.04 gwei**. Both
  the chain guard and the estimate have to be redone — Elysium prices gas in HYPE and targets 300M
  gas/second, so the old figure means nothing.
- Testnet first. Chain 99801, and QuickNode runs a faucet at
  `https://faucet.quicknode.com/elysium/testnet` — one claim per 12 hours, and the wallet must
  already hold some HYPE on Hyperliquid mainnet to qualify.

### 2.5 Prose

`landing/index.html` (and the built `landing/nine2five.html`), `docs/PROTOCOL.md`,
`contracts/NOTES-desk-tiers.md` and `contracts/NOTES-reward-math.md` all name Robinhood Chain, chain
id 4663, the Blockscout explorer, USDG and Pons. The landing page's spec list is the worst of it —
it states the network and chain id as fact in three places.

## 3. Open questions — resolve these before building

### 3.1 Can Elysium contracts actually hold tokenised stock? **This is the blocker.**

Tiers 2, 3 and 4 pay in tokenised equities. Those exist in the Hyperliquid ecosystem — xStocks has
equity tokens on HyperCore spot, and EQX Labs is bringing eleven more including AAPL, NVDA and TSLA,
quoted against USDC. The ticker convention even matches what this project already uses: `NVDAx`,
`QQQx`, `SPYx`.

But they live on **HyperCore**, the order book — not as ERC-20s on Elysium. `StockDrop` transfers
ERC-20s. Until there is a path, the top three tiers have nothing to pay out and an upgrade buys
nothing, which is the whole product.

Three things to check, in order:

1. Is there a canonical ERC-20 representation of any xStocks/EQX equity **on Elysium**? If yes, this
   is just three more addresses and the migration is done.
2. If not, does the **HyperCore read precompile + `ElysiumCoreWriter`** close the gap? They ship in
   an ArbOS upgrade Kinetiq dates at about four weeks after mainnet — roughly 7 December 2026,
   though that is arithmetic from the launch date, not a published date. With them, a contract can
   read full order-book depth and oracle/mark/spot prices, and emit order intents that a keeper
   signs as a trade-only HyperCore API agent.
3. If neither, **ship tier 1 only** — HYPE and USDC — and register the equities through `setAsset`
   at tier 5 when a path appears. `StockDrop` was built for exactly this: tier 5 is deliberately
   empty so post-launch listings have somewhere to land. The office still works; it just pays in two
   assets instead of five until then.

Option 3 is the one that lets you build now.

### 3.2 Is Uniswap really deployed on Elysium?

News coverage says Uniswap v2, v3 and v4 went live on day one. Kinetiq's own contract-addresses page
lists Multicall3, Permit2, CreateX, Safe, WHYPE and USDC — and **no Uniswap at all**. One of the two
is wrong.

It matters here because `NOTES-reward-math.md` assumes the weekly USDC top-up gets converted into
stock to fill the tiers, and that conversion needs a venue. Verify on the explorer before planning
around it.

### 3.3 The data is attested, not proven

Worth recording even though Nine2Five does not read prices on chain today: HyperCore publishes no
state roots or proofs, so anything the precompile returns is **attested by the sequencer**. If the
publisher ever moves its pricing on chain, that is the trust assumption it inherits.

Elysium also runs a single sequencer, permissioned validation, and a single data-availability server
operated by Conduit. Audits are described as coming after mainnet. None of this stops a deployment;
all of it belongs in whatever the landing page says about risk.

## 4. Suggested order

1. Point `src/chain.js` at **testnet 99801**, bridge a little HYPE, and deploy both contracts
   unchanged with a throwaway ERC-20 standing in for `$925`. This proves the toolchain in an
   afternoon and costs nothing.
2. Answer §3.1. It decides whether this launches with five tiers or two.
3. Decide how `$925` is created, and re-budget the pool without the Pons creator fee.
4. Rewrite the prose, re-estimate gas, then mainnet 99901.

Do not touch anything already live on Robinhood Chain until step 1 has actually run.
