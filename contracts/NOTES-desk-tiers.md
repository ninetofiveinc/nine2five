# Desk tiers: what a level is actually for

Status: design note, nothing implemented. Written against `Nine2Five.sol` and `StockDrop.sol` as
they stand today.

## The change in one line

**The card decides how fast you mine. The desk level decides what you are allowed to mine.**

Today `level` does exactly one thing: it picks a number out of `levelPower` and that number is your
share of each epoch's $925 emission. The graphics card concept in the app does the same job, which
means the two levers are the same lever wearing two hats. This note splits them.

| Lever | Today | After |
| --- | --- | --- |
| Graphics card | not in the contract | the only source of mining power |
| Desk level | mining power | which assets `StockDrop` may pay you |

## Why this is worth doing

Power is zero-sum. Your share is your power over the floor's power, so when everybody upgrades,
everybody's share returns to where it started and the 110,000 $925 they each spent bought nothing.
That is a treadmill: it extracts tokens but it does not give anyone a reason to feel they got
something.

Breadth is not zero-sum. A level-4 desk earning an equity instead of HYPE takes nothing from the desk
next to it. The upgrade buys a *different* reward, not a bigger slice of the same one.

So after this change, upgrading stops being an arms race nobody can leave and starts being a choice
about what you want to be paid in.

## The tier table

Levels keep the names already used in `src/mining.js` (`DESK_NAMES`). Each tier is cumulative: a
level-4 desk can still be paid in everything a level-1 desk can.

| Level | Desk | Unlocks | Reads as |
| --- | --- | --- | --- |
| 1 | Hot desk | USDC | the dev's weekly top-up, and a dollar is a dollar |
| 2 | Single screen | + HYPE | the creator fee, and the first thing you hold that can move |
| 3 | Dual screen | + one slot | a revenue source that does not exist yet |
| 4 | Trading desk | + one slot | — |
| 5 | Corner office | new listings, first | first look at anything added later |

**On Elysium the ladder is rungs of funding source rather than rungs of ticker**, and that works
only because each source happens to arrive as a different asset: the dev tops up in USDC, and the
Montra creator fee accrues in HYPE. The tier mechanism gates by asset, so it expresses the idea with
no contract change.

What level 2 sells is therefore real without needing an equity: level 1 is paid dollars, level 2 is
also paid the gas token. Levels 3 to 5 are the honest gap — three of the four upgrade steps still
buy nothing, held for sources that have not arrived.

The equities the upper tiers were originally written for are reachable, just two hops away: xStocks
are wrapped as ERC-20 on HyperEVM, and Elysium's ERC-20 gateway takes standard HyperEVM ERC-20s
permissionlessly. They go in through `setAsset` with no redeploy.

One caveat to carry with the table: buckets in `StockDrop` are keyed by asset, not by funder, so
nothing on chain enforces which source fills which tier. It is a promise about what a level is paid
in, not about where the money came from.

One asset per level, not a basket: an upgrade is a flat 120 $925, so every step has to unlock
something or it is a dead purchase. The first cut of this table promised SPYx at level 2 and TSLAx at
level 4, neither of which the deploy script registers, which left levels 2 and 5 buying nothing at
all.

The exact tickers are a launch decision, not a contract constant — see **Where the gate lives**.

## Changes to `Nine2Five.sol`

This is the invasive half, and it has to happen **before deploy**: there is no owner and no admin
key, so nothing here can be added to a live contract.

1. **`Desk` gains a card.** One `uint8 card` beside `level`. It packs into the existing slot.
2. **`levelPower` is retired.** Power comes from the card:
   `power = cardPower(card) * condition`. `totalLevelPower` becomes `totalCardPower` and `upgrade`
   stops touching it — fitting a card does instead.
3. **`upgradeCost` stays as it is.** It now buys a licence tier rather than a bigger number, which
   is a copy change, not a contract change.
4. **`refurbishCost` follows the card**, not the level: it is priced per point of power restored,
   and power is now the card's.
5. **A `fitCard` function**, shaped like `upgrade`: settle first, swap the power, spend the fee
   through the same path every other fee takes. (Written when that path was `_spend`, a 50/50 burn
   and treasury split. It shipped as `_burn`, which burns the whole fee and keeps nothing — see
   `NOTES-reward-math.md` §5.)
6. **`Agent` gains `card`** so the 3D floor can still be drawn from one call with no indexer.

### The trap

`_settle` already approximates condition as the window's mean. Wear is about to differ per card, so
make sure a window never spans two different cards: `fitCard` must call `_settle` before it changes
anything, exactly the way `upgrade` does. One window, one card, one wear line.

## Changes to `StockDrop.sol`

Almost none, and that is the point.

Add one mapping so the tier rule is publicly readable and auditable:

```solidity
mapping(address asset => uint8) public tierOf;   // 0 = any seat, 5 = corner office only
```

set alongside `allowed` in the constructor and in `setAsset`. Nothing in `claim` reads it.

## Where the gate lives

**Off chain, in the publisher, where the share is already computed.** Not in `claim`.

This is not laziness, it is the only correct place. A drop is *earned* across an epoch at the level
the desk held during that epoch. A check inside `claim` would read the level at claim time, which
gets both ends wrong:

- someone who upgrades after the root is published would claim an asset they never earned;
- someone who calls `leaveSeat` — or gets evicted for selling down — drops to level 0 and would
  lose a drop they did earn, with no way to ever collect it.

The publisher already decides which ticker and how much. Applying the tier rule in the same place
adds no trust assumption that is not already there, and `tierOf` makes the rule something anyone can
check the published tree against.

If the rule must be enforced on chain later, the honest way is to put the earned tier in the leaf —
`(account, asset, cumulative, tier)` — not to look the level up at claim time.

## What this does not fix

Higher tiers will be *perceived* as better even if they are not worth more, so level still creeps
toward a soft arms race. Two ways to hold it:

- **Fund tiers separately.** Each tier's assets get their own bucket in `StockDrop`, all fed from
  the same fee flow. Breadth then genuinely does not mean more value.
- **Keep the per-epoch value per agent set by the card alone.** Level changes the currency the
  payout arrives in, not the size of it. This is the model this note assumes.

Say which one out loud before launch, because the second one is a promise the publisher has to keep
every epoch and there is nothing in the contract that forces it.

## Open decisions

- [x] ~~Card count, power curve and prices.~~ Settled and in the contract: three cards at
      1,000 / 1,450 / 2,100 power, free / 240 / 240 $925, wearing 2.0% / 2.4% / 3.94% an epoch. Both
      paid cards cost the same on purpose; the wear is what separates them. See PROTOCOL.md §7.
- [x] ~~Does wear stay per desk or move per card?~~ **Per card**, and shipped: `cardWear` is indexed
      by card. That makes the fast card the dirty one and gives the cooling upgrade something to do
      later.
- [ ] Which tickers sit in which tier, and whether a tier is ever re-cut after launch. `setAsset` is
      `onlyOwner` on `StockDrop`, so this one *is* changeable — unlike everything in `Nine2Five.sol`.
- [x] `holdAmount` and `seats`. **Decided: 0.1% of supply (1,000,000 $925) and 200 seats.** At the
      old 0.5% the two multiplied out to the entire supply, so the seat cap was a number that could
      never bind; a full floor is now 20% of supply, which can. `seats` is no longer derived from
      the hold in `src/mining.js` - it is just 200.

## One thing to be careful about

Paying tokenised equities out in tiers that are bought with a token looks much more like a product
than paying game points does. The landing page currently says this is a game about desks and not
investment advice. That line gets harder to hold the more the reward schedule reads like an account
tier, so it is worth deciding what the page says before the contract decides it for you.
