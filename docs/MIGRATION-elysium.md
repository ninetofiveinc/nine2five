# Moving Nine2Five to Elysium

Elysium is Kinetiq's L2 on Hyperliquid: an Arbitrum Orbit chain that settles to HyperEVM, with HYPE
as gas. Mainnet opened 9 November 2026. This file is what had to change, what must not, and what is
still unanswered. Written against the docs as read on 27 November 2026 — check anything marked
**OPEN** before you spend gas on it.

## Status: the code move is done, straight to mainnet

**Applied 28 November 2026.** Testnet was skipped by decision, so chain 99901 is the only target in
the tree — there is no testnet configuration to fall back to. Every item in §2 is done and the
`npm run check` suite and `forge test` pass against it. What remains is in §3, and §3.1 is not a
detail: **the upgrade ladder above level 1 ships with nothing behind it.**

Three things were verified against the live chain rather than taken from the docs:

| Checked | Result |
| --- | --- |
| `rpc.elysium.kinetiq.xyz` reachable, chain id | **99901**, answering at block 11,732,520 |
| USDC `0xb47c…0B65` symbol and decimals | **USDC, 6 decimals** — the same width USDG had, so no amount arithmetic changed anywhere |
| Gas price | `eth_gasPrice` **0.5 gwei**; forge quoted 1.0 gwei |
| `forge script` dry run against live 99901 | **4,674,043 gas, 0.0047 HYPE** — down from 4,858,758, since the constructor now registers two assets instead of five |

The WHYPE address from HyperEVM (`0x5555…5555`) has **no bytecode on Elysium**. Nothing needs it —
tier 1 uses native HYPE as `address(0)` — but do not assume HyperEVM addresses carry over.

## The short version

The contracts were already portable. The economics are not.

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

**The wallet's chain check needed no edit.** `src/wallet.js` derives `CHAIN_HEX` from the chain
object's `id`, so changing the id in one place gave `0x1863d` everywhere.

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

**Done.** The exported symbol was `rh`; it is now `elysium`, and the env var `RH_RPC` is now
`ELYSIUM_RPC` — including the `rpc_endpoints` alias in `contracts/foundry.toml`, which is what
`--rpc-url elysium` resolves against. Renaming cost twelve call sites and was worth it: a symbol
called `rh` pointing at Elysium is how a wrong address eventually gets pasted.

`tools/token-has-code.mjs` now also asserts the RPC reports **99901** before `deploy.ps1` signs
anything. There was no such guard before, and an `.env.deploy` left pointing at the old RPC would
have deployed a working office onto the wrong chain.

### 2.2 The asset catalogue — `Deploy.s.sol` and `ASSET_NAMES`

Four addresses are hardcoded in `Deploy.s.sol` and mirrored in `src/chain.js`. Every one of them is
a Robinhood Chain address and none of them exists on Elysium.

**Done, and the catalogue shrank from five assets to two.**

| Tier | Was | Now |
| --- | --- | --- |
| 1 | `address(0)` — native ETH | `address(0)` — native **HYPE** |
| 1 | USDG `0x5fc5…1d168`, 6 decimals | **USDC `0xb47c4C8F73F009CC0C0d3f92B388d13E293F0B65`**, verified 6 decimals |
| 2 | MSFT `0xe932…2e74` | **empty** — see §3.1 |
| 3 | AAPL `0xaf3d…93f9` | **empty** |
| 4 | NVDA `0xd060…9eec` | **empty** |
| 5 | nothing, by design | still empty; new listings go in through `setAsset` |

USDC's decimals were the one number that could have broken arithmetic silently, and they came back
**6 — identical to USDG**. So nothing in `fund-pool.mjs`, `ASSET_NAMES` or `check-drops.mjs` needed
its amounts rescaled; only the address and the ticker changed.

The address came from Kinetiq's contract-addresses page and was then confirmed on chain, because
Kinetiq warns in its own docs that look-alike tokens exist. Do not take it from an explorer token
search.

`tools/check-drops.mjs` used NVDA at 18 decimals to exercise the lookup; with the equities gone that
address now falls through to the unlisted fallback, so the fixture is HYPE (18) and USDC (6). Both
decimal widths are still covered, which is the point of that assertion.

The tier-1 native slot stops meaning "paid in ether" and starts meaning "paid in HYPE". That is a
copy change in the app, the landing page and `docs/PROTOCOL.md`, not a contract change.

### 2.3 Launching `$925` on Montra

**Decided: Montra**, at **`montramarkets.xyz`** — the official domain. Not montra.fun or
montra.trade, which both refuse connections.

Read from Montra's own documentation (`/launch`, `/docs/launching`, `/docs/fees`, `/docs/contracts`,
`/docs/anti-snipe`, `/docs/reference`, `/docs/holders`, `/docs/montra`). An earlier version of this
section came from Sumo's third-party docs and **got three things wrong**; they are corrected below.

**The token is a plain, untaxed ERC-20 — confirmed first-party.** `/launch`: *"Free to launch ·
plain ERC-20, no owner, mint, tax or pause."* The `/docs/launching` table is explicit: owner
**None**, minting **None**, transfer tax **None**, pause and blacklist **None**, rebasing **None**,
decimals **18**, supply **only falls**, name and symbol **fixed**. Plus *"a transfer moves exactly
the amount sent"*, *"transfers between wallets pay nothing"*, and *"no proxy admin and no upgrade
path"*. Transfer hooks are not named, but `/docs/holders` says *"the bookkeeping makes no outside
call while tokens move, so it can never stop a transfer"*. §3.4 is closed.

**Correction 1 — supply is a choice, not a fixed 1B.** `/launch` offers **1B, 10B, 100B or 1T**, and
`/docs/launching` says *"1 billion to 1 quadrillion tokens, any whole number"*. The earlier note here
claimed Montra fixes it at 1B and that `HOLD_AMOUNT` therefore needed no change. That was wrong.
`HOLD_AMOUNT = 1_000_000e18` is 0.1% of a 1B supply, so **choosing 1B at launch is a decision that
has to be made deliberately** — pick anything else and that constant is wrong, and it is immutable.

**Correction 2 — the quote asset is also a choice, and it is the one that makes the tier ladder
work.** `/launch` offers three pairs: **HYPE** (*"Buyers pay in HYPE directly, with no swap"*),
**KNTQ** (*"Fees and holder rewards are paid in KNTQ"*) and **MONTRA**. The homepage market table
shows live tokens on both `/HYPE` and `/KNTQ`, so the third-party claim that Montra is "HYPE only"
and the Substack claim that it is "KNTQ instead" are both wrong — it is whichever the creator picks.

This matters because of how the fee is taken: *"The hook takes the creator side's and Montra's parts
in the asset the token is paired with, such as HYPE, never in the token."* **So pair `$925` against
HYPE.** That is what makes the creator fee arrive as HYPE, which is tier 2 in `StockDrop`, payable
with no conversion. Pair against KNTQ and tier 2 would have to become KNTQ.

**Correction 3 — the creator fee does scale across the tiers.** The earlier note said not to assume
it did. `/docs/fees` gives the creator side per trade-fee tier:

| Trade fee | Creator side | Protocol |
| --- | --- | --- |
| 1% (default) | **0.6%** | 0.4% |
| 2% | 1.6% | 0.4% |
| 3% | 2.6% | 0.4% |
| 5% | 4.6% | 0.4% |
| 10% | 9.6% | 0.4% |

Montra's share is a flat 0.4% at every tier. The LP fee line is marked *"(Experimental)"*.
`NOTES-reward-math.md` is budgeted at 0.6%, which is the default tier.

**How the fee is claimed.** It accrues inside the hook and is pulled by the pool's recipient:
`claim(bytes32 poolId, address to)` — *"The pool's recipient only. Sweeps, harvests and pays the
whole tab to `to`."* `claimTab(poolId, to, amount)` pays part without sweeping, and
`LaunchLens.creatorClaimable(hook, poolId)` reads what a claim would pay. The default recipient is
the creator's wallet; it can also be another address, a `FeeSplitter`, or the holders.

**Claim to a wallet, not to `StockDrop`.** `StockDrop` has no `receive()` and its ERC-20 path is
`safeTransferFrom`, so a bare transfer in emits no `Funded` event and is not what the contract
expects. The route is: `claim(poolId, ourWallet)`, then `node tools/fund-pool.mjs hype <amount>`.
Manual, exactly like the dev leg.

**Worth knowing: Montra can stream the creator side to holders itself**, *"over the hour after it
arrives"* (`/docs/holders`). That is not what this protocol wants — Nine2Five pays by desk power, not
pro rata by balance — but it is a real alternative distribution if the office is ever dropped.

**The LP is locked, not burned.** `/launch`: *"the launch liquidity is locked for good"*.
`/docs/reference`: the seed is *"owned by the hook … The hook never calls `modifyLiquidity` with a
negative delta for its own position, and has no function that could."* Seed fees go quote-side to the
creator balance and the token side is burned. Liquidity added by others stays removable by them.

**Anti-snipe.** The surcharge starts at **99%** in the launch second and falls linearly to the pool's
fee within at most 30 minutes. Window choices: 5s, 10s, 30s, 1m, 5m, 15m, 30m. Sales never pay it,
and the creator's first buy is exempt — *"the hook exempts the factory's swaps inside the transaction
that registered the pool, and nothing else."* Montra asks for confirmation above 10%.

Note: Montra's docs **never use the term "bundle buys"** and never say anti-snipe disables any kind
of buy. The earlier claim here that enabling it disables bundle buys came from Sumo and is not
supported first-party.

**Addresses, and the impostor problem.** The registry is
**`0xF1E2FA75422F889e565F3142bdbf60B28dce2aa7`** on chain 99901, and `/docs/contracts` says the
address book is read live from it. The official MONTRA token is
`0x063f7cc5339f92a5fd7baf3d22233044fda1f327`. Montra's own warning (`/docs/montra`): *"Anyone can
launch a token called MONTRA. The official one is marked on this site, and nothing else is official,
whatever its name, symbol or picture."* And `/docs/contracts`: *"The registry's name for it is the
only proof: a token anywhere else under its name is a copy."*

**Still unanswered: HyperCore spot (HIP-1).** No page read mentions HIP-1, HyperCore or spot listing.
`/docs/elysium`, `/docs/trading`, `/docs/protocol` and `/docs/build` were not read and are where it
would be, if anywhere. Only relevant if `$925` should trade on Hyperliquid itself.

### The 25% builder share — read the docs, do not budget for it

Kinetiq commits **25% of Elysium's sequencer revenue to builders**. An earlier version of this file
called that "a third funding source". **That was too optimistic**, and reading Kinetiq's own docs and
blog settles why.

**There is no mechanism.** Nothing in the documentation describes per-contract gas revenue sharing, a
fee recipient, or an Orbit-style `infraFeeAccount` / `networkFeeAccount` split. The only statement
about where fees go is in `blocks-fees-and-ordering`: *"On mainnet, priority fees are collected by
the network, not burned."* No transaction fee reaches a contract because of who deployed it.

What exists is a discretionary pool. `what-is-elysium` says only: *"A builders allocation of
sequencer revenue is reserved for ecosystem incentive programs for applications building on the
chain."*

Kinetiq's own split, from the 27 August 2026 blog — third-party sources conflict on this, so these
are the numbers to use:

| Share | Destination |
| --- | --- |
| 25% | Builders |
| 25% | Kinetiq treasury, for operations |
| 50% | Open-market KNTQ purchases, 100% burned to the Hyperliquid Assistance Fund |

**It can go into our pool.** The wording is permissive, not prescriptive: *"Directed to applications
that consume the Elysium blockspace, **which can be used** as part of user incentive programs,
rebates, and more."* "Can", not "must" — nothing requires it to be passed to users in a particular
shape, and a reward pool paid out to holders is squarely a user incentive program. If an allocation
ever arrives in HYPE, it lands in the tier-2 bucket with no conversion, which is the bucket the
creator fee alone will not fill.

**But there is no process to follow.** No form, no registration, no builder code, no on-chain
registry. The docs say only *"For integration questions or early access, contact the Kinetiq team."*
The named channels are the Elysium Ecosystem Builders Telegram (`t.me/+7VFU7EV2g3ZiMDBh`), the
Kinetiq Discord (`discord.kinetiq.xyz`) and `t.me/kinetiq_announcements` — and the Telegram is
described as a place to *"connect, explore integrations, find collaboration opportunities"*, not as
an allocation channel.

The documentation is silent on: who decides, how "successfully drive usage" is measured, the amount
per application, the payout asset, frequency and recipient, and whether the recipient may be an EOA.
The pages read were pre-launch and undated, and nothing says whether the 9 November mainnet changed
any of it.

One point in its favour, from the testnet blog: *"Most builder programs rely on temporary grants or
discretionary incentives. Elysium introduces a recurring economic allocation tied to the activity
generated on the network."* If that holds it beats a one-off grant — but with no published formula it
is a promise, not a mechanism.

**So: keep it out of `NOTES-reward-math.md`.** Nine2Five's blockspace use is low — claims, upgrades
and refurbishes are occasional, and the publisher is one transaction a day — so it will not rank
high on "driving blockspace usage" against a perps venue. The action here is one conversation in the
builders Telegram asking how it is measured and paid, not an integration. If something arrives,
treat it as a bonus that goes straight into the pool.

### 2.4 Deployment plumbing

**Done.**

- `.env.deploy.example`: `ELYSIUM_RPC`, and the deployer needs **HYPE**, not ETH. HYPE bridges 1:1
  from HyperEVM; there is no wrapper.
- `tools/deploy.ps1`, `fund-pool.mjs`, `record-deploy.mjs`, `token-has-code.mjs`, `publish-drops.mjs`,
  `setup-github.ps1`, `public/watch.mjs` and `.github/workflows/drops.yml`: every RPC and chain-id
  reference, plus the `fund-pool.mjs` argument names (`usdg`/`eth` are now `usdc`/`hype`).
- `LAUNCH.md` quoted **4,858,758 gas, about 0.0002 ETH at 0.04 gwei**. Replaced with the measured
  dry run against live 99901: **4,674,043 gas, about 0.0047 HYPE**. Note `forge` prints the amount
  as "ETH" — it means the native currency, which here is HYPE.
- Testnet was **skipped by decision**. Chain 99801 and the QuickNode faucet at
  `https://faucet.quicknode.com/elysium/testnet` remain the fallback if a dry run is ever wanted,
  but nothing in the tree points there — `token-has-code.mjs` hard-asserts 99901.

### 2.5 Prose

**Done.** `landing/index.html`, `docs/PROTOCOL.md`, `contracts/NOTES-desk-tiers.md`,
`contracts/NOTES-reward-math.md`, both contracts' doc comments, `src/stats.js` and `src/mining.js`
are all rewritten; `landing/nine2five.html` and `public/docs/index.html` were rebuilt from source
with `npm run landing` and `npm run docs`.

The landing page's spec list was the worst of it — it stated the network and chain id as fact in
three places — and now reads Elysium / 99901 / HYPE with the Kinetiq explorer. The sample ticker
`HOOD` in `src/mining.js` was swapped for `GOOGL`: it is only demo chart data, but Robinhood
branding in an Elysium app is the kind of leftover that gets screenshotted.

The three video cuts are the exception — see §4.

## 3. Open questions — resolve these before building

### 3.1 Tokenised stock — downgraded from blocker to backlog

**There is a path, and I had this wrong the first time.** The earlier claim here was that equities
live on HyperCore and therefore cannot reach an Elysium contract. The first half is true; the
conclusion was not. The route is two hops:

```
xStocks on HyperCore (order book)
      │  HIP-1 linking / Chainlink CCIP
      ▼
ERC-20 on HyperEVM            <- already exists today
      │  Elysium ERC-20 gateway, permissionless
      ▼
ERC-20 on Elysium             <- what StockDrop can transfer
```

The first hop is done: xStocks listed five US equities and ETFs as HyperCore spot markets, and
wrapped ERC-20 versions exist on HyperEVM for lending and collateral. HIP-1 linking is the
mechanism — `requestEvmContract` on HyperCore then `finalizeEvmContract` from the EVM deployer, with
transfers moving through the token's system address.

The second hop is the useful part: **Elysium's ERC-20 gateway accepts standard HyperEVM ERC-20s
without permission** and mints a 1:1 representation. No Kinetiq approval, and no waiting on the
HyperCore precompiles. Bridging in is fast; bridging out goes through the Orbit challenge period,
which does not matter here because the pool only needs one direction.

So tiers 3 to 5 fill through `setAsset` plus the `STOCKS` secret — no redeploy, no contract change.

**Verify before spending anything:**

1. **The xStocks ERC-20 addresses on HyperEVM.** Not in any source I could read. Get them from
   xStocks itself, not a search result.
2. **Their decimals.** `evmExtraWeiDecimals` in HIP-1 ranges from −2 to 18, so a wrapped equity is
   **not necessarily 18**. Read it on chain the way USDC's 6 was read.
3. **That the Elysium gateway really takes that specific token.** "Permissionless" in a doc is not
   the same as proven for one address. Bridge a token's worth first.
4. **Hyperliquid's own warning:** HyperCore does not check that a linked contract is a valid ERC-20,
   nor that the system address holds the supply. Check the bytecode before sending size.

### 3.1b The upgrade sink — answered

Levels 2 to 5 were going to ship unlocking nothing, which made a flat 120 $925 a dead purchase.
**Settled by laddering the tiers by funding source instead of by ticker**, which works because each
source arrives as a different asset:

| Tier | Asset | Source |
| --- | --- | --- |
| 1 | USDC | the dev's weekly top-up |
| 2 | **HYPE** | the Montra creator fee, which needs no conversion |
| 3–5 | empty | sources that do not exist yet |

Level 2 therefore sells something real without an equity: level 1 is paid dollars, level 2 is also
paid the gas token. **Levels 3, 4 and 5 still buy nothing** — three of the four upgrade steps — and
`src/mining.js` carries a `ponytail:` marker saying so.

Two consequences that were not obvious and are now recorded in `NOTES-reward-math.md` §2b:

- **Two buckets, and they are not funded equally.** Each releases 4% of its *own* balance, and
  because HYPE is tier 2 a level-1 desk never opens it. **On day one the whole seed is USDC and no
  HYPE is bought at all** — HYPE sent then would sit where nobody can draw it. Its share rises as
  desks upgrade, toward a ceiling of 50% it reaches only on an all-level-2+ floor:
  `HYPE share = (R₂₊ / 2) / (R₁ + R₂₊)`. That is `conversionPlan()`, and a dry run of
  `publish-drops.mjs` prints it. Follow the printout, never a fixed ratio.
- **The variance problem is therefore not a launch problem.** It only appears once the floor is split
  across levels, and following the percentages is what keeps it away.
- **The source story is narrative, not mechanism.** Buckets are keyed by asset, not by funder, and
  the creator fee is the smaller leg — so once enough desks reach level 2 the HYPE bucket gets
  topped from the dev's pocket like everything else.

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

Option 3 is the one that was taken. The office works; it pays in two assets instead of five, and the
ladder is decoration until option 1 or 2 lands.

### 3.2 Is Uniswap really deployed on Elysium? — mostly answered

News coverage says Uniswap v2, v3 and v4 went live on day one. Kinetiq's own contract-addresses page
lists Multicall3, Permit2, CreateX, Safe, WHYPE and USDC — and **no Uniswap at all**.

Montra settles it for **v4**: its launches deploy a Uniswap v4 pool with a custom hook, so v4 and
its `PoolManager` are certainly on Elysium even though Kinetiq does not list them. v2 and v3 remain
unconfirmed.

Still worth pinning down, because `NOTES-reward-math.md` assumes the weekly USDC top-up is converted
into stock to fill the tiers, and that conversion needs a venue with real depth — which a v4 pool
holding one launchpad token is not.

### 3.4 What a transfer tax would do to the office — resolved, kept as the record

**Resolved by §2.3: Montra launches a plain ERC-20 with no tax.** Nothing below applies to the token
as launched. It stays because the reasoning is the reason the question got asked, and because any
future change of launchpad brings it straight back.

The burn was the whole exposure:

```solidity
function _burn(uint256 amount) internal {
    burned += amount;
    token.safeTransferFrom(msg.sender, DEAD, amount);
}
```

It moves tokens **straight from the holder to the dead address** and never credits this contract's
own balance, so the usual fee-on-transfer bug — a contract crediting the amount it asked for while
holding less than it thinks — cannot happen here. Nothing reverts and nothing is stranded.

Two things would go wrong anyway, both quietly:

1. **`burned` would overstate the burn.** It records what was asked for, not what arrived at `DEAD`.
   The tax's cut goes wherever the tax sends it, and the public counter the landing page reads from
   would drift above the real figure. For a protocol whose entire claim is "its only effect on
   supply is downward", a burn counter that lies is not a small thing.
2. **The hold check would bite one tier too early.** `claimSeat`, `upgrade`, `fitCard` and
   `refurbish` all require `balanceOf(msg.sender) >= holdAmount`. Someone who buys exactly 1,000,000
   `$925` receives less than that after a tax and is refused a seat they paid for.

Neither is fatal, but both are worth knowing before launch rather than after.

### 3.3 The data is attested, not proven

Worth recording even though Nine2Five does not read prices on chain today: HyperCore publishes no
state roots or proofs, so anything the precompile returns is **attested by the sequencer**. If the
publisher ever moves its pricing on chain, that is the trust assumption it inherits.

Elysium also runs a single sequencer, permissioned validation, and a single data-availability server
operated by Conduit. Audits are described as coming after mainnet. None of this stops a deployment;
all of it belongs in whatever the landing page says about risk.

## 4. What is left

The code is done. Everything below needs something this repo cannot supply.

1. **Launch `$925` on Montra with these three settings.** §2.3 is now read from Montra's own docs,
   so this is no longer research — it is a form with three fields that matter:
   **(a) supply 1B**, because `HOLD_AMOUNT = 1_000_000e18` is 0.1% of it and is immutable;
   **(b) paired against HYPE**, because the creator fee accrues in the quote asset and tier 2 is
   HYPE;
   **(c) trade fee 1%**, which is the tier `NOTES-reward-math.md` is budgeted at.
   Set the fee recipient to a wallet you control, not to `StockDrop` — it has no `receive()`.
2. **Decide the upgrade sink** (§3.1). This is the one open item that is a design question rather
   than a lookup, and the launch is weaker for every day it stays open.
3. **Launch `$925` on Montra**, then put its address in `.env.deploy` as `TOKEN_925`.
4. **Fill in the rest of `.env.deploy`** — `OWNER_ADDRESS`, `GUARDIAN_ADDRESS`, and a `DEPLOYER_KEY`
   holding a little HYPE. Type the key into the file; never into a terminal or a chat window.
5. **`.\tools\deploy.ps1`** — it simulates first and now refuses any RPC that is not chain 99901.
   Read the addresses back, then add `-Broadcast`.
6. Then `node tools/record-deploy.mjs`, `tools/setup-github.ps1`, fund the pool in **USDC**, and
   re-deploy the site.

Re-budget the pool against **0.6%** rather than Pons' 0.7% when step 1 confirms the figure —
`NOTES-reward-math.md` already carries the arithmetic at 0.6% and the $14,285/day it implies.

Two loose ends that are not blockers:

- **The three video cuts still say "Robinhood Chain", on screen and in the recorded narration.**
  They were left alone deliberately: re-rendering means re-recording the TTS from
  `video/*-script.json`, not editing a string, and the new copy is a content decision. The scene
  files, the `say`/`sub` lines and the tier chips in `video/scene.html`, `fun-scene.html` and
  `tut-scene.html` all need changing together before a re-render.
- **The explorer URL still needs one click, and there is a known wrinkle.** `src/chain.js` holds
  `https://elysium.kinetiq.xyz/explorer` and `explore()` builds `<url>/tx/<hash>` and
  `<url>/address/<addr>`. Kinetiq's own `connecting-to-elysium` page gives that same base, so it is
  left as is — but two open pull requests against the public chain lists
  (`DefiLlama/chainlist` #3333 and `ethereum-lists/chains` #9040) argue the explorer actually sits at
  the **host root**, and that `/explorer/tx/<hash>` resolves only through a permanent redirect. They
  propose `https://elysium.kinetiq.xyz/tx/<hash>` as the direct form.

  It was **not** changed, deliberately. A redirect still lands the user on the right page, whereas
  moving the base to the host root would break every link if the root turns out to be the marketing
  site — and `elysium.kinetiq.xyz` plainly serves `/docs` and `/ecosystem` from there, which argues
  against host-root Blockscout. The API does answer at `elysium.kinetiq.xyz/api`, so it is Blockscout
  underneath. Chainstack also documents the **testnet** serving transactions at `/transaction/<hash>`
  rather than `/tx/`, so the two networks may not even agree.

  None of this could be checked here: every fetch of `elysium.kinetiq.xyz` returned HTTP 429. Click
  one transaction link after the first deploy and settle it in ten seconds. Ignore `elyscan.info`
  and `elyscan.live` — third-party, and the latter says outright it is unaffiliated — and ignore
  `docs.elysiumchain.tech` entirely, which documents an unrelated Polkadot network of the same name.
