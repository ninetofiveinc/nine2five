# Launch

Everything is prepared. This is the order to run it in, and nothing here needs a decision made
mid-flight — the decisions are in `docs/PROTOCOL.md` §11 and the only two still open are the owner
and guardian addresses, which step 1 asks for.

Read step 0 once. After that each step is one command.

| Step | State |
| --- | --- |
| 1 Fill in four values | **done** 3 Dec 2026 — owner, guardian and deployer were generated into `secrets/` |
| 2 Deploy the contracts | **done** 3 Dec 2026 — see the addresses below |
| 3 Record the addresses | **done** — `src/chain.js` |
| 4 GitHub | **pushed** 3 Dec 2026; the repo is now `ninetofiveinc/nine2five` and public; `OFFICE`, `DROPS` and `ELYSIUM_RPC` are set and the job runs green on an empty floor. **`PUBLISHER_KEY` is still to add, by hand** (below), and the publisher still needs its 0.05 HYPE |
| 5 Fund the pool | **funded** 4 Dec 2026 with 47.74 USDC and 0.765 HYPE (see `tools/swap-hype-usdc.mjs`); nothing is paid out until step 4 is finished |
| 9 Tokenised stock at levels 3 to 5 | **live** 4 Dec 2026 — `wNVDAx`, `wQQQx`, `wSPYx` registered and each bucket opened with about $1.20; they need topping up, see [docs/STOCKS.md](docs/STOCKS.md) |
| 6 First epoch | after 4 and 5 |
| 7 Deploy the site | **done**, re-run after step 3 |
| 8 Revoke the Vercel token | waiting on you |

Deployed on Elysium (chain 99901), read back off chain after the broadcast:

| | |
| --- | --- |
| `Nine2Five` | `0x18549BA5E65190d4254CE9184E24b78F54ad9333` |
| `StockDrop` | `0xfB5D12210ea54C4801FF4425b487C87b200Ea40C` |
| `$925` | `0x1928E398cfEEC8479CAC7cAa901cBf6bf25ab2b1` |
| owner and guardian | `0xa707BE7666ce8139Ec5B55326464931F6593c7E4` — key in `secrets/owner.json` |
| publisher | `0x1A52A746af4837D9741cf86B753245228F31e581` — key in `secrets/publisher.json` |
| deployer | `0x90F220e0b9f54e2088cCF984A0E80Fe15480E882` — key in `secrets/deployer.json`, about 0.088 HYPE left on Elysium |

`secrets/owner.json` is the pool's custodian. Back it up somewhere that is not this folder, or move
the roles to a wallet held properly with `setRoles`.

HYPE reaches Elysium through `node tools/bridge-hype.mjs <amount> --send`, from HyperEVM.

**What the app shows now.** Seats, levels and burns are real transactions. The other agents on the
floor, the pool and every earnings figure are still the sample floor: the app does not read the
on-chain roster (`readFloor` in `src/chain.js` is written and not wired in), and nobody is paid
until steps 4 to 6 are done. The note at the foot of each panel says so.

---

## 0. Before anything

Two things decide whether the rest can be undone.

**`Nine2Five.sol` has no owner, no admin key and no upgrade path.** Every value the constructor is
given is given once. A wrong `$925` address or a wrong seat count means deploying again from zero and
abandoning the first contract. Step 2 simulates first for this reason; do not skip it.

**The `$925` token must already exist on Elysium.** Nothing below works without its address. If
Montra has not created it yet, that is the first job and this file waits.

**This project changed chains.** Everything here targets **Elysium, chain id 99901**, gas paid in
HYPE. Anything you find that still says Robinhood Chain, 4663, USDG, ETH-for-gas or Pons is stale —
report it rather than working around it. `docs/MIGRATION-elysium.md` is the record of what moved and
what is still open; read its section 3.1 before you launch, because the upgrade ladder above level 1
has nothing behind it yet.

Tools this runbook uses:

```powershell
winget install --id GitHub.cli --source winget   # step 4, if you want it automated
npm i -g vercel                                  # step 7
```

Foundry is installed at `%USERPROFILE%\.foundry\bin` and is not on PATH; `tools/deploy.ps1` adds it
for itself, so nothing here needs it. Note that **`cast.exe` is blocked by Application Control on
this machine** while `forge.exe` runs fine. Every chain read and write in this runbook therefore goes
through node and viem instead, which needs no install and nothing unblocked. If you copy a `cast`
command from somewhere else, expect it to fail.

This machine has Windows PowerShell 5.1 and no `pwsh`, so the scripts below are run as
`.\tools\<name>.ps1`. If the execution policy refuses one:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File tools\deploy.ps1
```

---

## 1. Fill in four values

`.env.deploy` already exists, gitignored, with everything else filled in. Open it and paste:

| Value | What it is |
| --- | --- |
| `TOKEN_925` | the `$925` contract address from Montra |
| `DEPLOYER_KEY` | a key with HYPE on Elysium for gas. Gets no role afterwards |
| `OWNER_ADDRESS` | your wallet. Custodian of the pool |
| `GUARDIAN_ADDRESS` | your wallet. Can veto a bad root within 30 minutes |

The publisher is already there — `0x1A52A746af4837D9741cf86B753245228F31e581`, key in
`secrets/publisher.json`. Both files are gitignored; confirm with `git status` if you want to see
that they do not appear.

Paste the deployer key into the file, not into a terminal or a chat window. Both keep a log.

---

## 2. Deploy

```powershell
.\tools\deploy.ps1              # simulates, signs nothing
.\tools\deploy.ps1 -Broadcast   # for real
```

The simulation prints the four addresses and the gas, checks that **the RPC really is chain 99901**
and that `TOKEN_925` has bytecode on it, and refuses if the publisher and guardian are the same
address. Read the four addresses back before you add `-Broadcast`.

The chain-id check is new and it is there because this project moved networks: an `.env.deploy` left
pointing at the old RPC would deploy a working office onto the wrong chain, and the first sign of it
would be a floor nobody can reach.

Two contracts are created: `Nine2Five` (the office) and `StockDrop` (the pool). A dry run against
live chain 99901 on 28 November 2026 measured **4,674,043 gas, about 0.0047 HYPE** at the 1.0 gwei
forge quoted — so the deployer needs very little, but it does need some. (`eth_gasPrice` read 0.5
gwei at the same moment; forge pads its estimate, and either way the number is small.)

That is down from 4,858,758 on Robinhood Chain, because the constructor now registers two assets
instead of five.

Note that forge prints the amount as "ETH". It means the native currency, which here is HYPE.

---

## 3. Record the addresses

```powershell
node tools/record-deploy.mjs
```

`contracts/broadcast/` is gitignored, so the `DEPLOYED` block in `src/chain.js` is the only record
that survives a clean checkout. This reads the two addresses out of the broadcast log and the token
out of `.env.deploy` and writes all three in, so they agree with what was actually signed.

That block is also what flips the interface from sample data to chain state. Commit it:

```powershell
git add src/chain.js; git commit -m "Point the office at its deployment"
```

---

## 4. GitHub — without this there is no reward pool

`.github/workflows/drops.yml` is what actually pays the floor: once a day it draws the epoch, signs
one `publish()` and commits the cumulative ledger back. It only runs on GitHub. Until this step is
done, nothing is paid no matter what is deployed.

```powershell
.\tools\setup-github.ps1
```

Creates a private repo, pushes, and sets `PUBLISHER_KEY`, `OFFICE`, `DROPS` and `ELYSIUM_RPC`.
`PUBLISHER_KEY` is piped from `secrets/publisher.json` into `gh` — it is never printed and never
becomes a shell argument.

Then send the publisher a little HYPE for gas — **0.05 HYPE** covers months at Elysium's current
0.5 gwei. It is a plain transfer to an ordinary address, so do it from your wallet:

```
to      0x1A52A746af4837D9741cf86B753245228F31e581
amount  0.05 HYPE
chain   Elysium (99901)
```

### By hand, without `gh`

1. Create a private repo on GitHub, then `git remote add origin <url>; git push -u origin HEAD`
2. Settings → Secrets and variables → Actions → New repository secret, four times:
   - `PUBLISHER_KEY` — the `privateKey` field in `secrets/publisher.json`
   - `OFFICE` and `DROPS` — the addresses step 3 wrote into `src/chain.js`
   - `ELYSIUM_RPC` — `https://rpc.elysium.kinetiq.xyz`

---

## 5. Fund the pool

`StockDrop` creates nothing. It divides what is inside it, and the publisher hands out only what is
actually there. At steady state the design is $200/week in, paying $28.57/day across the floor — see
`contracts/NOTES-reward-math.md`.

USDC is the intended top-up, and it is tier 1, so the lowest desk on the floor can be paid the day it
lands. On Elysium tier 1 is the *only* tier with anything in it, so for now it is also the only
top-up that does anything.

**Do not transfer tokens straight to the contract address.** `StockDrop` has no `receive()`, and the
ERC20 path is `safeTransferFrom`, so funding is `approve` then `fund()` — a bare transfer emits no
`Funded` event and is not what the contract expects. The script does both calls in the right order
and reads the decimals off chain rather than assuming them:

```powershell
node tools/fund-pool.mjs usdc 714    # the whole seed goes here on day one - see below
```

**$714, not $200.** The publisher commits 4% of a bucket's balance a day (`DROP_BPS = 400`, under
the contract's 500 cap), so a bucket settles at twenty-five days of its own income. $714 inside is
what makes the $28.57/day the landing page quotes true from the first epoch; one week's $200 pays
about $8/day during the week most people will look.

**Buy no HYPE yet.** USDC is tier 1 and HYPE is tier 2, and each bucket releases 4% of its *own*
balance — but a level-1 desk never opens tier 2, and on day one every desk is level 1. HYPE sent now
would sit in a bucket nobody can draw from. The HYPE bucket earns its first dollar the day somebody
upgrades.

From then on, take the split from the publisher instead of guessing:

```powershell
node tools/publish-drops.mjs    # dry run, commits nothing, prints the split
```

It ends with `next top-up, by what the floor can be paid in:` and a percentage per asset, reweighted
by the power actually sitting at each level. HYPE's share climbs toward a ceiling of 50% and cannot
pass it. Multiply the percentages by that week's top-up; convert the HYPE share to tokens at
whatever the price is when you buy, since the script deliberately does not guess a price.

After that it is $200 a week to hold the level. If the floor is thin at launch, less is defensible —
but then take the steady-state figure off the landing page first.

It refuses an asset that is not in the catalogue, an amount finer than the token's decimals, and a
balance that will not cover it. It pays with `FUNDER_KEY` from `.env.deploy`, falling back to
`DEPLOYER_KEY` so the first week needs nothing extra filled in.

---

## 6. Run the first epoch by hand

Do not let the schedule do it first. The cron runs at 01:20 UTC daily; trigger one now and watch it.

```powershell
gh workflow run "Stock drops"
gh run watch
```

Without `gh`: the repo's Actions tab → **Stock drops** → *Run workflow*. The schedule and the manual
trigger run the same job, so this is also how you catch up a day the cron missed.

The job runs `tools/check-drops.mjs` before anything is signed, so bad maths fails the run rather
than landing a bad root. A successful run commits `tools/.drops/ledger.json` and
`public/drops.json`. Pull them back down:

```powershell
git pull
```

The ledger is the only backup of what each address has been owed. If it is ever lost, the next tree
promises less than the last, `publish()` refuses the lower total, and anyone mid-claim is stranded.
It is tracked on purpose — do not add it to `.gitignore`.

If a root looks wrong, the guardian has 30 minutes to veto it.

---

## 7. Deploy the site

**Already done once.** `nine2five.studio` and `app.nine2five.studio` are serving the current build:
the pool section, the corrected economics, the fixed tier ladder, and no guest button. The project is
linked locally, so this is the command for every deploy after a change:

```powershell
npm run check          # 11 browser and logic checks
npm run build          # docs, vite, then arrange-dist
vercel --prod
```

Run it again after step 3, so the office picks up the deployed addresses from `src/chain.js`. Until
then the app reads sample data, which is correct behaviour for an undeployed protocol rather than a
bug.

`vercel` needs a token or a login. The one used so far should be treated as public — see step 8.

`vercel.json` routes `app.nine2five.studio` to `/app/`, and `tools/arrange-dist.mjs` moves the
landing to the root — Vercel checks the filesystem before rewrites, so the move has to happen on
disk. Both are already wired; `npm run build` does it.

After it is up, check that the office reads chain state rather than sample data, which is what
step 3's commit switches on.

---

## 8. Then, separately

- **Revoke the Vercel token** `vcp_1FRy8…` and issue a new one. It was pasted into a chat in
  plaintext, which means it should be treated as public.
- Decide which tickers sit in which tier. Changeable any time through `setAsset` — see
  `docs/PROTOCOL.md` §11.

---

## If something goes wrong

| Symptom | Cause |
| --- | --- |
| `deploy.ps1` names missing variables | step 1 is incomplete; it refuses to deploy half-configured |
| `TOKEN_925 has no code` | wrong address, or the token is on a different chain |
| `publisher cannot veto itself` | publisher and guardian are the same address |
| `No broadcast log` from `record-deploy.mjs` | the deploy was a simulation; a simulation writes nothing |
| workflow fails at `git add` | `tools/.drops/ledger.json` got re-ignored; it must stay tracked |
| the office shows sample data | `src/chain.js` still has `zeroAddress`, or the build predates step 3 |
| `cast.exe ... blocked by Application Control` | expected on this machine; use the node scripts here |
| funding "worked" but the pool shows nothing | tokens were transferred directly instead of through `fund()` |
| `is not in the catalogue` | the owner has to `setAsset` that asset before it can be funded |
