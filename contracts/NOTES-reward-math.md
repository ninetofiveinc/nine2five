# Reward maths: a $200-a-week pool

Status: design note. Worked against `StockDrop.sol` and `Nine2Five.sol` as they stand, plus the
card/level split in `NOTES-desk-tiers.md`.

Every dollar figure for $925 assumes `TOKEN_USD = 0.085` from `src/mining.js`, which is sample data.
The token has no price until it launches, so treat those columns as a ratio exercise, not a forecast.

## 1. The funding model

**Decided.** $200 a week into the stock pool, paid in **USDC**, topped up by hand. The dev transfers
it and allocates it; nothing about the split is enforced on chain, and nothing needs to be.

| Leg | Share | Per week | Per day |
| --- | --- | --- | --- |
| Dev, out of pocket | 50% | $100.00 | $14.29 |
| Sales | 30% | $60.00 | $8.57 |
| Creator fee | 20% | $40.00 | $5.71 |

USDC is listed in `StockDrop` at tier 1, so the top-up can be handed out the day it lands and the
lowest desk on the floor is always eligible for it. Higher tiers are funded by buying the stock
tokens separately — also by hand, and not yet possible on Elysium, where tiers 2 to 5 are empty.

Because the whole thing is manual, the split above is an accounting intention, not a mechanism. The
only number the protocol can see is the balance that arrives.

### The "sales" leg is the office's own fees

It is what players spend on upgrades and cards, arriving as $925 at `treasury` — see section 5. At
120 $925 an upgrade and 240 a card, roughly $10 and $20, a desk that levels to the cap and fits a
card has put about $60 in, half of which burns and half of which lands here.

It arrives as $925 and the pool pays out in USDC and stock tokens, so somebody has to sell it. That
is a manual step like the rest of the funding, and it is the one place the loop depends on a person
rather than a contract.

## 2. A topped-up pool stops decaying

`StockDrop.RELEASE_BPS_PER_DAY = 500` is a `constant`: a root may commit at most **5% of an asset's
unallocated balance per day elapsed**. Funded once, a pool decays — half gone in 13.5 days. Topped
up at `X` per day, it settles where inflow equals outflow:

```
0.05 × P = X    →    P = 20X
```

**A pool holds twenty days of its own income.** At $28.57/day that is a steady state of **$571.43**,
paying **$28.57/day forever**. The $200/week is not a $200 pool — it builds a pool nearly three
times that size and then holds it there.

Ramp from empty:

| Day | Pool | Pays/day | % of steady state |
| --- | --- | --- | --- |
| 7 | $163.76 | $8.62 | 29% |
| 14 | $278.12 | $14.64 | 49% |
| 30 | $426.34 | $22.44 | 75% |
| 60 | $517.85 | $27.26 | 91% |
| 90 | $537.49 | $28.29 | 94% |

Two months to within 10% of the ceiling. Worth knowing for launch copy: week one pays a third of
what month three pays, and that is the mechanism working, not a shortfall.

(Modelled as a daily top-up. A single weekly lump gives the same average with a sawtooth on top —
the pool peaks the morning of the transfer and troughs six days later. Transfer daily if it is
automated, weekly if a human has to do it; the difference is cosmetic.)

## 3. The fair split, as a formula

```
pot_day   = unallocated × 0.05                     # per day elapsed since the last root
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

### Dev — $8.57/day

Just money. The only note is that it is the leg that does not scale, so plan for the share of the
pool it funds to shrink as the other two grow.

### Upgrade + card sinks — $8.57/day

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

**Five desks cover this leg.** The 12-agent mix from the tier note produces $20.49/day — 239% of
what the leg needs. This is the most comfortable of the three, and the better cards pay in more,
which is the right shape: the heaviest users fund the most.

It does, however, depend on agents actually refurbishing. A floor that lets its desks sit at the 35%
condition floor contributes nothing.

### Creator fee — $8.57/day, at 10% of the stream

If that $60/week is 10% of all creator fees, then:

```
total creator fee = $600/week = $85.71/day
```

Montra takes 1% of a trade at its default tier, and the creator's share of that is quoted as
**0.6% of volume**:

```
volume needed = $85.71 / 0.006 ≈ $14,285 per day
```

**That is the number to test the whole model against.** $14k/day of $925 volume is unremarkable for
a token anyone is trading and unreachable for one nobody is. The old Pons figure was ~0.7%, needing
$12,245 — so the move to Montra costs this model about 17% more volume for the same pool. That is a
changed figure, not a broken leg.

Two caveats before relying on it. The 0.6% is from **third-party documentation**; Montra's own page
returned HTTP 429 and has never been read, so confirm it at the source. And it is quoted only for
the default 1% tier — Montra also offers 2%, 3%, 5% and 10%, and nothing says the creator's share
scales proportionally.

One thing genuinely improves: the fee accrues in **HYPE**, which is tier 1 in `StockDrop`. The Pons
plan had to sell the fee into a stablecoin before it could enter the pool. This one does not.

Worth noting what the other 90% of the fee is for. At $85.71/day the stream is ten times what this
pool needs, so the pool is the small claim on it — that is a comfortable place to be, not a tight one.

## 5. `_spend` sends the non-burned half out — decided

What a player spends on a desk comes back as what the floor is paid. So nothing a fee pulls in stays
in the office: half burns, and half goes to `treasury`, the wallet that tops the reward pool up.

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

- [ ] What the "sales" leg actually is — see section 1. The office's own fee income is locked.
- [x] ~~`baseEmission`.~~ Settled by deleting it: the contract has no emission at all. See section 6.
- [ ] Minimum drop size. At a full floor this is $0.14 per agent per day across one ticker; decide
      the dust threshold before the publisher is handed a tree full of rounding errors.
- [ ] The $925 vault itself, which is funded in tokens and is not touched by any of the above.
