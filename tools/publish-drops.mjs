// Draw one tokenised stock per agent for an epoch, then commit the result to StockDrop.
//
// The draw happens here rather than on chain because Elysium has no VRF, and because the
// only thing being randomised is *which* ticker an agent receives - how much it is worth is their
// mining share, which is not random at all. The draw is seeded with a block hash recorded in the
// output, so anyone can replay this script against that block and get the same assignment.
//
// Roots are cumulative: an agent who never claims simply accumulates, and one claim settles the
// lot. That means the ledger has to be kept between runs, which is what .drops/ledger.json is.
//
//   node tools/publish-drops.mjs                 # dry run, writes the tree and the proofs
//   PUBLISHER_KEY=0x.. node tools/publish-drops.mjs --publish
//
// env: OFFICE, DROPS, PUBLISHER_KEY; optional ELYSIUM_RPC, and STOCKS (comma separated) to narrow
// the draw to fewer assets than the catalogue in src/assets.js
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createPublicClient, createWalletClient, defineChain, encodePacked, erc20Abi, http, keccak256, parseAbi } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { StandardMerkleTree } from '@openzeppelin/merkle-tree';
import { ASSETS, HYPE } from '../src/assets.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const LEDGER = join(root, 'tools', '.drops', 'ledger.json');
const OUT = join(root, 'public', 'drops.json');

// Share of a stock's uncommitted balance handed out in one epoch. StockDrop itself refuses more
// than 5% per day, so this has to stay under that.
const DROP_BPS = 400n;
// StockDrop's own numbers, kept in step with the contract: what one root may newly commit per day
// elapsed since the last one, and how long a root waits before claims and the next root can use it.
const RELEASE_BPS_PER_DAY = 500n;
const CHALLENGE_DELAY = 30n * 60n;

// Employee of the week. A week is seven epochs, counted from epoch 0. Every draw adds each desk's
// power to its score for the week; the first draw of the next week closes it, and the desk with the
// most is paid this share of what is free in the USDC bucket. 1% is what a day's cap has left over
// once the draw has taken its 4%, so the bonus costs nobody their epoch.
const WEEK_EPOCHS = 7n;
const BONUS_BPS = 100n;

// Defined here rather than imported from src/chain.js: this runs in GitHub Actions against a
// browser-free Node, and chain.js reaches for `location` and `window.ethereum`.
const elysium = defineChain({
  id: 99901,
  name: 'Elysium',
  nativeCurrency: { name: 'Hyperliquid', symbol: 'HYPE', decimals: 18 },
  rpcUrls: { default: { http: [process.env.ELYSIUM_RPC ?? 'https://rpc.elysium.kinetiq.xyz'] } },
});

const OFFICE = process.env.OFFICE;
const DROPS = process.env.DROPS;

/// Which assets a draw considers: the whole catalogue in src/assets.js, or the STOCKS secret if it
/// names any. Either way the contract has the last word - main() drops whatever it does not list,
/// and reads each one's tier off it - so a stock registered through setAsset joins the next draw
/// with no code change, no secret and no redeploy.
///
/// An unset secret reaches a GitHub Actions job as an empty string, not as nothing. Split on
/// commas that is a list of one empty address, and the first draw with a desk on the floor died
/// looking it up; hence the filter.
export const stocksFrom = (value) => {
  const named = String(value ?? '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
  return named.length ? named : ASSETS.map((a) => a.address.toLowerCase());
};
const KNOWN = stocksFrom(process.env.STOCKS);
const USDC = ASSETS.find((a) => a.symbol === 'USDC').address.toLowerCase();

const officeAbi = parseAbi([
  'function epoch() view returns (uint256)',
  // Eight fields, exactly the contract's Agent struct. It listed two more that were removed with the
  // office's own reward accounting, which decodes an empty floor without complaint and fails on the
  // first real desk.
  'function floor(uint256 offset, uint256 limit) view returns ((address account, uint8 level, uint8 card, uint8 character, uint8 skin, bytes32 nickname, uint256 condition, uint256 power)[])',
  'function cardPower(uint8 card) pure returns (uint256)',
]);
const dropsAbi = parseAbi([
  'function allowed(address asset) view returns (bool)',
  'function tierOf(address asset) view returns (uint8)',
  'function committed(address asset) view returns (uint256)',
  'function claimed(address asset) view returns (uint256)',
  'function publish(bytes32 newRoot, address[] assets, uint256[] newCommitted)',
  'function lastPublishAt() view returns (uint256)',
  'function pendingRoot() view returns (bytes32 root, uint64 publishedAt, address[] assets, uint256[] newCommitted)',
]);

// The public RPC refuses part of a burst with 429, and a draw over five assets is a burst. A
// refused read is retried patiently rather than failing the day's drop.
const client = createPublicClient({ chain: elysium, transport: http(undefined, { retryCount: 6, retryDelay: 400 }) });

// --- the two steps worth testing on their own --------------------------------

/// One ticker per desk, drawn only from what that desk's level opens, seeded by a block hash so the
/// whole assignment can be replayed by anyone against that block.
///
/// This is the tier gate, and this is the only place it can correctly live: a drop is earned across
/// an epoch at the level the desk held then, so a check at claim time would both pay for levels
/// never worked and strand drops that were.
export function drawAssignments({ desks, stocks, tier, cardPower, blockHash, epoch }) {
  const drawn = [];
  const ineligible = [];
  for (const a of desks) {
    const open = stocks.filter((s) => tier[s] <= a.level);
    if (!open.length) { ineligible.push(a.account); continue; }
    const seed = keccak256(encodePacked(['bytes32', 'address', 'uint256'], [blockHash, a.account, BigInt(epoch)]));
    drawn.push({
      account: a.account,
      power: a.power,                 // already scaled by condition on chain
      rated: cardPower[a.card],       // what the desk would mine at 100%
      asset: open[Number(BigInt(seed) % BigInt(open.length))],
    });
  }
  return { drawn, ineligible };
}

/// How the next top-up should be split across the catalogue.
///
/// The pool arrives as USDC and is deliberately not converted on sight: what the floor needs
/// depends on the levels actually sitting at the desks, and that moves. A desk contributes its
/// rated power evenly across every asset its level opens, which is the expected demand rather than
/// any one epoch's draw - so the answer is stable enough to buy against.
///
/// USDC is itself tier 1, so its share is what can simply stay as it arrived.
///
/// This is also the only correct answer to "how much HYPE should I buy this week". HYPE sits at
/// tier 2, so a level-1 desk never opens it and contributes nothing to its weight: a floor that has
/// not upgraded yet should be paid 100% USDC, and HYPE's share climbs toward a ceiling of 50% that
/// it reaches only when every desk is level 2 or above. Funding a fixed 50/50 would park money in a
/// bucket nobody can draw from. The caller prints these as shares rather than amounts on purpose -
/// turning a dollar share into HYPE needs a price, and this script has no business guessing one.
export function conversionPlan({ desks, stocks, tier, cardPower }) {
  const weight = Object.fromEntries(stocks.map((s) => [s, 0n]));
  let total = 0n;
  for (const a of desks) {
    const open = stocks.filter((s) => tier[s] <= a.level);
    if (!open.length) continue;
    const each = cardPower[a.card] / BigInt(open.length);
    for (const s of open) weight[s] += each;
    total += each * BigInt(open.length);
  }
  if (!total) return {};
  return Object.fromEntries(stocks.map((s) => [s, Number(weight[s] * 10_000n / total) / 10_000]));
}

/// Split each ticker's budget across the desks that drew it.
///
/// The denominator is the group's RATED power, deliberately with no condition in it. That is how
/// Nine2Five._settle works, and it is what makes wear a cost the desk pays rather than a transfer
/// to the desk beside it: the shares sum to less than the budget whenever anyone is worn, and the
/// remainder is simply never committed.
export function splitBudget({ drawn, stocks, budget }) {
  const added = {};
  const paid = [];
  for (const asset of stocks) {
    const winners = drawn.filter((d) => d.asset === asset);
    const ratedTotal = winners.reduce((s, d) => s + d.rated, 0n);
    if (!ratedTotal || !budget[asset]) continue;
    for (const w of winners) {
      const amount = budget[asset] * w.power / ratedTotal;
      if (!amount) continue;
      added[asset] = (added[asset] ?? 0n) + amount;
      paid.push({ account: w.account, asset, amount });
    }
  }
  return { added, paid };
}

/// The most of one asset a root may newly commit, exactly as StockDrop.publish works it out: a
/// share of what is free, growing with the time since the last root. A root that asks for more is
/// refused whole, so the draw and the arrears below are both cut to fit it rather than left to revert.
export const releaseCap = (free, elapsedSeconds) => {
  const cap = free * RELEASE_BPS_PER_DAY * elapsedSeconds / (86_400n * 10_000n);
  return cap > free ? free : cap;
};

/// Pay what a desk is owed from before the publisher ran (the ledger's `arrears`: "account|asset"
/// to an amount), as far as each asset's cap has room.
/// Short of room, everyone owed that asset is paid the same fraction and the rest is carried to the
/// next root.
export function settleArrears({ arrears, headroom }) {
  const total = {};
  for (const [key, amount] of Object.entries(arrears)) {
    const asset = key.split('|')[1];
    total[asset] = (total[asset] ?? 0n) + BigInt(amount);
  }
  const paid = [];
  const left = {};
  for (const [key, amount] of Object.entries(arrears)) {
    const [account, asset] = key.split('|');
    const owed = BigInt(amount);
    const room = headroom[asset] ?? 0n;
    const pay = room >= total[asset] ? owed : owed * room / total[asset];
    if (pay > 0n) paid.push({ account, asset, amount: pay });
    if (owed > pay) left[key] = (owed - pay).toString();
  }
  return { paid, left };
}

/// The week's best desk: the most mining power summed over the week's draws (`scores`: account to
/// a total). A desk that never mined cannot win, and a tie goes to the lower address, so anyone
/// replaying the week from the chain lands on the same desk.
export const weekWinner = (scores) => weekRanking(scores)[0] ?? null;

/// Every desk that mined in the week, best first, by the same rule - which is what the podium on
/// the page is drawn from.
export function weekRanking(scores) {
  return Object.entries(scores ?? {})
    .map(([key, value]) => ({ account: key.toLowerCase(), score: BigInt(value) }))
    .filter((d) => d.score > 0n)
    .sort((a, b) => (a.score === b.score ? (a.account < b.account ? -1 : 1) : (a.score > b.score ? -1 : 1)));
}

const readLedger = () => {
  try { return JSON.parse(readFileSync(LEDGER, 'utf8')); } catch { return { epoch: -1, entries: {} }; }
};

async function main() {
  if (!OFFICE || !DROPS) throw new Error('Set OFFICE and DROPS to the deployed addresses first.');
  const block = await client.getBlock();
  const epoch = await client.readContract({ address: OFFICE, abi: officeAbi, functionName: 'epoch' });

  const floor = [];
  for (let offset = 0n; ; offset += 250n) {
    const rows = await client.readContract({ address: OFFICE, abi: officeAbi, functionName: 'floor', args: [offset, 250n] });
    floor.push(...rows);
    if (rows.length < 250) break;
  }
  const working = floor.filter((a) => a.power > 0n);

  // Two things can go in a root: this epoch's draw, once, and whatever is still owed from before
  // the publisher ran. With neither there is nothing to say.
  const ledger = readLedger();
  const arrears = { ...(ledger.arrears ?? {}) };
  const drawing = BigInt(ledger.epoch) < epoch && working.length > 0;
  if (!drawing && !Object.keys(arrears).length) {
    console.log(working.length
      ? `Epoch ${epoch} has already been drawn (ledger is at ${ledger.epoch}). Nothing to do.`
      : 'Nobody is at a desk. Nothing to drop.');
    return;
  }

  // publish() promotes a root that has sat out its challenge window before it looks at anything
  // else, so the totals it holds a new root to are that root's - not the ones committed() goes on
  // returning until somebody claims. Read stale, the new total came out below what was already
  // promised: the root was refused, or accepted short of what its own leaves add up to.
  const pending = await client.readContract({ address: DROPS, abi: dropsAbi, functionName: 'pendingRoot' });
  if (BigInt(pending[0]) !== 0n && block.timestamp < BigInt(pending[1]) + CHALLENGE_DELAY) {
    console.log('The last root is still inside its challenge window. Nothing can be published until it is out.');
    return;
  }
  const promoted = Object.fromEntries(pending[2].map((asset, i) => [asset.toLowerCase(), pending[3][i]]));
  const elapsed = block.timestamp - await client.readContract({ address: DROPS, abi: dropsAbi, functionName: 'lastPublishAt' });

  // How much of each stock is free to hand out, and which desk level it is reserved for. The tier
  // is read off the contract rather than hard-coded here: tierOf is what makes the rule below
  // something anyone can check this tree against.
  const budget = {};
  const tier = {};
  const cap = {};
  const unpromised = {};    // what each bucket holds that nobody has been promised
  const standing = {};      // committed so far, as publish() will see it
  const STOCKS = [];
  for (const asset of KNOWN) {
    // Only what the owner has registered is drawn. The catalogue lists stocks that are waiting.
    if (!await client.readContract({ address: DROPS, abi: dropsAbi, functionName: 'allowed', args: [asset] })) continue;
    STOCKS.push(asset);
    const [balance, committed, claimed, assetTier] = await Promise.all([
      asset === HYPE
        ? client.getBalance({ address: DROPS })
        : client.readContract({ address: asset, abi: erc20Abi, functionName: 'balanceOf', args: [DROPS] }),
      client.readContract({ address: DROPS, abi: dropsAbi, functionName: 'committed', args: [asset] }),
      client.readContract({ address: DROPS, abi: dropsAbi, functionName: 'claimed', args: [asset] }),
      client.readContract({ address: DROPS, abi: dropsAbi, functionName: 'tierOf', args: [asset] }),
    ]);
    standing[asset] = promoted[asset] ?? committed;
    const owed = standing[asset] - claimed;
    const free = balance > owed ? balance - owed : 0n;
    unpromised[asset] = free;
    cap[asset] = releaseCap(free, elapsed);
    budget[asset] = free * DROP_BPS / 10_000n;
    tier[asset] = Number(assetTier);
  }

  // Employee of the week. The first draw of a new week closes the one before it: its best desk is
  // owed the bonus, as arrears, so it goes out in this root as far as the cap allows. Then this
  // draw's power is added to the scores of the week now running.
  // `days` counts the draws each desk was at, so the page can say what a score is made of.
  let scores = {
    week: String(ledger.scores?.week ?? epoch / WEEK_EPOCHS),
    by: { ...(ledger.scores?.by ?? {}) }, days: { ...(ledger.scores?.days ?? {}) },
  };
  const employees = [...(ledger.employees ?? [])];
  if (drawing) {
    const week = epoch / WEEK_EPOCHS;
    if (BigInt(scores.week) < week) {
      const ranking = weekRanking(scores.by);
      const best = ranking[0];
      if (best) {
        const bonus = (unpromised[USDC] ?? 0n) * BONUS_BPS / 10_000n;
        const key = `${best.account}|${USDC}`;
        if (bonus > 0n) arrears[key] = (BigInt(arrears[key] ?? 0n) + bonus).toString();
        employees.push({
          week: scores.week, account: best.account, score: best.score.toString(), bonus: bonus.toString(), asset: USDC,
          // The podium as the week closed, for the page to go on showing.
          top: ranking.slice(0, 3).map((d) => ({ account: d.account, score: d.score.toString(), days: scores.days[d.account] ?? 0 })),
        });
        console.log(`employee of week ${scores.week}: ${best.account}, score ${best.score}, bonus ${bonus} (USDC, raw)`);
      }
      scores = { week: week.toString(), by: {}, days: {} };
    }
    for (const d of working) {
      const key = d.account.toLowerCase();
      scores.by[key] = (BigInt(scores.by[key] ?? 0n) + d.power).toString();
      scores.days[key] = (scores.days[key] ?? 0) + 1;
    }
  }

  // Arrears first: a desk that has waited since before the publisher ran is paid before the day's
  // draw. Then the draw takes what room the cap has left - a root that follows the last one by
  // less than a day has less than a day's cap, and asking for the full 4% would be refused whole.
  const late = settleArrears({ arrears, headroom: cap });
  for (const asset of STOCKS) {
    const room = cap[asset] - late.paid.filter((p) => p.asset === asset).reduce((s, p) => s + p.amount, 0n);
    if (budget[asset] > room) budget[asset] = room;
  }

  // Rated power per card, straight off the office so there is one source of truth for it.
  const CARDS = [0, 1, 2];
  const cardPower = await Promise.all(CARDS.map((c) =>
    client.readContract({ address: OFFICE, abi: officeAbi, functionName: 'cardPower', args: [c] })));

  const { drawn, ineligible } = drawing
    ? drawAssignments({ desks: working, stocks: STOCKS, tier, cardPower, blockHash: block.hash, epoch })
    : { drawn: [], ineligible: [] };
  const { added, paid } = splitBudget({ drawn, stocks: STOCKS, budget });
  for (const { asset, amount } of late.paid) added[asset] = (added[asset] ?? 0n) + amount;

  // Roots are cumulative, so this epoch's share is added onto whatever the ledger already owes.
  const entries = { ...ledger.entries };
  for (const { account, asset, amount } of [...paid, ...late.paid]) {
    const key = `${account.toLowerCase()}|${asset}`;
    entries[key] = ((BigInt(entries[key] ?? 0n)) + amount).toString();
  }
  if (!Object.keys(added).length) {
    console.log(drawing ? 'Every stock bucket is empty. Fund StockDrop first.' : 'The cap has no room for the arrears yet. Nothing to publish.');
    return;
  }

  // Leaves must match the contract: (account, asset, cumulative), OZ StandardMerkleTree encoding.
  const leaves = Object.entries(entries).map(([key, cumulative]) => {
    const [account, asset] = key.split('|');
    return [account, asset, cumulative];
  });
  const tree = StandardMerkleTree.of(leaves, ['address', 'address', 'uint256']);

  // publish() wants assets strictly ascending, and the new cumulative total per asset.
  const assets = Object.keys(added).sort();
  const newCommitted = assets.map((asset) => (standing[asset] + added[asset]).toString());

  // Proofs go out as a static file, so claiming needs no server.
  const proofs = {};
  for (const [i, [account, asset, cumulative]] of tree.entries()) {
    (proofs[account.toLowerCase()] ??= []).push({ asset, cumulative, proof: tree.getProof(i) });
  }
  mkdirSync(dirname(LEDGER), { recursive: true });
  // The ledger moves to this epoch only if this root drew it: a root that carries arrears alone
  // must leave the epoch's own draw still to come.
  writeFileSync(LEDGER, JSON.stringify({
    epoch: String(drawing ? epoch : ledger.epoch), entries, block: block.number.toString(),
    ...(Object.keys(late.left).length ? { arrears: late.left } : {}),
    scores, ...(employees.length ? { employees: employees.slice(-12) } : {}),
  }, null, 1));
  // The page reads the week's race and who won the last one from the same file as the proofs.
  writeFileSync(OUT, JSON.stringify({
    root: tree.root, epoch: epoch.toString(), block: block.number.toString(), seedBlockHash: block.hash,
    scores, ...(employees.length ? { employees: employees.slice(-12) } : {}), proofs,
  }, null, 1));

  console.log(`epoch ${epoch}, ${working.length} desks, ${drawn.length} drawn, seed block ${block.number}`);
  if (ineligible.length) console.log(`${ineligible.length} desk(s) had no asset open to their level and drew nothing`);
  if (Object.keys(arrears).length) console.log(`arrears: ${late.paid.length} paid in this root, ${Object.keys(late.left).length} still owed`);
  console.log('root', tree.root);
  assets.forEach((a, i) => console.log(' ', a, `tier ${tier[a]}`, '+', added[a].toString(), '-> committed', newCommitted[i]));
  console.log('proofs ->', OUT);

  // What the next USDC top-up should be turned into, given who is actually on the floor now.
  const plan = conversionPlan({ desks: working, stocks: STOCKS, tier, cardPower });
  console.log('\nnext top-up, by what the floor can be paid in:');
  for (const [asset, share] of Object.entries(plan).sort((a, b) => b[1] - a[1])) {
    if (!share) continue;
    console.log(`  ${(share * 100).toFixed(1).padStart(5)}%  tier ${tier[asset]}  ${asset}`);
  }

  if (!process.argv.includes('--publish')) {
    console.log('\nDry run. Re-run with --publish and PUBLISHER_KEY set to commit this root.');
    return;
  }
  if (!process.env.PUBLISHER_KEY) throw new Error('PUBLISHER_KEY is not set');
  const wallet = createWalletClient({ chain: elysium, transport: http(), account: privateKeyToAccount(process.env.PUBLISHER_KEY) });
  const hash = await wallet.writeContract({
    address: DROPS, abi: dropsAbi, functionName: 'publish',
    args: [tree.root, assets, newCommitted.map(BigInt)],
  });
  await client.waitForTransactionReceipt({ hash });
  console.log('published', hash);
}

// Only when run directly: the two functions above are imported by tools/check-drops.mjs, and
// importing this file must not try to reach a chain that may not exist yet.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e) => { console.error(e.shortMessage ?? e.message); process.exit(1); });
}
