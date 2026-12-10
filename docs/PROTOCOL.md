# Nine2Five — how it works

**Mining stopped on 10 December 2026.** The publisher draws no further epochs and the reward pool is
being closed: the owner has proposed withdrawing what the pool had not promised to any desk, through
the pool's own 48-hour timelock. What a desk was already paid stays in the pool and can still be
pulled. The rest of this page describes the office as it ran.

An office on Elysium. Hold $925, take one of 200 desks, and your agent works the shift
whether or not you are watching. It is paid in real assets — USDC, HYPE and, from level 3,
tokenised stock — out of a pool that is topped up by hand.

The protocol mints nothing. Every $925 that passes through it is destroyed.

<!-- fig: office-plan -->

---

## 1. The one-paragraph version

Holding 1,000,000 $925 qualifies an address for a desk. A desk has a **graphics card**, which decides
how fast it mines, and a **level**, which decides which assets it may be paid in. Each epoch — one
day — the whole floor shares a pool of real assets, split by mining power. Desks wear out and have
to be refurbished. Upgrading, fitting a card and refurbishing all cost $925, and all of it is burned.

---

## 2. The two levers, and why they are separate

| Lever | Decides | Costs |
| --- | --- | --- |
| **Card** | how much you are paid | 240 $925 (~$20) |
| **Level** | what you are paid *in* | 120 $925 (~$10) per step |

This split is the core design decision and it is worth stating why.

**Mining power is zero-sum.** Your share is your power divided by the floor's power. When everybody
upgrades, every share returns to where it started — so a lever that only sells power is a treadmill
that extracts tokens and gives nothing back.

**Breadth is not zero-sum.** A level-4 desk being paid in its own ticker takes nothing from the desk beside
it. Levelling up buys a *different* reward, not a bigger slice of the same one.

So a level-1 desk with the top card out-earns a level-5 desk with the stock card. That is not a bug;
it is the whole point. `test_level_buys_breadth_not_power` pins it.

<!-- fig: two-levers -->

---

## 3. The numbers

### Cards

| Card | Power | Wear / epoch | Cost | Upkeep |
| --- | --- | --- | --- | --- |
| Ledger 4 | 1,000 | 2.0% | issued with the desk | 117 $925 every 33 days (~$9.95) |
| Quant 8X | 1,450 | 2.4% | 240 $925 (~$20) | 170 $925 every 27 days (~$14.42) |
| Arbiter 16 Pro | 2,100 | 3.94% | 240 $925 (~$20) | 246 $925 every 16 days (~$20.88) |

Both paid cards cost the same deliberately: what separates them is upkeep, not price. The Arbiter's
wear is set so that its *net* lands on the Quant's — see section 7.

<!-- fig: ui-card -->

### Levels

**The ladder is laddered by funding source.** Each source happens to arrive as a different asset, so
the tier mechanism — which gates by asset — can express it without a single contract change.

| Level | Desk | Unlocks | Paid from | Cumulative menu |
| --- | --- | --- | --- | --- |
| 1 | Hot desk | USDC | the dev's weekly top-up | 1 asset |
| 2 | Single screen | **HYPE** | the creator fee on Montra | 2 |
| 3 | Dual screen | **wNVDAx**, NVIDIA | the dev, bought with HYPE | 3 |
| 4 | Trading desk | **wQQQx**, Nasdaq-100 | the dev, bought with HYPE | 4 |
| 5 | Corner office | **wSPYx**, S&P 500 | the dev, bought with HYPE | 5 |

Each tier is cumulative, and every level above the first holds exactly one slot. An upgrade costs a
flat 120 $925 and buys breadth rather than power: one more asset the desk can be paid in.

**What level 2 actually buys is the difference between being paid dollars and being paid an asset
that can move.** A hot desk earns USDC. A single screen also earns HYPE — the gas token, and the
thing the creator fee arrives as. That is a real product without needing an equity to exist.

<!-- fig: ui-desk -->

**Levels 3 to 5 pay tokenised stock.** Three wrapped xStocks were registered on the pool on
4 December 2026 — `wNVDAx` at level 3, `wQQQx` at level 4, `wSPYx` at level 5 — through `setAsset`,
with no redeploy. They are the wrapped form on purpose: a plain xStock's balance moves when a
dividend lands, and a pool that counts what it owes in fixed amounts cannot hold that. Addresses,
how each was verified, and how the buckets are bought and funded are in `docs/STOCKS.md`.

<!-- fig: stock-intro -->

**A level is only worth what its bucket holds.** A desk draws one asset an epoch from the ones its
level opens, and is paid 4% of that asset's bucket, shared with the other desks that drew it. The
draw does not weigh the buckets, so a stock bucket much thinner than the USDC and HYPE ones makes an
epoch that lands on it a lean one. The stock buckets were opened with a small first purchase; what
each holds is on the Statistics sheet in the app, read from the contract.

**One honesty note.** The source-per-tier story is narrative, not mechanism. `StockDrop`'s buckets
are keyed by asset, not by who funded them, so USDC from the creator fee and USDC from the dev land
in the same bucket and nothing on chain enforces the split. More practically: the creator fee is the
smaller leg, so once enough desks reach level 2 the HYPE bucket will need topping up from the dev's
pocket too. Treat the table as what each level is *paid in*, which is enforced, rather than where
the money came from, which is not.

Tier 5 holds nothing at launch, deliberately. It is where assets added after launch are registered,
so the corner office is the first desk that can be paid in a new listing. Which ticker sits in which
tier is set on `StockDrop` and can be changed later through `setAsset` — unlike everything in
`Nine2Five`, which has no admin key at all.

### Constants

```
EPOCH             1 day
SEATS             200
HOLD              1,000,000 $925     0.1% of a 1,000,000,000 supply
CONDITION_FLOOR   35%
REFURB_RATE       0.18 $925 per point of power restored
```

---

## 4. The maths

### Mining power

```
condition(t) = max(0.35, 1 − wear_card × (t − refurbishedAt) / EPOCH)
power        = cardPower(card) × condition
```

Condition falls continuously from the moment a desk is refurbished, and stops at 35%. A desk left at
the floor still mines — at just over a third of what it could.

<!-- fig: wear-curve -->

### What a refurbishment costs

```
refurbishCost = cardPower × REFURB_RATE × (1 − condition)
```

Priced per point of power restored, so there is no clever moment to do it: the cost per point never
changes. What changes is whether it is worth it, which depends entirely on the floor.

A tidy consequence: the recurring upkeep of a desk per day is

```
cardPower × REFURB_RATE × wear
```

The `(1 − condition)` and the cycle length cancel out. That is where the upkeep column above comes
from.

<!-- fig: ui-wear -->

### Your share of a drop

```
share_i  = cardPower_i × condition_i / Σ cardPower_j
payout_i = pot × share_i
```

**Note the denominator: rated power, with no condition in it.** This is not a typo and it is not the
obvious formula.

The obvious formula — dividing by condition-weighted power so shares always sum to 100% — turns wear
into a **transfer** from worn desks to fresh ones. Here, wear is a cost the desk pays and nobody
else collects: when desks are worn, the shares sum to *less* than the pot and the remainder is
simply not committed. It stays in the pool and lengthens the runway.

`tools/check-drops.mjs` pins this: a fresh desk is paid exactly the same whether its neighbour is
worn or not.

### Employee of the week

A week is seven epochs, counted from epoch 0. Every draw adds each desk's mining power, as the office
reports it at that draw, to the desk's score for the week. The first draw of the next week closes
it: the desk with the highest score is the employee of the week, and a tie goes to the lower address.

The winner is paid a bonus of **1% of what is free in the USDC bucket**, through the same root as
the draw, and wears the badge on the floor until the next week is closed. USDC is tier 1, so a desk
at any level can win it. The score rewards exactly what the rest of the page asks of a desk: be
seated every day, hold a fast card, and keep it refurbished.

Scores and winners live in the publisher's ledger and are published with the proofs, so the week can
be replayed from the chain: each draw records its block, and `floor()` at that block gives every
desk's power.

---

## 5. The reward pool

The protocol pays in assets it does not create. The pool lives in `StockDrop`, is funded in USDC by
hand, and is drawn down by the publisher once per epoch.

### Funding

**$200 a week, from two sources.** The dev, and the creator fee that $925 earns on Montra. Neither is
enforced on chain; both are manual transfers.

| Leg | Per week | Arrives as | Funds |
| --- | --- | --- | --- |
| Dev, out of pocket | $160 | USDC | tier 1 |
| Creator fee on Montra | $40 | HYPE | tier 2 |

The Montra fee accrues in **HYPE**, which is tier 2 — so unlike the Pons plan, which had to be sold
into a stablecoin first, that leg goes into the pool as it arrives with nothing to convert. It is
also why the ladder works at all: the two sources happen to arrive as the two assets the two tiers
pay in.

The $40 figure assumes the whole creator fee is routed to the pool, which needs roughly **$952 a day
of trading volume** at Montra's default 1% tier. Below that the dev leg has to cover more than $160.
See `contracts/NOTES-reward-math.md` §4.

Player fees do **not** fund the pool. Every $925 spent on a desk is burned outright, so the money
that leaves a player's wallet leaves the supply — it does not come back as a reward.

### Why it does not run out

`StockDrop` allows at most **5% of a bucket's free balance per day**, but that is a cap. The
publisher commits **4%** (`DROP_BPS = 400`), kept under the cap so a late run cannot bump into it.
4% is the rate that decides what a holder receives, so it is the rate to model.

Funded once, a bucket decays; topped up at a steady rate `X`, it settles where inflow equals
outflow:

```
0.04 × P = X   →   P = 25X
```

**A pool holds twenty-five days of its own income.** At $28.57/day in, it settles around **$714** and
pays **$28.57/day forever**.

| Week | Pool | Paid that week |
| --- | --- | --- |
| 1 | $177.54 | $29.56 (15%) |
| 2 | $310.95 | $71.93 (36%) |
| 4 | $486.53 | $127.68 (64%) |
| 8 | $641.66 | $176.94 (88%) |

Two months to within 12% of the ceiling. Week one pays a sixth of what a steady week pays, and that
is the mechanism working, not a shortfall. Seed the pool with $714 up front if you want it full on
day one.

<!-- fig: pool-ramp -->

**That $714 is two buckets, but not two equal buckets.** USDC and HYPE are separate, each releasing
4% of its own balance. Because HYPE is tier 2, a level-1 desk never opens it — so **on day one the
whole $714 goes into USDC and no HYPE is bought at all.**

<!-- fig: ui-holdings -->

The HYPE share grows as desks upgrade, toward a ceiling of 50% that it reaches only if every desk on
the floor is level 2 or higher:

```
HYPE share = (rated power at level 2+ ÷ 2) ÷ (total rated power)
```

`conversionPlan()` in `tools/publish-drops.mjs` is that formula, and a dry run prints the split every
time. Follow it rather than a fixed ratio: fund a bucket nobody can draw from and the money sits
there, and underfund one that desks are drawing from and those desks are paid in lumps instead of
daily. See `contracts/NOTES-reward-math.md` §2b.

### What to convert the USDC into

Not everything, and not on arrival. `conversionPlan()` in `tools/publish-drops.mjs` reads the levels
actually sitting at the desks and prints the split every run. A desk contributes its rated power
evenly across every asset its level opens, which is the *expected* demand rather than one epoch's
draw — stable enough to buy against.

A floor of level-1 desks asks for nothing but tier 1. Higher tiers only start drawing budget once
somebody has levelled into them, so no money is parked in a token nobody can receive.

---

## 6. Worked example — a floor of 20

7 × L1 Ledger, 3 × L1 Quant, 4 × L2 Ledger, 2 × L3 Quant, 2 × L4 Quant, 1 × L4 Arbiter, 1 × L5
Arbiter. Total rated power **25,350**. Pool at steady state, paying $28.57/day.

| Desk | Share | Per day | Per month |
| --- | --- | --- | --- |
| Ledger 4 | 3.945% | $1.13 | $33.81 |
| Quant 8X | 5.720% | $1.63 | $49.03 |
| Arbiter 16 Pro | 8.284% | $2.37 | $71.01 |

Note that **level does not appear**. The L1 Quant and the L4 Quant earn exactly the same amount —
they differ only in which tickers that amount can arrive as.

<!-- fig: ui-profit -->

### Net of upkeep

| Card | Income | Upkeep | Net |
| --- | --- | --- | --- |
| Ledger 4 | $1.13 | $0.31 | **$0.82** |
| Quant 8X | $1.63 | $0.53 | **$1.10** |
| Arbiter 16 Pro | $2.37 | $1.26 | **$1.11** |

### Payback on a card

Measured on **net**, not on income. Gross, the Arbiter looks like it pays for itself in sixteen days
— which is exactly the number that hid the problem in section 7, because it bills none of the
refurbishments that earning it requires.

| Card | Extra net per day vs Ledger | Pays back in |
| --- | --- | --- |
| Quant 8X | $0.28 | 73 days |
| Arbiter 16 Pro | $0.29 | 70 days |

---

## 7. Why the Arbiter wears at 3.94%

It did not. At 3.1% the Arbiter beat the Quant on **every** axis at the same price — higher income,
higher net, faster payback — so the middle card was dead and the choice the table exists to create
never happened.

Two fixes were on the table. Pricing them apart (Arbiter at 480 $925) leaves the Arbiter strictly
better per day and turns the decision into one about capital, which only separates players by how
much they brought. Running the Arbiter hotter separates them by what they are willing to maintain,
which is a decision anyone can make at any size. That is the one that was taken.

At **3.94%** an epoch the two paid cards land level on net, $1.10 against $1.11, from opposite
directions:

| Card | Income | Upkeep | Net | Refurbish every |
| --- | --- | --- | --- | --- |
| Quant 8X | $1.63 | $0.53 | $1.10 | 27 days |
| Arbiter 16 Pro | $2.37 | $1.26 | $1.11 | 16 days |

The Arbiter earns twice the Quant's gross and spends it back on upkeep. So it is the better card for
a desk that is watched — a neglected Arbiter falls to the 35% floor in sixteen days and then mines at
a third of its rating while still having cost twice as much to feed. The Quant forgives three more
weeks of not looking.

It also makes the Arbiter the card that is sensitive to the pool: upkeep is paid in $925 whatever the
pool pays, so if the floor fills and each share shrinks, the high-upkeep card is the first to stop
being worth running. That is a real decision, and it is the one the table was always meant to pose.

---

## 8. Supply

$925 is a fixed-supply token launched on Montra at **1,000,000,000 tokens, 18 decimals**. Montra
offers 1B, 10B, 100B or 1T, so that figure is a launch decision, not a property of the launchpad —
and `holdAmount` is immutable, so it has to be the one the office was deployed against. The token
itself has no owner, no mint, no transfer tax, no pause and no upgrade path, per Montra's own docs.
Nine2Five **cannot mint**, has no mint function, and
holds no balance of it.

What the protocol does to supply:

- **Destroys.** Every upgrade, card and refurbishment is burned whole, straight to the dead address.
  It never touches the contract's balance, so there is nothing to withdraw and no function to
  withdraw with.
- **Locks up nothing.** Qualifying for a desk is a balance check — `balanceOf(msg.sender) >= hold`.
  No transfer, no deposit, no lock. A holder keeps every token and can sell at any moment; they lose
  the seat, not the money.

A full floor of 200 desks represents 200,000,000 $925 held in private wallets — 20% of supply, none
of it in a contract.

---

## 9. The contracts

### `Nine2Five.sol`

Decides who has a desk, how fast it runs, and what it may be paid in. Burns fees. **Pays nothing.**

No owner, no admin key, no upgrade path, no withdraw. Everything in it is fixed at deploy except the
desks themselves.

| Function | Who | Does |
| --- | --- | --- |
| `claimSeat` | anyone holding | takes a free desk |
| `upgrade` | seated | +1 level, burns 120 $925 |
| `fitCard` | seated | swaps the card, burns 240 $925, carries condition across |
| `refurbish` | seated | condition back to 100%, burns the cost |
| `setLook` | seated | character, skin, nickname |
| `leaveSeat` | seated | gives the desk up |
| `evict` | **anyone** | frees a desk whose holder has sold below the threshold |
| `floor` / `agent` | view | the whole office, for drawing it and for splitting a drop |

### `StockDrop.sol`

Holds the pool and pays it out against cumulative merkle roots.

Has roles: an owner (manages the catalogue and can withdraw unallocated balance after 48 hours), a
publisher (commits roots), and a guardian (can veto a root within 30 minutes).

`tierOf` records which desk level each asset is reserved for. **Nothing in `claim` reads it** — and
that is deliberate. A drop is earned across an epoch at the level the desk held *then*, so a check
at claim time would get both ends wrong: an address that levels up afterwards would collect an asset
it never earned, and one that leaves its seat falls to level 0 and would lose a drop it did earn.
The rule belongs in the publisher, and `tierOf` is what lets anyone audit a published tree against
it. `test_claim_does_not_read_the_tier` exists to stop someone "fixing" this.

---

## 10. Running it

### Deploy

```
TOKEN_925=0x…  OWNER_ADDRESS=0x…  PUBLISHER_ADDRESS=0x…  GUARDIAN_ADDRESS=0x…
forge script script/Deploy.s.sol --rpc-url elysium --broadcast
```

Optional: `SEATS` (200), `HOLD_AMOUNT` (1,000,000e18).

The office needs no funding. `StockDrop` does: send it USDC, and the stock tokens for whichever
tiers the floor has reached.

### Publish a drop

```
OFFICE=0x… DROPS=0x… node tools/publish-drops.mjs              # dry run
OFFICE=0x… DROPS=0x… PUBLISHER_KEY=0x… node tools/publish-drops.mjs --publish
```

Writes `public/drops.json` (the proofs the page fetches) and `tools/.drops/ledger.json`. The page
reads the repo's own copy of the proofs, so a day's drop reaches holders without a deploy.

The contract lets one root newly commit at most 5% of an asset's free balance per day since the
last root. The publisher cuts the draw to fit that rather than ask for more and be refused. The
ledger can also carry `arrears`: amounts owed to a desk from epochs that passed before the publisher
was running. They are paid first, into whatever room the cap has, and the rest waits for the next root.

**The ledger must survive between runs.** Roots are cumulative; if it is lost, the next tree promises
less than the last one did, `publish()` refuses the lower total, and anyone mid-claim is stranded.
`.github/workflows/drops.yml` runs this daily and commits the ledger back for exactly that reason —
do not swap it for a cache that can be evicted.

<!-- fig: epoch-loop -->

### Watching a desk from a terminal

A holder does not have to open the app to see their agent. The panel gives them one line to paste:

```
curl -fsSL https://nine2five.studio/watch.mjs -o watch.mjs && node watch.mjs n25_<key>
```

It prints the desk, its energy, mining power, share of the floor, what it earns a day, what is
waiting to be pulled, and the state of the floor — refreshing on a timer until stopped.

**The key is the holder's public address**, base64url'd so it is short enough to paste. It is not a
secret and it cannot sign: `watch.mjs` makes `eth_call` reads and nothing else, has no wallet code
in it at all, and never prompts for anything. Nothing in Nine2Five will ever ask a holder to paste
a private key, and the script says so in its own header.

The script has **no dependencies**. It speaks JSON-RPC over `fetch` and decodes the handful of
return values by hand, so it runs on a bare Node install with nothing to audit but the one file.
Function selectors are hard-coded because that is cheaper than shipping a keccak implementation to
compute four constants.

`tools/check-drops.mjs` checks the key against both implementations — the encoder in the page and
the decoder in the script never import each other, which is exactly where a format quietly drifts.

### Checks

```
npm run check        # 11 browser and logic checks
npm run check:drops  # the publisher's money maths, no browser
cd contracts && forge test
```

---

## 11. Still open

Split by whether deploying settles it forever. `Nine2Five.sol` has no owner, no admin key and no
upgrade path, so the first list is the only one that has to be right before the transaction is
signed.

**Permanent at deploy**

- [x] ~~The card table~~ — settled: the Arbiter wears at 3.94%. See section 7.
- [x] ~~Wear per desk or per card?~~ **Per card**, as shipped: `cardWear` is indexed by card, which
      is what makes the fast card the dirty one and leaves a cooling upgrade something to do.
- [x] ~~A bounty for calling `evict`?~~ **No.** `evict` stays unpaid. A bounty would have to be minted
      or taken out of the pool, and the contract mints nothing and the pool belongs to the floor;
      paying it would mean the desks fund the eviction of their neighbours. Anyone can still call it
      for free, and the seat is worth more to the caller who wants to sit in it than any bounty.
- [ ] Owner address for `StockDrop` — custodian of the pool. **Blocking.**
- [ ] Guardian address for `StockDrop` — the root veto. **Blocking.** Cannot be the publisher.

**Changeable afterwards**

- [x] ~~Which tickers sit in which tier.~~ Shipped as the table in section 3, laddered by funding
      source: USDC at tier 1 (the dev's top-up), HYPE at tier 2 (the Montra creator fee), and one
      empty slot at each level above that. `setAsset` is `onlyOwner`, so this is the one launch guess
      that can be re-cut — which is exactly what the move to Elysium now relies on.
- [x] ~~Whether the pool is seeded to $714 on day one or allowed to ramp over two months.~~
      **Seed it to $714, all of it USDC.** The publisher commits 4% of a bucket's balance a day, so a
      bucket settles at twenty-five days of its own income: $714 is exactly what makes the $28.57/day
      on the page true from the first epoch. It goes entirely into tier 1 because HYPE is tier 2 and
      no desk has upgraded on day one — buy HYPE once `conversionPlan()` starts asking for it. Start
      at one week's $200 instead and the floor earns about $8/day during the week most people look at
      it, which is a credibility problem the economics do not need. The cheaper path is defensible if
      the floor is thin at launch — a half-full floor splitting $28.57 is already generous per desk —
      but then the page should not quote the steady-state number.
