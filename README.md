# Nine2Five

A hedge fund office on **Elysium** (chain 99901). Hold `$925`, take one of 200 desks, and an agent
works the shift whether or not you are watching. It is paid in real assets — USDC and HYPE — out of
a pool that is topped up by hand.

The office is a 3D floor plan you can walk around, not a dashboard with a picture on it.

**Nothing is deposited and nothing is locked.** Qualifying is a balance check: `balanceOf(you) >=
holdAmount`. The token never leaves your wallet, and selling it costs you the desk, not the money.

Live at [nine2five.studio](https://nine2five.studio). The contracts are not deployed yet — see
[`LAUNCH.md`](LAUNCH.md).

## Run it

```powershell
npm install
npm run dev          # http://localhost:5174
```

That is the whole setup for the app. Contracts, videos and the deploy path each need more; see
[`docs/DEVELOPMENT.md`](docs/DEVELOPMENT.md).

Everything runs on sample data until `src/chain.js` carries deployed addresses, so the floor fills
and the panels work with no wallet and no chain.

## Which document you want

| You want to | Read |
| --- | --- |
| Understand the mechanism and the maths | [`docs/PROTOCOL.md`](docs/PROTOCOL.md) |
| Build or change the code | [`docs/DEVELOPMENT.md`](docs/DEVELOPMENT.md) |
| Deploy the contracts and the site | [`LAUNCH.md`](LAUNCH.md) |
| Run the thing day to day | [`docs/OPERATIONS.md`](docs/OPERATIONS.md) |
| Know why Elysium, and what is still open | [`docs/MIGRATION-elysium.md`](docs/MIGRATION-elysium.md) |
| Argue with the reward numbers | [`contracts/NOTES-reward-math.md`](contracts/NOTES-reward-math.md) |
| Argue with the desk ladder | [`contracts/NOTES-desk-tiers.md`](contracts/NOTES-desk-tiers.md) |
| Re-cut the videos | [`video/README.md`](video/README.md) |

`docs/PROTOCOL.md` is also published at `/docs` on the site, built by `npm run docs`.

## How it works, in one screen

Two levers, and they do different jobs. That separation is the whole design.

**The card decides how much.** Mining power is the card's power scaled by how worn the desk is, and
that is the entirety of a desk's share of each epoch's drop. Power is zero-sum — when everyone
upgrades, everyone's share returns to where it started — so a lever that only sold power would be a
treadmill.

**The level decides what it arrives as.** It never changes the amount. On Elysium the ladder follows
the money, because each funding source happens to arrive as a different asset:

| Level | Paid in | Funded by |
| --- | --- | --- |
| 1 Hot desk | USDC | the dev's weekly top-up |
| 2 Single screen | + HYPE | the creator fee `$925` earns on Montra |
| 3–5 | reserved | sources that do not exist yet |

Levels 3 to 5 are empty at launch. That is three of the four upgrade steps buying nothing today, and
it is the honest gap in the design — see `docs/MIGRATION-elysium.md` §3.1.

**The office pays nothing and mints nothing.** Every `$925` a fee takes goes straight to the dead
address. A separate contract, `StockDrop`, holds the pool and pays against a cumulative merkle root.
The two systems never touch: what a player spends leaves the supply, and the pool is filled from
somewhere else.

## Layout

```
src/          the app - Three.js office, panels, wallet, economics
  mining.js     the whole economic model, and the only file that changes when contracts land
  chain.js      chain definition, ABIs, reads and writes
landing/      the marketing page (index.html is source; nine2five.html is a built artifact)
contracts/    Foundry: Nine2Five.sol (the office) and StockDrop.sol (the pool)
tools/        build steps, the check suite, and the deploy/publish scripts
video/        three rendered cuts and the pipeline that makes them
public/       models, characters, nav grid, and watch.mjs (the terminal watcher)
docs/         what you are reading
```

## Contracts

`Nine2Five.sol` has **no owner, no admin key and no upgrade path.** Every constant the constructor
is handed is handed once, `TOKEN_925` included — a wrong token address costs a redeploy and every
desk re-claimed.

`StockDrop.sol` has three roles: an `owner` who holds the asset catalogue, a `publisher` that commits
the daily root, and a `guardian` that can veto one inside 30 minutes.

```powershell
npm run contracts    # forge test
```

## Checks

```powershell
npm run dev          # required: most checks drive a real browser against it
npm run check        # 11 checks, app and economics
npm run check:landing
```

Every check prints a JSON summary ending in `"problems": []`. There is no test framework — each one
is a script that drives the real thing and asserts about what it sees.
