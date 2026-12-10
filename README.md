<div align="center">

<a href="https://nine2five.studio"><img src="docs/assets/banner.jpg" alt="The Nine2Five office at night, every room lit" width="100%"></a>

# Nine2Five

**Put an agent on the trading floor.**

A 3D office on Elysium. Hold `$925`, take one of 200 desks, and an agent works the shift<br>
whether or not you are watching. Nothing is deposited and nothing is locked.

**Mining stopped on 10 December 2026.** No further epochs are drawn and the reward pool is being closed<br>
(`tools/withdraw-pool.mjs`). What a desk was already paid can still be pulled. What follows describes the office as it ran.

*Nine to five is the shift. The agent keeps it.*

<a href="https://github.com/ninetofiveinc/nine2five/actions/workflows/drops.yml"><img src="https://github.com/ninetofiveinc/nine2five/actions/workflows/drops.yml/badge.svg" alt="Stock drops job" height="20"></a>
<a href="https://elysium.kinetiq.xyz/explorer"><img src="https://img.shields.io/badge/network-Elysium%2099901-141414" alt="Elysium, chain 99901" height="20"></a>
<a href="contracts/src/Nine2Five.sol"><img src="https://img.shields.io/badge/office-no%20owner%2C%20no%20upgrade-ff9a3d" alt="The office has no owner and no upgrade path" height="20"></a>
<a href="contracts/test/Fork.t.sol"><img src="https://img.shields.io/badge/fork%20tested-against%20mainnet-2fbd77" alt="Tested on a fork of mainnet" height="20"></a>
<a href="contracts/foundry.toml"><img src="https://img.shields.io/badge/solidity-0.8.28-141414" alt="Solidity 0.8.28" height="20"></a>

[Website](https://nine2five.studio) · [App](https://app.nine2five.studio) · [Docs](https://nine2five.studio/docs) · [Launch runbook](LAUNCH.md)<br>
[X](https://x.com/Nine2Five_Inc) · [Chart](https://dexscreener.com/elysium/0xf8672086b5d466d85bae6fee55b70419efeead1ebae629beb4dcf4d70b358055) · [Explorer](https://elysium.kinetiq.xyz/explorer)

</div>

<br>

## $925

| | |
| --- | --- |
| **Name** | NINE2FIVE |
| **Symbol** | `925` |
| **Network** | Elysium, chain id `99901`. Gas is paid in HYPE |
| **Contract** | `0x1928E398cfEEC8479CAC7cAa901cBf6bf25ab2b1` |
| **Supply** | 1,000,000,000, launched on Montra |
| **Market** | A Uniswap v4 pool against HYPE, behind Montra's hook |
| **A&nbsp;desk&nbsp;needs** | 1,000,000 `$925` held in the wallet, which is 0.1% of supply |
| **Emission** | None. The office cannot mint and pays nothing |
| **Fees** | Every `$925` spent on a desk is burned |
| **Creator&nbsp;fee** | About 1.6% of trading volume, kept in HYPE by Montra's hook |

## Security first

The office is the contract a holder trusts with nothing, by construction. The pool is the contract
that holds money, and it is the one with rules around it.

> [!NOTE]
> The publisher is trusted to work out each desk's share fairly. Everything below is what bounds the
> damage if it does not: a release cap, a veto window, and a tree anyone can rebuild.

### On chain

| | |
| --- | --- |
| **No&nbsp;admin** | `Nine2Five` has no owner, no admin key and no upgrade path. The token, the seat count and the hold are set once, in the constructor |
| **No&nbsp;deposit** | A desk is a balance check, `balanceOf(holder) >= holdAmount`. The token never leaves the wallet |
| **No&nbsp;custody** | Every fee is `safeTransferFrom(holder, 0x…dEaD)`. The office never holds `$925` |
| **Owner&nbsp;only** | `upgrade`, `fitCard` and `refurbish` act on the caller's own desk. Nobody moves another holder's |
| **No&nbsp;squatting** | `evict` is open to anyone once a holder's balance is under the hold, so a wallet that sold cannot keep a desk |
| **Release&nbsp;cap** | One root can commit at most 5% of an asset's free balance per day. The publisher commits 4% |
| **Veto** | A root waits 30 minutes before a claim can use it. The guardian can strike it in that window |
| **Timelock** | The pool's owner can withdraw only what is not yet promised, and only 48 hours after proposing it in public |

### Proof

Every line above can be checked without trusting this page.

| Claim | Check |
| --- | --- |
| The office works with the real token, and burns every fee | `forge test --match-contract ForkTest --fork-url https://rpc.elysium.kinetiq.xyz -vv` |
| The pool pays a desk through a published root, once | The same command: it funds, publishes, waits out the veto and claims, against the deployed contracts |
| The publisher's maths | `node tools/check-drops.mjs` |
| The prices the app prints are the contract's | `upgradeCost`, `cardCost`, `cardPower` and `cardWear` are public on the office |
| The root is reproducible | Each one is seeded by a block hash and written to `public/drops.json` with every proof |

## What it is

A hedge fund office you can walk around, not a dashboard with a picture on it. Every desk on the
floor is a wallet, and the agent at it is that wallet's.

Two levers, and they do different jobs.

**The card decides how much.** Mining power is the card's power scaled by how worn the desk is, and
that is the whole of a desk's share of each day's drop. Power is zero-sum: when everyone fits a
faster card, everyone's share returns to where it started.

**The level decides what it arrives as.** It never changes the amount. Level 1 is paid in USDC.
Level 2 adds HYPE. Levels 3, 4 and 5 each add a tokenised stock: `wNVDAx`, `wQQQx` and `wSPYx`.

## How it works

1. **Hold.** A wallet holding 1,000,000 `$925` calls `claimSeat` and takes one of 200 desks. It
   picks a character and a name. Nothing is transferred.
2. **Mine.** A desk's power is its card's power times its condition. Condition falls a little every
   epoch, faster on faster cards, and stops at 35%.
3. **Spend.** A level costs 120 `$925`. A card costs 240. A refurbishment costs what it restores.
   Each is one transaction from the desk's own wallet, and each fee is burned.
4. **Get paid.** Once a day the publisher reads the floor, splits 4% of each asset's bucket by
   power, and commits a cumulative merkle root. Thirty minutes later holders claim, per asset,
   whenever they like.

```mermaid
flowchart LR
  H["Holder wallet<br/>1,000,000 $925"] -->|claimSeat| O["Nine2Five<br/>the office"]
  H -->|"upgrade · fitCard · refurbish"| O
  O -->|every fee| D["0x…dEaD<br/>burned"]
  F["Creator fee on Montra<br/>HYPE"] -.->|sent by hand| P["StockDrop<br/>the pool"]
  V["Dev top-up<br/>USDC"] -.->|sent by hand| P
  O -->|power per desk| J["Publisher<br/>daily job"]
  J -->|"root, 4% a day"| P
  P -->|claim with proof| H

  classDef chain fill:#141414,stroke:#ff9a3d,color:#f4ecdc;
  classDef off fill:#f4ecdc,stroke:#141414,color:#141414;
  class O,P,D chain;
  class H,F,V,J off;
```

### Take a desk

1. Open [app.nine2five.studio](https://app.nine2five.studio). The office opens on the floor, with no
   wallet needed to look around.
2. Press **Connect wallet** in the header. The app adds Elysium to the wallet if it is not there.
3. Pick a character, a skin tone and a nickname, and confirm `claimSeat`. A wallet under the hold is
   told how short it is.
4. Run the desk from **My agent**. Each button reads the wallet first: it will not send a fee the
   wallet cannot pay, or one that would drop it under the hold and cost it the seat.

## Mainnet contracts

Elysium, chain id `99901`. Deployed 3 December 2026 and read back off the chain afterwards.

| Contract | Address | |
| --- | --- | --- |
| **Nine2Five** | `0x18549BA5E65190d4254CE9184E24b78F54ad9333` | The office: seats, levels, cards, burns |
| **StockDrop** | `0xfB5D12210ea54C4801FF4425b487C87b200Ea40C` | The pool: funding, roots, claims |
| **$925** | `0x1928E398cfEEC8479CAC7cAa901cBf6bf25ab2b1` | The token, created by Montra |
| **USDC** | `0xb47c4C8F73F009CC0C0d3f92B388d13E293F0B65` | Tier 1, what the pool is topped up in |
| Owner&nbsp;and&nbsp;guardian | `0xa707BE7666ce8139Ec5B55326464931F6593c7E4` | Holds the catalogue, can veto a root |
| Publisher | `0x1A52A746af4837D9741cf86B753245228F31e581` | Commits the daily root. Holds gas and nothing else |

Montra's own contracts, which the statistics panel reads the creator fee from:

| | Address |
| --- | --- |
| Hook | `0x6b1216a40b65c83e9c9e18a562c446697b8cf8ec` |
| Fee&nbsp;splitter&nbsp;for&nbsp;`$925` | `0x01cf8ee0e285e15f831c772d4aa944339638ae94` |
| Pool id | `0xf8672086b5d466d85bae6fee55b70419efeead1ebae629beb4dcf4d70b358055` |

Parameters, all fixed in the office and public on it:

| | |
| --- | --- |
| **Seats** | 200 |
| **Hold** | 1,000,000 `$925` |
| **Epoch** | 24 hours, counted from the deploy block |
| **Levels** | 5, at 120 `$925` a step |
| **Cards** | Ledger 4: free, 1,000 power, wears 2.0% an epoch<br>Quant 8X: 240 `$925`, 1,450 power, wears 2.4%<br>Arbiter 16 Pro: 240 `$925`, 2,100 power, wears 3.94% |
| **Condition&nbsp;floor** | 35% |
| **Refurbishment** | 0.18 `$925` per point of power restored |

## Status

As of 4 December 2026.

| | |
| --- | --- |
| **Contracts** | Deployed on mainnet |
| **App** | Live. Seats, levels, cards, burns and the pool are read from the chain |
| **Reward&nbsp;pool** | Funded on 4 December 2026 with 47.74 USDC and 0.765 HYPE, and a first small purchase of each stock. Nothing has been paid out yet: no desk is claimed and the daily job is not running |
| **Daily&nbsp;job** | Installed on GitHub Actions and green on an empty floor. It still needs the publisher's key and gas |
| **The&nbsp;floor** | Opens with twenty-one house agents under wallets the office holds. They hold no `$925` and no desk on chain. Other holders' desks are counted but not yet drawn |
| **Levels&nbsp;3&nbsp;to&nbsp;5** | Pay wrapped xStocks since 4 December 2026: `wNVDAx`, `wQQQx`, `wSPYx`. Each bucket was opened with about $1.20 of stock, far less than the USDC and HYPE buckets hold |

## Repository

```
src/          the app: Three.js office, panels, wallet, economics
  mining.js     the economic model, mirrored from the contracts
  chain.js      chain definition, ABIs, reads and writes
landing/      the landing page (index.html is source, nine2five.html is built)
contracts/    Foundry: Nine2Five.sol (the office) and StockDrop.sol (the pool)
tools/        build steps, the check suite, deploy, bridge and publish scripts
public/       models, characters, nav grid, and watch.mjs (the terminal watcher)
docs/         the protocol, development and operations notes
video/        three rendered cuts and the pipeline that makes them
```

<details>
<summary><b>Build and test locally</b></summary>

<br>

```powershell
npm install
npm run dev            # http://localhost:5174
```

The checks drive a real browser against the dev server, pinned to the sample floor so they never
read mainnet. Each prints a JSON summary ending in `"problems": []`.

```powershell
npm run check          # 11 checks, app and economics
npm run check:landing
npm run contracts      # forge test, 47 tests
npm run build          # docs, vite, then arrange-dist
```

The three fork tests are skipped unless forge is pointed at Elysium:

```powershell
cd contracts
forge test --match-contract ForkTest --fork-url https://rpc.elysium.kinetiq.xyz -vv
```

Foundry lives at `%USERPROFILE%\.foundry\bin` and is not on PATH. On this machine `cast.exe` and
`anvil.exe` are blocked by Application Control and `forge.exe` is not, which is why every chain
script here is node and viem.

</details>

## Documentation

| You want to | Read |
| --- | --- |
| Understand the mechanism and the maths | [`docs/PROTOCOL.md`](docs/PROTOCOL.md), also at [nine2five.studio/docs](https://nine2five.studio/docs) |
| Build or change the code | [`docs/DEVELOPMENT.md`](docs/DEVELOPMENT.md) |
| Deploy, fund and run the first epoch | [`LAUNCH.md`](LAUNCH.md) |
| Run it day to day | [`docs/OPERATIONS.md`](docs/OPERATIONS.md) |
| Buy, register or top up a tokenised stock | [`docs/STOCKS.md`](docs/STOCKS.md) |
| Know why Elysium, and what is still open | [`docs/MIGRATION-elysium.md`](docs/MIGRATION-elysium.md) |
| Argue with the reward numbers | [`contracts/NOTES-reward-math.md`](contracts/NOTES-reward-math.md) |
| Argue with the desk ladder | [`contracts/NOTES-desk-tiers.md`](contracts/NOTES-desk-tiers.md) |
| Re-cut the videos | [`video/README.md`](video/README.md) |

## Known limits

- The pool is filled by hand. Until someone sends money to `StockDrop` there is nothing to pay,
  whatever the creator fee on Montra has earned.
- The publisher is one key computing off chain. The cap, the veto and the public tree bound what a
  bad run can do. They do not make the run trustless.
- The stock buckets are thin. A desk draws one asset an epoch from those its level opens, and the
  draw does not weigh the buckets, so until the stock buckets are topped up an epoch that lands on a
  stock pays far less than one that lands on USDC or HYPE. See `docs/STOCKS.md`.
- xStocks are issued by Backed, which states they are not offered to US persons or in restricted
  jurisdictions. The pool pays any address; who may hold one is not something this code decides.
- The creator fee is read from Montra's contracts, which Montra does not document. If Montra
  redeploys, the statistics panel says it cannot read them.
- A desk whose owner falls under the hold can be taken by anyone. The app refuses a fee that would
  do that, but selling from the wallet is outside the app.
