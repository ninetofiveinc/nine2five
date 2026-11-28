# Running Nine2Five

What happens every day once the contracts are live, who can stop it, and what to do when a day goes
wrong. For getting them live in the first place, see [`LAUNCH.md`](../LAUNCH.md).

## The daily cycle

One epoch is 24 hours (`EPOCH = 1 days`, measured on `block.timestamp`). Once a day the publisher
draws an asset for every working desk, computes what each is owed, and commits a merkle root.

`.github/workflows/drops.yml` runs it at **01:20 UTC**, a little after the epoch rolls, and can be
fired by hand with `gh workflow run "Stock drops"`.

```
read the floor  →  draw one asset per desk  →  split each bucket  →  commit the root
                                                                         ↓
                                                              30 min challenge window
                                                                         ↓
                                                            promoted; claims can use it
```

**The draw is reproducible.** Each desk's asset is
`keccak(blockHash, address, epoch) % (assets its level opens)`, seeded from a block hash that is
recorded in the output. Anyone can replay the script against that block and get the same assignment.
It happens off chain because Elysium has no VRF, and because the only thing being randomised is
*which* ticker arrives — how much is the desk's mining share, which is not random at all.

**Roots are cumulative.** A leaf says the total an address has ever been owed in an asset, not what
is new. Someone who never claims simply accumulates, and one claim settles the lot. That is why the
ledger has to survive between runs — `tools/.drops/ledger.json`, committed back by the workflow.

**Do not move the ledger to a cache that can be evicted.** Losing it means recomputing cumulative
totals from nothing; publish a lower total than an address has already claimed and `claim` reverts,
stranding whoever is mid-claim.

### Running it by hand

```powershell
node tools/publish-drops.mjs                            # dry run: writes the tree, commits nothing
$env:PUBLISHER_KEY = "0x..."                            # from secrets/publisher.json
node tools/publish-drops.mjs --publish
```

Environment: `OFFICE`, `DROPS`, `PUBLISHER_KEY`, optionally `ELYSIUM_RPC` and `STOCKS`.

The dry run is also how you read the funding split — it ends with `next top-up, by what the floor
can be paid in:` and a percentage per asset. Those percentages are the answer to "how much HYPE
should I buy this week", reweighted by the power actually sitting at each level. Follow them rather
than a fixed ratio.

Re-running the same epoch is a no-op, so a catch-up run after a missed day is safe.

## The weekly top-up

$200 a week, by hand, into `StockDrop`. Two buckets, funded separately:

```powershell
node tools/fund-pool.mjs usdc 160     # tier 1 - the dev leg
node tools/fund-pool.mjs hype 1.2     # tier 2 - once desks have upgraded; see the split above
```

It goes through `fund()`, never a plain transfer: `StockDrop` has no `receive()` and its ERC-20 path
is `safeTransferFrom`, so a bare transfer in emits no `Funded` event and is not what the contract
expects. The script does `approve` then `fund()` in the right order and reads decimals off chain
rather than assuming them.

**On day one, buy no HYPE.** HYPE is tier 2 and every desk starts at level 1, so a level-1 floor
should be paid entirely in USDC. The HYPE bucket earns its first dollar when somebody upgrades, and
its share climbs toward a ceiling of 50%. See `contracts/NOTES-reward-math.md` §2b.

**Claiming the Montra creator fee.** It accrues in the hook, in the asset `$925` is paired against.
`claim(poolId, to)` sweeps the whole tab to `to`; `LaunchLens.creatorClaimable(hook, poolId)` reads
what that would pay. Claim to a wallet you control and then run `fund-pool.mjs` — never set the
recipient to `StockDrop` itself, for the `receive()` reason above.

## Who can do what

| Role | Can | Cannot |
| --- | --- | --- |
| `publisher` | commit a root, once per challenge window | hold anything, withdraw anything |
| `guardian` | veto a pending root within **30 minutes** | publish, withdraw, change a parameter |
| `owner` | `setAsset`, `setRoles`, propose/execute a withdrawal after **48 hours** | publish, veto |

`Nine2Five.sol` has **no roles at all** — no owner, no admin key, no upgrade path. Nothing about the
office can be changed after deploy. Everything below is `StockDrop` only.

A leaked publisher key costs a `setRoles` call: it holds nothing and can withdraw nothing. The worst
it can do is commit a wrong root, which is exactly what the guardian is for — so **the guardian must
not be the same address as the publisher**, and `deploy.ps1` refuses that configuration.

### Vetoing a bad root

A root waits 30 minutes before claims can use it. Inside that window:

```solidity
veto()   // guardian only
```

It restores `lastPublishAt` to what it was, so the release cap is not consumed by the discarded
root, and deletes the pending entry. After 30 minutes it is promoted and there is no undo — the next
root can only correct it by publishing different cumulative totals, and those can never go *down*
for an address that has already claimed.

### Withdrawing from the pool

Two steps, 48 hours apart, owner only:

```solidity
proposeWithdraw(asset, amount, to)   // returns an id, sets readyAt = now + 48h
executeWithdraw(id)                  // after readyAt
cancelWithdraw(id)                   // any time before
```

Only **unallocated** balance can leave — what is committed to agents is not withdrawable. The delay
exists so a custodian wallet going wrong is visible for two days before anything moves.

## When a day goes wrong

**The workflow failed.** Nothing is lost: the epoch has not been drawn, so re-run it. Re-running a
drawn epoch is a no-op, so a catch-up run cannot double-pay.

**Several days were missed.** Each run draws the current epoch only. The contract's release cap
scales with elapsed days (`free × 500 × elapsed / (1 days × 10_000)`), but the publisher always
commits a flat 4%, so a gap simply means those days paid nothing. The pool grew in the meantime.

**A bucket is empty.** The desks drawn to that asset get nothing that epoch and `splitBudget` skips
them. The other bucket still releases its full share, so total outflow is unchanged — it is lumpier,
not smaller. Fix it by funding to the split the dry run prints.

**A root went out wrong.** Veto inside 30 minutes. Past that, publish a corrected root next epoch
with the right cumulative totals; an address that over-claimed cannot be clawed back, and one that
under-claimed is made whole automatically because the totals are cumulative.

**An asset needs adding or removing.** `setAsset(asset, allowed, tier)` from the owner, then add it
to the `STOCKS` secret so the publisher draws it. No redeploy, and this is the path the empty tiers
3 to 5 are waiting on.

## Watching it without the app

`public/watch.mjs` is a zero-dependency terminal watcher. The panel hands out the command:

```
curl -fsSL https://nine2five.studio/watch.mjs -o watch.mjs && node watch.mjs n25_<key> https://nine2five.studio
```

The key is the holder's **public address**, base64url'd so it is short enough to paste. It is not a
secret and not a private key: the script only ever makes `eth_call` reads, has no wallet code in it,
and cannot sign. Anything that asks for a private key to watch a desk is not this.
