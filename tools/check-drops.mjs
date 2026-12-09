// The publisher's money maths, checked against synthetic desks. This is the only place in the
// system where a share is decided off chain, so it is the only place where a quiet mistake would
// pay the wrong people and nothing would revert.
//
//   node tools/check-drops.mjs
import { conversionPlan, drawAssignments, releaseCap, settleArrears, splitBudget, weekRanking, weekWinner } from './publish-drops.mjs';

const problems = [];
const ok = (cond, msg) => { if (!cond) problems.push(msg); };
// The assignments carry BigInt powers, which JSON refuses outright.
const sig = (drawn) => drawn.map((d) => `${d.account}:${d.asset}:${d.power}`).join('|');
const sig2 = (list) => list.join('|');

const ETH = '0x0000000000000000000000000000000000000000';
const SPY = '0x1111111111111111111111111111111111111111';
const NVDA = '0x2222222222222222222222222222222222222222';
const STOCKS = [ETH, SPY, NVDA];
const TIER = { [ETH]: 1, [SPY]: 2, [NVDA]: 4 };
const CARD_POWER = [1000n, 1450n, 2100n];
const BLOCK = '0x00000000000000000000000000000000000000000000000000000000000000ab';

/// level, card, and how worn it is in hundredths. power is what the office would report.
const desk = (n, level = 1, card = 0, condition = 100) => ({
  account: `0x${String(n).padStart(40, '0')}`,
  level,
  card,
  power: CARD_POWER[card] * BigInt(condition) / 100n,
});

// --- the tier gate -----------------------------------------------------------

{
  const desks = [1, 2, 3, 4, 5].map((lv) => desk(lv, lv, 0));
  const { drawn, ineligible } = drawAssignments({ desks, stocks: STOCKS, tier: TIER, cardPower: CARD_POWER, blockHash: BLOCK, epoch: 7 });
  ok(!ineligible.length, `${ineligible.length} desks drew nothing, expected none`);
  for (const d of drawn) {
    const level = Number(d.account.slice(-1));
    ok(TIER[d.asset] <= level, `a level ${level} desk drew ${d.asset}, which is tier ${TIER[d.asset]}`);
  }
  // A level 1 desk can only ever be paid in the one tier-1 asset.
  const low = drawAssignments({ desks: [desk(9, 1, 0)], stocks: STOCKS, tier: TIER, cardPower: CARD_POWER, blockHash: BLOCK, epoch: 7 });
  ok(low.drawn[0].asset === ETH, `a level 1 desk drew ${low.drawn[0].asset}, expected only ETH`);

  // Nothing open to this level at all: it draws nothing rather than being slipped into a tier.
  const none = drawAssignments({ desks: [desk(8, 0, 0)], stocks: [NVDA], tier: TIER, cardPower: CARD_POWER, blockHash: BLOCK, epoch: 7 });
  ok(!none.drawn.length && none.ineligible.length === 1, 'a desk with no open asset was still drawn into one');
}

// --- the cap, and what is owed from before -----------------------------------
// StockDrop refuses a root that commits more than 5% of what is free per day since the last one.
// Arrears are paid into whatever room that leaves, and never more than is owed or than fits.
{
  ok(releaseCap(1000n, 86_400n) === 50n, 'a day since the last root should free 5%');
  ok(releaseCap(1000n, 43_200n) === 25n, 'half a day should free half of that');
  ok(releaseCap(1000n, 86_400n * 30n) === 1000n, 'the cap grew past everything that is free');

  const A = `0x${'a'.repeat(40)}`;
  const B = `0x${'b'.repeat(40)}`;
  const arrears = { [`${A}|${ETH}`]: '10', [`${B}|${ETH}`]: '30', [`${A}|${SPY}`]: '7' };
  const sum = (list, asset) => list.filter((p) => p.asset === asset).reduce((s, p) => s + p.amount, 0n);

  const all = settleArrears({ arrears, headroom: { [ETH]: 100n, [SPY]: 7n } });
  ok(sum(all.paid, ETH) === 40n && sum(all.paid, SPY) === 7n && !Object.keys(all.left).length, 'arrears with room for all of them were not all paid');

  const some = settleArrears({ arrears, headroom: { [ETH]: 20n } });
  ok(sum(some.paid, ETH) === 20n, `arrears were paid ${sum(some.paid, ETH)} into room for 20`);
  ok(some.paid.find((p) => p.account === A && p.asset === ETH)?.amount === 5n, 'short of room, the two desks owed ETH were not paid the same fraction');
  ok(some.left[`${A}|${ETH}`] === '5' && some.left[`${B}|${ETH}`] === '15' && some.left[`${A}|${SPY}`] === '7', 'what could not be paid was not carried forward whole');

  const none = settleArrears({ arrears, headroom: {} });
  ok(!none.paid.length && Object.keys(none.left).length === 3, 'arrears were paid with no room under the cap');
}

// --- employee of the week ------------------------------------------------------
// The most power over the week's draws wins; the answer must not depend on the order desks are
// listed in, or on anything a replay from the chain would not also have.
{
  const A = `0x${'a'.repeat(40)}`;
  const B = `0x${'B'.repeat(40)}`;
  const C = `0x${'c'.repeat(40)}`;
  ok(weekWinner({ [A]: '9859', [B]: '8096', [C]: '3927' })?.account === A, 'the desk with the most power over the week did not win');
  ok(weekWinner({ [C]: '3927', [B]: '9900', [A]: '9859' })?.account === B.toLowerCase(), 'the winner depends on the order the desks are listed in');
  ok(weekWinner({ [C]: '5000', [A]: '5000', [B]: '5000' })?.account === A, 'a tie was not settled by the lower address');
  ok(weekWinner({ [A]: '0' }) === null && weekWinner({}) === null && weekWinner(undefined) === null, 'a week nobody mined in still named a winner');
  ok(sig2(weekRanking({ [C]: '3927', [A]: '9859', [B]: '8096' }).map((d) => d.account)) === sig2([A, B.toLowerCase(), C]), 'the podium is not in order of score');
}

// --- replayability -----------------------------------------------------------

{
  const desks = [1, 2, 3].map((n) => desk(n, 5, n % 3));
  const a = drawAssignments({ desks, stocks: STOCKS, tier: TIER, cardPower: CARD_POWER, blockHash: BLOCK, epoch: 11 });
  const b = drawAssignments({ desks, stocks: STOCKS, tier: TIER, cardPower: CARD_POWER, blockHash: BLOCK, epoch: 11 });
  ok(sig(a.drawn) === sig(b.drawn), 'the same block and epoch drew a different assignment');

  const c = drawAssignments({ desks, stocks: STOCKS, tier: TIER, cardPower: CARD_POWER, blockHash: BLOCK, epoch: 12 });
  ok(sig(a.drawn) !== sig(c.drawn), 'a new epoch drew the identical assignment');
}

// --- the split ---------------------------------------------------------------

const BUDGET = { [ETH]: 1_000_000n, [SPY]: 1_000_000n, [NVDA]: 1_000_000n };

{
  // Every desk fresh and on the same card: the budget splits evenly and closes.
  const desks = [1, 2, 3, 4].map((n) => desk(n, 1, 0));
  const forced = desks.map((d) => ({ account: d.account, power: d.power, rated: CARD_POWER[0], asset: ETH }));
  const { added, paid } = splitBudget({ drawn: forced, stocks: STOCKS, budget: BUDGET });
  ok(paid.length === 4, `${paid.length} desks were paid, expected 4`);
  ok(added[ETH] === BUDGET[ETH], `a fresh group was paid ${added[ETH]} of ${BUDGET[ETH]}`);
  ok(new Set(paid.map((p) => p.amount)).size === 1, 'identical desks were paid different amounts');
}

{
  // A faster card earns proportionally more, at the same condition.
  const forced = [
    { account: desk(1).account, power: CARD_POWER[0], rated: CARD_POWER[0], asset: ETH },
    { account: desk(2).account, power: CARD_POWER[2], rated: CARD_POWER[2], asset: ETH },
  ];
  const { paid } = splitBudget({ drawn: forced, stocks: STOCKS, budget: BUDGET });
  const ratio = Number(paid[1].amount) / Number(paid[0].amount);
  ok(Math.abs(ratio - 2.1) < 0.01, `an Arbiter earned ${ratio.toFixed(3)}x a Ledger, expected 2.1x`);
}

{
  // The property the whole design rests on: wear is a cost the worn desk pays, never a transfer.
  // The fresh desk is paid exactly the same whether its neighbour is worn or not.
  const fresh = { account: desk(1).account, power: CARD_POWER[0], rated: CARD_POWER[0], asset: ETH };
  const both = (neighbourCondition) => splitBudget({
    stocks: STOCKS,
    budget: BUDGET,
    drawn: [fresh, {
      account: desk(2).account,
      power: CARD_POWER[0] * BigInt(neighbourCondition) / 100n,
      rated: CARD_POWER[0],
      asset: ETH,
    }],
  });

  const whole = both(100);
  const worn = both(35);
  ok(whole.paid[0].amount === worn.paid[0].amount,
    `a fresh desk was paid ${worn.paid[0].amount} beside a worn one and ${whole.paid[0].amount} beside a fresh one`);
  ok(worn.paid[1].amount * 100n / worn.paid[0].amount === 35n,
    'a desk at 35% condition was not paid 35% of a fresh one');
  ok(worn.added[ETH] < BUDGET[ETH],
    'the whole budget went out even though a desk was worn, so wear was redistributed');
  const kept = BUDGET[ETH] - worn.added[ETH];
  ok(kept === BUDGET[ETH] * 65n / 100n / 2n,
    `${kept} stayed in the bucket, expected the worn desk's missing 65% of its half`);
}

{
  // An empty bucket pays nobody rather than throwing or paying zero-value leaves.
  const forced = [{ account: desk(1).account, power: CARD_POWER[0], rated: CARD_POWER[0], asset: SPY }];
  const { paid } = splitBudget({ drawn: forced, stocks: STOCKS, budget: { ...BUDGET, [SPY]: 0n } });
  ok(!paid.length, 'an empty bucket still produced a payment');
}

// --- what to convert the next top-up into ------------------------------------

{
  // A floor of nothing but level 1 desks can only ever be paid in tier 1, so nothing should be
  // bought for the tiers above it.
  const low = conversionPlan({ desks: [1, 2, 3].map((n) => desk(n, 1, 0)), stocks: STOCKS, tier: TIER, cardPower: CARD_POWER });
  ok(low[ETH] === 1, `a level 1 floor wanted ${low[ETH]} of tier 1, expected all of it`);
  ok(!low[SPY] && !low[NVDA], 'a level 1 floor asked for assets it can never be paid');

  // Raise the floor and the higher tiers start drawing budget.
  const mixed = conversionPlan({
    desks: [desk(1, 1, 0), desk(2, 2, 0), desk(3, 4, 0)], stocks: STOCKS, tier: TIER, cardPower: CARD_POWER,
  });
  const sum = Object.values(mixed).reduce((a, b) => a + b, 0);
  ok(Math.abs(sum - 1) < 0.001, `the plan sums to ${sum.toFixed(4)}, expected 1`);
  ok(mixed[ETH] > mixed[SPY] && mixed[SPY] > mixed[NVDA],
    'the plan did not fall away with the tier, though fewer desks can reach each one');

  // Power counts, not headcount: one fast desk at the top tier pulls more than a slow one.
  const slowTop = conversionPlan({ desks: [desk(1, 4, 0)], stocks: STOCKS, tier: TIER, cardPower: CARD_POWER });
  const fastTop = conversionPlan({ desks: [desk(1, 4, 2)], stocks: STOCKS, tier: TIER, cardPower: CARD_POWER });
  ok(Math.abs(slowTop[NVDA] - fastTop[NVDA]) < 0.001,
    'a lone desk changed its own split by swapping cards, which it should not');
  // A Ledger stuck at level 1 and an Arbiter at level 4. The Arbiter is the only desk that can
  // reach SPY or NVDA, and it spreads itself evenly over the three assets open to it, so those two
  // come out equal - while ETH takes the Ledger's whole weight on top of its third of the Arbiter.
  const two = conversionPlan({ desks: [desk(1, 1, 0), desk(2, 4, 2)], stocks: STOCKS, tier: TIER, cardPower: CARD_POWER });
  ok(two[SPY] === two[NVDA], `the only desk that can reach both tiers split them ${two[SPY]} / ${two[NVDA]}`);
  ok(two[ETH] > two[NVDA] * 2, `tier 1 took ${(two[ETH] * 100).toFixed(1)}%, expected it to carry both desks`);
  const lone = conversionPlan({ desks: [desk(2, 4, 2)], stocks: STOCKS, tier: TIER, cardPower: CARD_POWER });
  ok(two[NVDA] < lone[NVDA], 'adding a level 1 desk did not pull budget back down to tier 1');
}

// --- what the panel offers to pull -------------------------------------------
// The other end of the same ledger: the publisher writes cumulative totals, and the page has to
// turn them into "what is still owed" without ever offering a button that would revert.

{
  const { dropRows } = await import('../src/chain.js');
  // The real catalogue addresses, so the name and decimals lookup is exercised too - the synthetic
  // ones above would fall through to the unlisted-asset fallback. These two are the whole deployed
  // catalogue on Elysium, and between them they cover both decimal widths, which is the point:
  // mixing up 6 and 18 is the mistake this block exists to catch.
  const USDC = '0xb47c4C8F73F009CC0C0d3f92B388d13E293F0B65';
  const HYPE = '0x0000000000000000000000000000000000000000';
  const proofs = [
    { asset: USDC, cumulative: '2500000', proof: ['0xaa'] },        // 6 decimals -> 2.5
    { asset: HYPE, cumulative: '4000000000000000000', proof: ['0xbb'] },
  ];

  const fresh = dropRows(proofs, {});
  ok(fresh.length === 2, `a fresh wallet saw ${fresh.length} rows, expected 2`);
  ok(fresh[0].symbol === 'USDC' && Math.abs(fresh[0].amount - 2.5) < 1e-9,
    `USDC came out as ${fresh[0].symbol} ${fresh[0].amount}, expected USDC 2.5 at 6 decimals`);
  ok(fresh[1].symbol === 'HYPE' && Math.abs(fresh[1].amount - 4) < 1e-9,
    `HYPE came out as ${fresh[1].symbol} ${fresh[1].amount}, expected HYPE 4 at 18 decimals`);
  // An address nobody listed still claims; it just shows as itself.
  const odd = dropRows([{ asset: '0x9999999999999999999999999999999999999999', cumulative: '1000000000000000000' }], {});
  ok(odd.length === 1 && odd[0].name === 'Unlisted asset', 'an unlisted asset was dropped instead of shown');

  // Cumulative, not incremental: having pulled part of it leaves only the difference.
  const part = dropRows(proofs, { [USDC.toLowerCase()]: 1000000n });
  ok(Math.abs(part[0].amount - 1.5) < 1e-9, `after pulling 1.0 the row offered ${part[0].amount}, expected 1.5`);

  // Fully pulled rows disappear rather than offering a button that reverts.
  const done = dropRows(proofs, { [USDC.toLowerCase()]: 2500000n });
  ok(done.length === 1 && done[0].symbol === 'HYPE', `a settled asset was still listed (${done.length} rows)`);

  // And a contract that somehow reports more paid than owed does not go negative.
  const over = dropRows(proofs, { [USDC.toLowerCase()]: 9999999n });
  ok(over.every((r) => r.outstanding > 0n), 'a row went negative instead of being dropped');

  ok(!dropRows(undefined).length && !dropRows([]).length, 'an empty publish produced rows');
}

// --- the terminal watcher's key ----------------------------------------------
// The page encodes it and a standalone script decodes it. Two implementations that never import
// each other is exactly where a key quietly stops round-tripping, so they are checked against each
// other here rather than trusted to stay in step.

{
  const { watchKey } = await import('../src/chain.js');
  const { decodeKey } = await import('../public/watch.mjs');

  for (const addr of [
    '0xaf3d76f1834a1d425780943c99ea8a608f8a93f9',
    '0x0000000000000000000000000000000000000001',   // leading zeros must survive
    '0xffffffffffffffffffffffffffffffffffffffff',
  ]) {
    const key = watchKey(addr);
    ok(key.startsWith('n25_'), `the key for ${addr} is not prefixed (${key})`);
    ok(decodeKey(key) === addr, `${addr} came back as ${decodeKey(key)}`);
  }

  // A plain address is accepted too, so somebody who pastes the wrong thing still gets a desk.
  ok(decodeKey('0xAF3D76F1834A1D425780943C99EA8A608F8A93F9') === '0xaf3d76f1834a1d425780943c99ea8a608f8a93f9',
    'a raw address was not accepted');
  // And nonsense is refused rather than silently watching address zero.
  for (const bad of [undefined, '', 'n25_', 'hello', '0x1234']) {
    ok(!decodeKey(bad), `"${bad}" decoded to something instead of being refused`);
  }
}

// --- what the app says a desk is paid --------------------------------------------
// The page's figure has to follow the contract, not the drawing: on the deployed office a house
// agent has no desk on chain and must show nothing however full the pool is.
{
  const { protocol, shareOf, dailyUsd, freshDesk, dropUsd } = await import('../src/mining.js');
  const before = { ...protocol };
  const near = (a, b) => Math.abs(a - b) < 1e-9;
  const seated = (level, gpu = 0) => ({ level, gpu, condition: 1, sinceClaim: 0 });

  ok(near(shareOf(seated(1), 4000), 0.25), 'on the sample floor a share is no longer power over the roster');

  const buckets = [{ symbol: 'USDC', tier: 1, usd: 40 }, { symbol: 'HYPE', tier: 2, usd: 60 }];
  Object.assign(protocol, { live: true, stockPool: 100, pool: { buckets, toppedUsd: 100 }, seatedPower: 1000 });
  const house = freshDesk(928, 0);
  ok(shareOf(house, 16000) === 0 && dailyUsd(house, 16000) === 0, 'a house agent is shown being paid out of a funded pool');
  ok(near(shareOf(seated(1), 16000), 0.4), 'the only desk, at level 1, should share the USDC bucket and nothing else');
  ok(near(shareOf(seated(2), 16000), 1), 'the only desk, at level 2, should share both buckets');
  ok(near(dailyUsd(seated(2), 16000), dropUsd()), 'the only level-2 desk is not shown the whole day\'s drop');
  protocol.seatedPower = 2000;
  ok(near(shareOf(seated(2), 16000), 0.5), 'two equal desks on chain should each have half');
  // A desk the contract has not counted yet (seated a block ago) is never shown more than everything.
  protocol.seatedPower = 0;
  ok(near(shareOf(seated(2), 16000), 1), 'a desk ahead of the chain read is shown more than the whole pool');
  // A stock bucket at tier 3 is one more thing a level-3 desk opens, and nothing to the desks below.
  Object.assign(protocol, { stockPool: 200, pool: { buckets: [...buckets, { symbol: 'wNVDAx', tier: 3, usd: 100 }], toppedUsd: 200 }, seatedPower: 1000 });
  ok(near(shareOf(seated(2), 16000), 0.5), 'a level-2 desk is shown sharing a tier-3 stock');
  ok(near(shareOf(seated(3), 16000), 1), 'a level-3 desk does not open the tier-3 stock');
  // An empty pool leaves the power share standing rather than dividing by nothing.
  Object.assign(protocol, { stockPool: 0, pool: { buckets: [], toppedUsd: 0 }, seatedPower: 1000 });
  ok(near(shareOf(seated(1), 16000), 1) && dailyUsd(seated(1), 16000) === 0, 'an empty pool broke the share');
  Object.assign(protocol, before);
}

// --- the catalogue, and who decides what is live -----------------------------------
{
  const { protocol, tierAssets, levelSlots, isAsset, stocks } = await import('../src/mining.js');
  const { ASSETS, assetBy } = await import('../src/assets.js');
  const { stocksFrom } = await import('./publish-drops.mjs');
  const before = { ...protocol };

  // The publisher's list. An unset GitHub secret arrives as an empty string, which must mean
  // "the whole catalogue" and not "one asset with no address".
  const all = ASSETS.map((a) => a.address.toLowerCase());
  for (const unset of [undefined, '', ' ', ',']) ok(sig2(stocksFrom(unset)) === sig2(all), `STOCKS=${JSON.stringify(unset)} did not fall back to the catalogue`);
  ok(sig2(stocksFrom(' 0xAbC , 0xdef,')) === sig2(['0xabc', '0xdef']), 'a STOCKS secret was not trimmed and lowercased');
  ok(new Set(all).size === all.length && ASSETS.every((a) => /^0x[0-9a-fA-F]{40}$/.test(a.address)), 'the catalogue repeats an address or holds a malformed one');
  ok(assetBy('wnvdax') === assetBy(ASSETS[2].address.toUpperCase().replace('0X', '0x')) && assetBy('nope') === undefined, 'assetBy does not find by ticker and address alike');

  // Before the chain has been read the ladder is the catalogue's own flags, which since the stocks
  // were registered (4 December 2026) list one asset at every tier.
  Object.assign(protocol, { live: false, listed: null, pool: { buckets: [], toppedUsd: 0 } });
  ok(sig2(tierAssets(2)) === 'USDC|HYPE', `a level-2 desk is paid ${tierAssets(2)}`);
  ok(sig2(tierAssets(5)) === 'USDC|HYPE|wNVDAx|wQQQx|wSPYx', `the ladder reads ${tierAssets(5)}`);
  ok(sig2(stocks({ seed: 3, level: 1, shifts: 4, gpu: 0, condition: 1 }, 0.1).map((h) => h.symbol)) === 'USDC', 'a level-1 desk holds an asset its level does not open');

  // A catalogue asset the contract does not list is named and marked soon - and a soon stock is
  // not an asset the desk is paid: it must never count as one.
  protocol.listed = { USDC: 1, HYPE: 2 };
  ok(sig2(tierAssets(5)) === 'USDC|HYPE|wNVDAx (soon)|wQQQx (soon)|wSPYx (soon)', `with the stocks unlisted the ladder reads ${tierAssets(5)}`);
  ok(tierAssets(5).filter(isAsset).length === 2, 'a stock that is only waiting counts as paid');
  ok(sig2(levelSlots(5).map((s) => s.state)) === 'live|live|soon|soon|soon', 'the waiting tiers are not marked soon');
  ok(stocks({ seed: 3, level: 5, shifts: 4, gpu: 0, condition: 1 }, 0.1).length === 2, 'a desk holds a stock the contract does not list');

  // Once the contract lists the stocks, the same functions show them with no new build - and at
  // the tier the contract gives, not the one the catalogue guessed.
  protocol.listed = { USDC: 1, HYPE: 2, wNVDAx: 3, wQQQx: 4, wSPYx: 3 };
  ok(sig2(tierAssets(3)) === 'USDC|HYPE|wNVDAx|wSPYx', `a level-3 desk is paid ${tierAssets(3)} once two stocks sit at tier 3`);
  ok(tierAssets(5).filter(isAsset).length === 5 && tierAssets(5).length === 6, 'tier 5 should be the one placeholder left once wSPYx is registered at tier 3');
  ok(levelSlots(5).every((s) => s.state !== 'soon') && levelSlots(5).at(-1).state === 'empty', 'a registered stock is still marked soon');
  ok(stocks({ seed: 3, level: 3, shifts: 4, gpu: 0, condition: 1 }, 0.1).length === 4, 'a level-3 desk does not hold the stocks its level opens');
  // And an asset the contract has dropped is gone again.
  protocol.listed = { USDC: 1 };
  ok(sig2(tierAssets(2).filter(isAsset)) === 'USDC', 'an asset the contract no longer lists is still on the ladder');
  Object.assign(protocol, before);
}

console.log(JSON.stringify({
  checks: 'tier gate, cap and arrears, employee of the week, replay, split, wear, conversion plan, claimable rows, watch key, app share, catalogue', problems,
}, null, 1));
process.exit(problems.length ? 1 : 0);
