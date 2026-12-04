# Working on this repo

What is not obvious from reading the code, and what cost someone an hour to find out.

## Setup

```powershell
npm install
npm run dev          # http://localhost:5174, --strictPort so it never drifts
```

Node 22+. The app needs nothing else: no wallet, no chain, no keys. `src/chain.js` ships with zero
addresses, so `configured()` is false and everything runs on the sample data in `src/mining.js`.

### Things that will catch you

**Foundry is not on PATH.** It lives at `%USERPROFILE%\.foundry\bin`. `tools/deploy.ps1` prepends it
itself; anything else you run by hand needs it prepended too:

```powershell
$env:PATH = "$env:USERPROFILE\.foundry\bin;$env:PATH"
```

**`cast.exe` is blocked by Application Control on the dev machine**, while `forge` is not. That is
why `tools/token-has-code.mjs` and `tools/fund-pool.mjs` do their chain reads through viem instead
of the obvious `cast` one-liner.

**The check scripts hardcode Chrome's path** — `C:/Program Files/Google/Chrome/Application/chrome.exe`.
They use the installed browser rather than a downloaded Chromium, so a machine without Chrome there
needs that string changed.

**Most checks need the dev server already running.** They navigate to `localhost:5174` and fail with
`ERR_CONNECTION_REFUSED` if it is not up. `check-drops` is the exception: it is pure arithmetic and
needs nothing.

**PowerShell 5.1 reads files as ANSI.** A UTF-8 em-dash shows up as `â€"` and an ellipsis as `â€¦`
when you `Get-Content` a file. That is the terminal, not the file. Use the editor or ripgrep to tell
a real encoding bug from this one — both have happened in this repo, and only one of them is real.

**PowerShell 5.1 wraps a native program's stderr in an error record.** A tool that writes progress to
stderr and exits 0 will look like it failed. `$LASTEXITCODE` is the only honest signal.

## The check suite

```powershell
npm run check           # the 11 below, in order
npm run check:landing   # the marketing page, separately
npm run contracts       # forge test - 44 tests, needs no server
```

There is no test framework on the app side. Each check is a script that drives the real thing with
Playwright and asserts about what it sees, then prints a JSON summary ending in `"problems": []`.
A non-empty `problems` array is a failure; so is a non-zero exit.

| Check | What it proves |
| --- | --- |
| `check-drops` | the publisher's money maths — tier gate, replay, split, wear, conversion plan, claim rows |
| `check-boot` | the loading screen appears, its bar moves, and it gets out of the way |
| `check-regions` | the walkable floor is one connected region, not islands |
| `check-doors` | no door leaf stands on a walkable cell |
| `check-agents` | the crowd's sit/walk cycle turns over and seats get shared |
| `check-ui` | the agent profile card: click, read, press |
| `check-hud` | wallet search and the leaderboard filters |
| `check-me` | the My-agent panel fits and renders, at three viewport sizes |
| `check-profile` | profit, the chart and its time frames |
| `check-create` | the character creator, from no-wallet to a named agent |
| `check-app` | the graphics-card picker and what fitting one does |

`check-drops` is the one to run after touching economics. It is the only place the reward maths is
pinned, and it runs in a second.

## Build artifacts you should not hand-edit

| Generated | From | By |
| --- | --- | --- |
| `landing/nine2five.html` | `landing/index.html` | `npm run landing` |
| `public/docs/index.html` | `docs/PROTOCOL.md` | `npm run docs` |
| `public/nav.json` | `layout.json` + OBJ geometry | `npm run nav` |
| `layout.json` | Synty's `Demo.unity` | `npm run layout` |
| `dist/` | everything | `npm run build` |

`npm run landing` **needs network** — it inlines Google Fonts as base64 so the single file works
offline afterwards. It fails with `fetch failed` / `ETIMEDOUT` when the network is down, which looks
alarming and means nothing about your edit.

Note that `landing/nine2five.html` is a distributable single file, **not** what the site serves. The
deployed landing is built by Vite from `landing/index.html` into `dist/index.html`. Editing the
source is what matters; rebuilding `nine2five.html` keeps the standalone copy in step.

## tools/

Roughly four groups.

**Build steps** — wired into `npm` scripts, rarely run by hand.

| | |
| --- | --- |
| `build-docs.mjs` | `docs/PROTOCOL.md` → the styled `/docs` page |
| `arrange-dist.mjs` | puts the built pages where the hosts expect them |
| `parse-demo.mjs` | Synty's `Demo.unity` YAML → flat `layout.json` |
| `build-nav.mjs` | walkability grid + seat list from the layout and the geometry |
| `make-mark.mjs` | cuts the logo sheet into the assets the site uses |
| `render-cards.mjs` | renders every character to a PNG |
| `render-plan.mjs` | the office from straight above, for the landing page |
| `to-pdf.mjs` | prints an HTML page to PDF with the Chrome the checks use |

**Chain** — the deploy and operate path.

| | |
| --- | --- |
| `deploy.ps1` | simulates, then broadcasts, both contracts. Refuses on a half-filled `.env.deploy` |
| `token-has-code.mjs` | asserts the RPC is chain 99901 and `TOKEN_925` has bytecode. Called by `deploy.ps1` |
| `record-deploy.mjs` | writes the deployed addresses into `src/chain.js` from the broadcast log |
| `new-publisher.mjs` | generates the publisher key |
| `setup-github.ps1` | creates the repo and sets the workflow's secrets |
| `fund-pool.mjs` | the weekly top-up — `approve` then `fund()`, decimals read on chain |
| `publish-drops.mjs` | draws one asset per agent for an epoch and commits the root |

**Checks** — the eleven above, plus `check-landing`.

**Scene debugging** — one-offs kept because the office geometry is not finished.

| | |
| --- | --- |
| `bbox.mjs` | world-space footprints, for measuring a room before moving it |
| `floormap.mjs` | ASCII map of where floor exists |
| `pick-door-swing.mjs` | how far each door can open without hitting anything |
| `probe-stall.mjs` | which triangles are blocking a cell that should be walkable |
| `pose-shot.mjs`, `ui-shot.mjs`, `shot.mjs`, `probe.mjs` | screenshots and ad-hoc selector dumps |

## Where the economics live

`src/mining.js` is the whole model and the only file that changes when the contracts land. It holds
the card table, the wear curve, the tier ladder, the pool constants and the sample floor.

Two constants there are easy to get wrong because the contract has a different number:

- `RELEASE_PER_DAY = 0.04`. `StockDrop.RELEASE_BPS_PER_DAY = 500` is a **cap**; the publisher commits
  `DROP_BPS = 400`. What a holder receives is 4%, so 4% is what the app models.
- Every asset the pool can pay is one entry in `src/assets.js`, and nothing else carries an address.
  What a tier actually pays is the contract's call (`StockDrop.allowed` and `tierOf`): the page and
  the publisher both ask it, so the panel cannot promise a ticker the pool does not list. The
  `listed` flags in that file are only what the sample floor draws. See `docs/STOCKS.md`.

## Conventions

Comments are in English, including in `.ps1` and `.mjs`. They explain **why**, not what — if a line
needed a comment to say what it does, the line is usually wrong.

A deliberate shortcut with a known ceiling is marked `ponytail:` with the ceiling and the upgrade
path named. `grep -rn "ponytail:"` is the debt ledger.

Commits do not carry co-author trailers.
