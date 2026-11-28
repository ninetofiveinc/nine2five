# Reward maths: a $200-a-week pool

Status: design note. Worked against `StockDrop.sol` and `Nine2Five.sol` as they stand, plus the
card/level split in `NOTES-desk-tiers.md`.

Every dollar figure for $925 assumes `TOKEN_USD = 0.085` from `src/mining.js`, which is sample data.
The token has no price until it launches, so treat those columns as a ratio exercise, not a forecast.

## 1. The funding model

**Decided.** $200 a week into the stock pool, paid in **USDC**, topped up by hand. The dev transfers
it and allocates it; nothing about the split is enforced on chain, and nothing needs to be.

**There are two legs, not three.** An earlier version of this table had a third — "Sales, 30%,
$60/week" — funded by what players spend on upgrades and cards. **That leg cannot exist.** The
office burns every fee whole and keeps nothing; see the correction under this table.

| Leg | Share | Per week | Per day |
| --- | --- | --- | --- |
| Dev, out of pocket | 80% | $160.00 | $22.86 |
| Creator fee on Montra | 20% | $40.00 | $5.71 |

The dev leg absorbs what the sales leg was supposed to carry, so **the real out-of-pocket cost is
$160 a week, not $100**. That is the number to agree with yourself about before launch. The
alternative is to cut the target below $200 — which also means cutting the `$714` and `$28.57/day`
figures on the landing page, because those are what $200 a week settles at.

USDC is listed in `StockDrop` at tier 1, so the top-up can be handed out the day it lands and the
lowest desk on the floor is always eligible for it.

The creator-fee leg is the exception and the reason the ladder works at all: it accrues in **HYPE**,
which is tier 2, so it funds a different bucket without being converted first. Tiers 3 to 5 are
empty and would be funded by buying whatever asset is registered there — nothing is, yet.

Note the dollar split above is **not** the split the buckets need. See section 2b: the two buckets
have to be balanced by value, and the creator fee alone does not cover the HYPE side.

Because the whole thing is manual, the split above is an accounting intention, not a mechanism. The
only number the protocol can see is the balance that arrives.

### Correction: there is no "sales" leg

This note used to claim that player spending part-funded the pool — that a fee split, half burning
and half landing at a `treasury` wallet, fed the top-up. **That mechanism was never built.**

`Nine2Five.sol` has no `treasury`, no `_spend`, and no vault. It has `_burn`, and `_burn` does one
thing:

```solidity
function _burn(uint256 amount) internal {
    burned += amount;
    token.safeTransferFrom(msg.sender, DEAD, amount);
}
```

Holder straight to the dead address. The contract's own comment says it: *"$925 leaves a wallet, and
all of it goes to the dead address. Nothing accrues here."* `test_every_fee_is_burned_whole` pins it.

So every $925 a player spends leaves the supply and **nothing comes back as a reward**. That is the
protocol's central claim and it is true — but the price of it is that the pool has one less source
than this note used to assume, and the dev covers the difference. Section 5 below is the stale
design that the sales leg was reasoning from; it is kept only as history.

## 2. A topped-up pool stops decaying

Two rates matter here and they are not the same number. `StockDrop.RELEASE_BPS_PER_DAY = 500` is a
`constant` and a **cap**: a root may commit at most 5% of an asset's unallocated balance per day
elapsed. But `DROP_BPS = 400` in `tools/publish-drops.mjs` is what the publisher **actually
commits** — 4%, deliberately under the cap so a late run cannot bump into it.

**Earlier versions of this note modelled 5%. That was the cap, not the behaviour.** Everything below
is 4%.

Funded once, a pool decays — half gone in 17 days. Topped up at `X` per day, it settles where
inflow equals outflow:

```
0.04 × P = X    →    P = 25X
```

**A pool holds twenty-five days of its own income.** At $28.57/day that is a steady state of
**$714.29**, paying **$28.57/day forever**. The $200/week is not a $200 pool — it builds a pool
three and a half times that size and then holds it there.

Ramp from empty, modelled as `P → P × 0.96 + X` daily:

| Day | Pool | Pays/day | % of steady state |
| --- | --- | --- | --- |
| 7 | $177.54 | $7.10 | 25% |
| 14 | $310.95 | $12.44 | 44% |
| 30 | $504.39 | $20.18 | 71% |
| 60 | $652.61 | $26.10 | 91% |
| 90 | $696.16 | $27.85 | 97% |

Three months to within 3% of the ceiling, two months to within 10%. Worth knowing for launch copy:
week one pays a quarter of what month three pays, and that is the mechanism working, not a shortfall.

## 2b. Two buckets, not one

This is new with Elysium and it changes how the top-up has to be handed over.

The catalogue is two assets at two tiers — USDC at tier 1, HYPE at tier 2 — and `StockDrop` keeps
**a separate bucket per asset**. `publish-drops.mjs` computes each bucket's daily budget from that
bucket's own balance:

```js
budget[asset] = (balance > owed ? balance - owed : 0n) * DROP_BPS / 10_000n;
```

Then `drawAssignments` gives each desk exactly one asset, drawn uniformly from the assets its level
opens, and `splitBudget` divides each bucket only among the desks drawn to it.

**What that means in practice.** A level-1 desk only ever opens USDC, so it is always paid USDC. A
level-2+ desk opens both, so it is a coin flip each epoch, reseeded by
`keccak(blockHash, address, epoch)`.

**An empty bucket does not lose money, it concentrates it.** If HYPE were never funded, the desks
drawn to HYPE that epoch get nothing, and `splitBudget` skips them:

```js
if (!ratedTotal || !budget[asset]) continue;
```

The USDC bucket still releases its full 4% to whoever drew USDC, so total outflow is unchanged —
those desks simply get a larger share. Over epochs the draw rotates and it averages out. The cost is
**variance, not leakage**: a player would be paid roughly every other day at double, instead of
every day.

**The balance is not 50/50, and at launch it is not even close.** Because HYPE sits at tier 2, a
level-1 desk never opens it, so a floor of level-1 desks should be paid entirely in USDC.
`conversionPlan()` is the formula — each desk spreads its rated power evenly over the assets its
level opens:

```js
const each = cardPower[a.card] / BigInt(open.length);
for (const s of open) weight[s] += each;
```

Which gives, writing `R₁` for rated power at level 1 and `R₂₊` for rated power at level 2 and above:

```
HYPE share = (R₂₊ / 2) / (R₁ + R₂₊)
```

| Floor | USDC share | HYPE share |
| --- | --- | --- |
| all level 1 — **the day you launch** | **100%** | **0%** |
| half the power at level 2+ | 75% | 25% |
| all level 2+ — the ceiling | 50% | 50% |

So **seed USDC with the whole $714 and buy no HYPE at all on day one.** The HYPE bucket earns its
first dollar the day somebody upgrades, and its share climbs toward a ceiling of 50% — it can never
pass that, because even an all-level-2 floor is a coin flip.

That also means the variance problem above is not a launch problem. It only appears once desks are
split across levels, and the fix is to follow the percentages rather than a fixed split.

**Read the numbers off the publisher, not off this table.** A dry run prints them:

```
node tools/publish-drops.mjs          # no --publish, commits nothing
...
next top-up, by what the floor can be paid in:
  100.0%  tier 1  0xb47c…0B65
```

Multiply those percentages by whatever the week's top-up is. The script deliberately prints shares
rather than amounts: converting a dollar share into HYPE needs a price, and a funding script is the
last place that should be guessing one.

**The funding-source story does not survive contact with this.** Tier 2 is nominally the Montra
creator fee, which is the ~$40/week leg against the dev's ~$100. Once enough desks reach level 2,
the HYPE bucket needs more than the fee brings, and the balance comes out of the dev's pocket like
everything else. Buckets are keyed by asset, not by who paid in. The tier table is a promise about
what a level is *paid in* — that part is enforced on chain — and not about where the money came
from, which is not enforced anywhere.

(Modelled as a daily top-up. A single weekly lump gives the same average with a sawtooth on top —
the pool peaks the morning of the transfer and troughs six days later. Transfer daily if it is
automated, weekly if a human has to do it; the difference is cosmetic.)

## 3. The fair split, as a formula

```
pot_day   = unallocated × 0.04                     # per bucket, per day since the last root
share_i   = cardPower(card_i) × condition_i / Σ cardPower(card_j)
payout_i  = pot_day × share_i
```

**Note the denominator: rated power, with no condition in it.** This is not a typo and it is not the
obvious formula. `Nine2Five` works exactly this way — `totalLevelPower` is a sum of rated powers,
and `_settle` scales only the individual's own credit by their condition. The consequence is that
`Σ share` is below 100% whenever any desk is worn, and the difference is simply not committed: it
stays in the pool and lengthens the runway.

The obvious formula — dividing by condition-weighted power so the shares always sum to 100% — turns
wear into a **transfer** from worn desks to fresh ones. That would make refurbishment a race against
your neighbours instead of a cost you pay for your own output, and it would silently disagree with
the half of the protocol that pays $925. Use the denominator above.

- **Level never enters.** Level decides which asset the payout arrives in, never how much. That is
  the whole reason the tier split is not a power creep.

### Per agent at steady state ($28.57/day)

| Agents on the floor | Per agent, per day | Per agent, per month |
| --- | --- | --- |
| 10 | $2.86 | $85.71 |
| 20 | $1.43 | $42.86 |
| 50 | $0.57 | $17.14 |
| 200 (full) | $0.14 | $4.29 |

This is a real drop up to roughly 50 agents, which is the floor size that actually matters for the
first year. A one-off $200 paid 79 cents a month at a full floor; this pays $4.29. Same headline
number, an order of magnitude more useful, purely because it recurs.

## 4. Each leg, checked

### Dev — $22.86/day

Just money, and it is now the larger leg rather than half of three. It is also the one that does not
scale, so plan for its share to shrink only as trading volume grows the creator fee.

### Upgrade + card sinks — $0/day. **Superseded.**

**This leg does not exist.** It was computed against the `_spend` design in section 5, where half of
each fee went to a `treasury` wallet. `Nine2Five.sol` burns every fee whole, so refurbishment
contributes **nothing** to the pool — see the correction in section 1.

The arithmetic is kept below because it is still a correct model of *how much $925 the sinks pull
out of circulation per day*, which is the burn rate. Read every "to pool" figure as "to the dead
address" and the leg as $0.

Card purchases are one-off, so they are a bonus, not a stream. The recurring sink is refurbishment,
and it has a tidy closed form:

```
pool contribution per desk per day = ratedPower × REFURB_RATE × wear × 0.5
```

(The full-cycle cost is `ratedPower × 1.4 × 0.65` and the cycle is `0.65 / wear` days, so the 0.65
cancels out. Half goes to the pool, half burns.)

| Card | $925/day | To pool | USD/day |
| --- | --- | --- | --- |
| Ledger 4 | 28.0 | 14.0 | $1.19 |
| Quant 8X | 48.7 | 24.4 | $2.07 |
| Arbiter 16 Pro | 91.1 | 45.6 | $3.87 |

Under the old design five desks would have covered this leg — the 12-agent mix from the tier note
produces $20.49/day, 239% of what it needed. None of that reaches the pool now. What it does mean is
that an active floor burns about $20/day of $925, which is the number to quote when talking about
supply, not about rewards.

### Creator fee — $5.71/day

$40 a week, which is the leg the pool actually has besides the dev. At Montra's default tier the
creator side is **0.6% of volume**, so:

```
volume needed = $5.71 / 0.006 ≈ $952 per day
```

That is if the whole creator fee goes into the pool. If the dev keeps most of it and routes only a
tenth, the requirement is ten times that:

```
total creator fee = $57.14/day   →   volume ≈ $9,523 per day
```

**$952/day is the number to test the model against**, and it is a low bar — a token with any trading
at all clears it. Even the conservative framing, $9,523/day, is unremarkable for a token anyone is
trading and unreachable for one nobody is. The old Pons figure was ~0.7%, so the move to Montra
costs this leg about 17% more volume for the same money. A changed figure, not a broken leg.

Note what this does **not** cover: the dev leg. No amount of trading volume reduces the $160/week
unless the creator fee is deliberately routed in above its 20% share. The two knobs are the share
routed to the pool and the trade-fee tier below — not the volume.

Both of those are now confirmed from Montra's own `/docs/fees`, and the second one the other way
round from what this note used to say: **the creator share does scale with the trade-fee tier.**

| Trade fee | Creator side | Protocol |
| --- | --- | --- |
| 1% (default) | **0.6%** | 0.4% |
| 2% | 1.6% | 0.4% |
| 3% | 2.6% | 0.4% |
| 5% | 4.6% | 0.4% |
| 10% | 9.6% | 0.4% |

So the volume figures above are the **1% tier**, and a higher tier reaches the same money on far less
volume — at 2.6% the $5.71/day leg needs about $220/day. That is not free: a 3% fee is a 3% toll on
every trade, which suppresses the volume it is multiplying. Worth modelling before choosing anything
above 1%, not worth assuming.

The fee accrues in **the asset the token is paired against** — *"never in the token"* — which is why
`$925` has to be paired against HYPE. See `docs/MIGRATION-elysium.md` §2.3.

That also means it needs no conversion: HYPE is tier 2 in `StockDrop`, so a claimed fee goes into
the pool as it arrives. The Pons plan had to sell the fee into a stablecoin first.

## 5. `_spend` sends the non-burned half out — **superseded, never built**

**None of this exists.** `Nine2Five.sol` has no `treasury`, no `_spend` and no `BURN_BPS`. It has
`_burn`, which moves the whole fee from the holder to the dead address and credits nothing to
anyone. `test_every_fee_is_burned_whole` is the proof, and §6 below reached the same conclusion from
the emission side.

This section is kept because the abandoned design is why §1 used to claim a "sales" leg, and anyone
reading that history needs to see what it was reasoning from. **Do not implement anything below.**

The design was: what a player spends on a desk comes back as what the floor is paid, so nothing a
fee pulls in stays in the office — half burns, and half goes to `treasury`, the wallet that tops the
reward pool up.

```solidity
uint256 burn = amount * BURN_BPS / 10_000;
if (burn > 0) token.safeTransfer(DEAD, burn);
uint256 toPool = amount - burn;
if (toPool > 0) { toTreasury += toPool; token.safeTransfer(treasury, toPool); }
```

`treasury` is a constructor argument and immutable. It receives fees and nothing else: it has no
claim on the emission vault, cannot evict anyone, and cannot change a single parameter. The office
still has no owner and no admin key — `test_a_fee_passes_straight_through` pins that the balance
backing what agents are owed is identical before and after a fee.

### The cost of this, which is real

**The emission vault no longer tops itself up.** Before, the kept half lengthened the runway; now the
vault only ever shrinks, so it has to be funded up front for whatever the schedule is meant to pay.
`fund()` is still open to anyone, but it is the only way in.

That is affordable only because emission is coming down. At `baseEmission` of 100,000 the schedule
promises 200,000,000 $925 and all of it would need pre-funding. At 500 it promises 1,000,000 — a
number you can simply transfer once and forget.

This is the fourth separate reason to cut `baseEmission`, and the first one that is load-bearing
rather than merely tidy.

## 6. It is still a garnish unless emission comes down — settled by removing emission

**Resolved the hard way: `Nine2Five.sol` emits nothing.** There is no `baseEmission`, no halving and no
mint path in the shipped contract — grep it. The stock drop is not a garnish on the reward, it *is*
the reward, and every fee paid into the office is burned. The arithmetic below is kept only to show
why that decision was taken; none of these rows exist any more.

At steady state the pool pays $28.57/day. The $925 emission pays 100,000 × $0.085 = **$8,500/day**.

| `BASE_EMISSION` | $925/day | Stocks are |
| --- | --- | --- |
| 100,000 (today) | $8,500.00 | **0.33%** of the reward |
| 10,000 | $850.00 | 3.25% |
| 1,000 | $85.00 | **25.16%** |

The weekly model triples the pool's reach and the ratio barely moves, because the problem was never
the pool. Cutting `BASE_EMISSION` is the only lever that fixes it — and the same cut also lengthens
card payback (currently ~6 days, which is not a decision) and fixes `LIFETIME_EMISSION` being 20% of
total supply. One lever, three problems.

If emission stays at 100,000, the stock drop should be described as the thing that makes the office
feel like a trading floor, not as the reward. That is a legitimate choice — just not one the page
can make both ways.

## 7. Converting the top-up — decided

The USDC is **not** converted on arrival. What the floor needs depends on the levels actually
sitting at the desks, and that moves; buying a tier nobody has reached yet is money parked in the
wrong token.

`conversionPlan()` in `tools/publish-drops.mjs` works it out and the publisher prints it every run.
A desk contributes its rated power evenly across every asset its level opens, which is the expected
demand rather than any one epoch's draw — stable enough to buy against. USDC is itself tier 1, so
its share of the plan is simply what stays as it arrived.

A floor of level-1 desks asks for nothing but tier 1, and the higher tiers only start drawing budget
once somebody has levelled into them. `tools/check-drops.mjs` pins that.

## 8. Still open

- [x] ~~What the "sales" leg actually is.~~ Settled, and the answer is that it is nothing: the
      office burns every fee whole and keeps none of it. The leg was removed from section 1 and the
      dev leg absorbed it. See the correction there.
- [x] ~~`baseEmission`.~~ Settled by deleting it: the contract has no emission at all. See section 6.
- [x] ~~The $925 vault.~~ There is no vault. `Nine2Five.sol` holds no $925 and cannot mint; the only
      balance it ever touches is the holder's, on the way to the dead address.
- [ ] **Whether the dev leg is really $160 a week.** This is the live decision. $200/week is what
      the landing page's $714 and $28.57/day are computed from, and the creator fee covers $40 of
      it at best until volume arrives. Either commit the $160, or cut the target and cut those two
      figures with it.
- [ ] Minimum drop size. At a full floor this is $0.14 per agent per day across one ticker; decide
      the dust threshold before the publisher is handed a tree full of rounding errors.
