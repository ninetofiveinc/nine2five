// Nine2Five economics, whole mechanism, in one module.
//
// Nobody deposits anything. Holding $925 is what qualifies an address for one of the 200 seats on the
// floor. After that an agent's output comes from its desk: the level it has been upgraded to, times
// how worn that desk is. Both levers spend $925, and every bit of that spend is **burned** - the
// contract's `test_every_fee_is_burned_whole` is the proof. It funds nothing. The reward pool is
// filled from outside the game, in USDC and HYPE, and the two systems never touch.
//
// Every figure is sample data so the interface can be judged before anything is on chain. When the
// contracts land this file is the only one that changes.
import { ASSETS } from './assets.js';

export const BRAND = 'Nine2Five';
export const X_HANDLE = 'Nine2Five_Inc';
export const TOKEN = '925';
export const TOKEN_USD = 0.085;
export const SUPPLY = 1_000_000_000;

// --- who gets a seat --------------------------------------------------------
export const HOLD_TO_CREATE = 0.001;                 // share of supply an address must hold
export const HOLD_AMOUNT = SUPPLY * HOLD_TO_CREATE;  // 1,000,000 $925
// No longer derived from the hold. At 0.5% the two multiplied out to the entire supply, which made
// the seat cap a number that could never bind; at 0.1% a full floor is 20% of supply, which can.
export const SEATS = 200;

// --- the level: what a desk may be paid in ----------------------------------
// A level buys breadth, never power. It is the tier StockDrop filters its assets by, so levelling
// up changes which tickers can drop on this desk and nothing else about what it earns. Each tier is
// cumulative: a trading desk can still be paid in everything a hot desk can.
export const LEVEL_CAP = 5;
export const DESK_NAMES = ['Hot desk', 'Single screen', 'Dual screen', 'Trading desk', 'Corner office'];
// Mirrors what script/Deploy.s.sol registers on StockDrop, and the ladder is laddered by funding
// source: tier 1 is the dev's weekly USDC, tier 2 is the creator fee the token earns on Montra,
// which arrives as HYPE. So level 1 is paid dollars and level 2 is also paid an asset that can
// move - that is the real thing 120 $925 buys, with no equity needed to make it true.
//
//
// Which assets exist is src/assets.js; which of them a tier really pays is the contract's call.
// `protocol.listed` is the contract's answer once it has been read (ticker -> tier); before that,
// and on the sample floor, it is the catalogue's own `listed` flags. So the three xStocks waiting
// at tiers 3 to 5 appear here the moment the owner registers them, without a new build.
//
// A catalogue asset the contract does not list is named and marked "soon" rather than passed off
// as paid, which is how the three xStocks read until the owner registered them on 4 December 2026.
// A tier with nothing listed and nothing waiting falls back to placeholder copy - numbered rather
// than one phrase repeated, because the panel prints the whole cumulative list and three identical
// strings would read as a stutter instead of three separate empty slots.
const EMPTY_TIER = ['', '', '3rd source (unlisted)', '4th source (unlisted)', 'new listings first'];
const tierOfAsset = (a) => (protocol.listed ? protocol.listed[a.symbol] : a.listed ? a.tier : undefined);
/// The assets live at this tier, as catalogue entries.
const listedAt = (tier) => ASSETS.filter((a) => tierOfAsset(a) === tier);
/// One tier's lines, each `{ label, state }`. 'live' is an asset the pool lists at this tier and
/// pays. 'soon' is a catalogue asset waiting to be registered here: it is named so a holder can
/// see what the level is for, and marked so nobody reads it as something the desk is paid today.
/// 'empty' is a tier with neither, and gets one placeholder line.
export const tierSlots = (tier) => {
  const live = listedAt(tier).map((a) => ({ label: a.symbol, state: 'live' }));
  if (live.length) return live;
  const soon = ASSETS.filter((a) => a.tier === tier && tierOfAsset(a) === undefined).map((a) => ({ label: a.symbol, state: 'soon' }));
  return soon.length ? soon : [{ label: EMPTY_TIER[tier - 1], state: 'empty' }];
};
/// Every line a desk at this level shows, tiers below it included.
export const levelSlots = (level) => Array.from({ length: level }, (_, i) => tierSlots(i + 1)).flat();
const slotText = (s) => (s.state === 'soon' ? `${s.label} (soon)` : s.label);
/// The same, as plain text: what one tier pays, and everything a level can be paid in.
export const tierPays = (tier) => tierSlots(tier).map(slotText);
export const tierAssets = (level) => levelSlots(level).map(slotText);
/// Whether a line from tierAssets is an asset rather than a placeholder.
export const isAsset = (label) => ASSETS.some((a) => a.symbol === label);
const UPGRADE_COST = [120, 120, 120, 120];   // flat: every step buys one more row of assets

// A desk wears out, which is what keeps the sink alive after everyone reaches the cap: output falls
// until it is refurbished, and refurbishing costs $925 again.
export const WEAR_PER_EPOCH = 0.02;
export const CONDITION_FLOOR = 0.35;
export const REFURB_RATE = 0.18;                     // $925 per point of mining power restored

// --- the card: how fast a desk mines ----------------------------------------
// The card is the only thing that decides mining power. Mining power here is virtual (see hashrate
// below), so the clocks and the bus width are the fiction that explains the number - but the
// tradeoff is real: a faster card earns more, wears the desk out quicker and costs more to keep in
// condition, so the top card is not simply the answer.
//
// These figures mirror Nine2Five.sol's cardPower / cardCost / cardWear exactly. Change them in both
// or the office will quote numbers the chain will not pay.
export const CARDS = [
  {
    id: 'ledger4', name: 'Ledger 4', tier: 'Issued with the desk',
    power: 1000, cost: 0, clock: 1410, memory: '4 GB GDDR5', bandwidth: 112, fans: 1, draw: 75,
    wear: WEAR_PER_EPOCH, motion: 'stutter', fanSpeed: 7,
    shroud: 0x3a3f47, metalness: 0.15, roughness: 0.85, led: null,
    note: 'Whatever was in the supply cupboard. It runs cool, it never surprises you, and the bearing has started to catch.',
  },
  {
    id: 'quant8x', name: 'Quant 8X', tier: 'The floor standard',
    power: 1450, cost: 240, clock: 1980, memory: '8 GB GDDR6', bandwidth: 288, fans: 2, draw: 170,
    wear: 0.024, motion: 'steady', fanSpeed: 15,
    shroud: 0x22262e, metalness: 0.45, roughness: 0.55, led: 0x4ef0a0,
    note: 'Twin fans that never change their mind. Most desks on this floor are running one.',
  },
  {
    id: 'arbiter16', name: 'Arbiter 16 Pro', tier: 'Requisition required',
    power: 2100, cost: 240, clock: 2520, memory: '16 GB GDDR6X', bandwidth: 576, fans: 3, draw: 320,
    wear: 0.0394, motion: 'surge', fanSpeed: 27,
    shroud: 0x15181d, metalness: 0.72, roughness: 0.3, led: 0x7ad6ff,
    note: 'Triple fans, vapour chamber, and a draw the building notices. Fastest on the floor, and hardest on the desk.',
  },
];

export const card = (p) => CARDS[p?.gpu ?? 0] ?? CARDS[0];
/// Power a desk would mine at full condition, card included.
export const ratedPower = (p) => card(p).power;

export const upgradeCost = (level) => UPGRADE_COST[level - 1] ?? null;
// Priced per point of power restored, so a faster card is dearer to keep in condition as well.
export const refurbishCost = (p) => Math.max(0, Math.round(ratedPower(p) * REFURB_RATE * (1 - p.condition)));
export const power = (p) => ratedPower(p) * p.condition;
export const networkPower = (profiles) => profiles.reduce((sum, p) => sum + power(p), 0);

// --- the reward -------------------------------------------------------------
// There is no emission. The office mints nothing and pays nothing: agents are paid in real assets
// out of a pool topped up in USDC, and a desk's mining power is only ever its share of that.
//
// The pool is funded by hand, from the dev and from the creator fee the token earns on Montra. It
// is not funded by what players spend - every $925 a fee takes is destroyed outright. The Montra
// fee accrues in HYPE, which is tier 2, so it funds the level-2 bucket without being converted.
export const EPOCH_SECONDS = 86400;
export const POOL_PER_WEEK = 200;                    // USD into StockDrop, topped up by hand
export const POOL_PER_EPOCH = POOL_PER_WEEK / 7;
/// 0.04, not 0.05. `StockDrop.RELEASE_BPS_PER_DAY = 500` is a cap; `DROP_BPS = 400` in
/// tools/publish-drops.mjs is what the publisher actually commits, held under the cap so a late run
/// cannot bump into it. This figure is what a holder receives, so it has to be the real rate - a
/// pool topped up at a steady rate therefore settles at twenty-five days of its own income, not
/// twenty. See contracts/NOTES-reward-math.md section 2.
export const RELEASE_PER_DAY = 0.04;
export const POOL_STEADY_STATE = POOL_PER_EPOCH / RELEASE_PER_DAY;

// Where the pool's money comes from. For now, and by decision rather than by mechanism: half is the
// dev's own top-up, and half is the pool's cut of the fee $925 earns when it trades - which is
// itself half of that fee. StockDrop keys its buckets by asset, not by who paid in, so nothing on
// chain enforces this split; it is how the top-ups are made.
export const POOL_SOURCES = { dev: 0.5, fees: 0.5 };
export const FEE_TO_POOL = 0.5;

// Live protocol state. The sinks move it, so the loop is visible rather than asserted.
//
// `spent` is the protocol's volume: every $925 that has passed through a sink, split by which one.
// It is kept per sink rather than as one total because the three say different things - upgrades
// are a one-off per desk, cards are a one-off per choice, and refurbishment is the only one that
// recurs. A floor whose volume is all upgrades has stopped playing.
export const protocol = {
  live: false,              // flipped once chain.js is pointed at a deployed office
  epoch: 1241,
  stockPool: 714,           // USD on hand in StockDrop, across both buckets, at steady state
  burned: 82_641_200,       // $925 destroyed, which is every fee ever paid
  stockPaid: 11_400,        // USD of assets already dropped
  spent: { upgrade: 24_100_000, card: 15_400_000, refurbish: 43_141_200 },
  seatsTaken: 0,
  startTime: 0,             // unix seconds the office was deployed at; 0 until it is read off chain
  // Read off chain once the office is live (see syncProtocol in main.js); unused on the sample floor.
  // StockDrop's buckets as { symbol, tier, amount, price, usd }, one per asset the contract lists.
  pool: { buckets: [], toppedUsd: 0 },
  listed: null,             // ticker -> tier, as the contract has it; null until it has been read
  seatedPower: 0,           // rated power of every desk the office contract has seated
};

/// Seconds into the current epoch. Once the office is live the epoch is the chain's - a day counted
/// from the block it was deployed in, the same for every visitor. Before that there is no such
/// clock, and the page's own stands in.
export const epochSecondsIn = (pageSeconds) =>
  (protocol.startTime ? Date.now() / 1000 - protocol.startTime : pageSeconds) % EPOCH_SECONDS;
export const SINK_NAMES = { upgrade: 'Desk upgrades', card: 'Graphics cards', refurbish: 'Refurbishment' };
export const totalSpent = () => Object.values(protocol.spent).reduce((a, b) => a + b, 0);

/// USD the whole floor shares this epoch, capped by what the pool actually holds.
export const dropUsd = () => (stopped() ? 0 : Math.min(protocol.stockPool * RELEASE_PER_DAY, protocol.stockPool));

/// The day mining on the deployed office stopped, or null while it runs. Since then the publisher
/// draws no epoch and the reward pool is being closed: what a desk was already paid stays in the
/// pool for it to pull, and nothing further is paid. So everything on the page that looks forward -
/// the pool this epoch, a desk's pay per epoch, the week's race - reads zero or says so, and the
/// levers that burn $925 on a desk are held shut.
export const MINING_STOPPED = '10 December 2026';
export const stopped = () => protocol.live && Boolean(MINING_STOPPED);
export const STOP_NOTE = `Mining stopped on ${MINING_STOPPED}. No further epochs are drawn and the reward pool is closed. What a desk was already paid can still be pulled.`;

/// Every fee is burned whole. Nothing is kept, nothing is routed: the only effect a sink has on
/// supply is downward, which is the contract's `_burn` exactly.
export function spend(amount, kind = 'refurbish') {
  protocol.burned += amount;
  protocol.spent[kind] = (protocol.spent[kind] ?? 0) + amount;
  return { burned: amount };
}

// Wear is what the clock does to every desk on the floor.
export function advance(profiles, dtSeconds) {
  const epochs = dtSeconds / EPOCH_SECONDS;
  if (!epochs) return;
  // Each desk wears at its own card's rate, so the fast cards are visibly the dirty ones.
  for (const p of profiles) p.condition = Math.max(CONDITION_FLOOR, p.condition - epochs * card(p).wear);
  protocol.epoch += epochs;
}

const FIRST = ['Ava', 'Noah', 'Mia', 'Liam', 'Zoe', 'Kai', 'Iris', 'Enzo', 'Nora', 'Theo',
  'Luna', 'Milo', 'Sana', 'Rex', 'Vera', 'Dov', 'Hana', 'Otto', 'Juno', 'Cy'];
const LAST = ['Marlow', 'Vance', 'Okafor', 'Reyes', 'Halvorsen', 'Nakamura', 'Bianchi', 'Duarte',
  'Kessler', 'Amari', 'Novak', 'Strand', 'Petrov', 'Ibarra', 'Lindqvist', 'Adeyemi'];

// What the holdings panel draws for a desk: the assets its level opens, which is what StockDrop can
// actually send it. A level-1 desk is paid one asset and shows one; a sample portfolio of a stock
// nobody has registered would be a picture of something the pool cannot pay.
//
// Priced from the pool when the chain has been read, and from the catalogue's round sample figure
// otherwise. `stable` exists so the panel does not print a daily move on a stablecoin.
const payable = (p) => ASSETS.filter((a) => tierOfAsset(a) <= p.level).map((a) => ({
  symbol: a.symbol, name: a.name, stable: a.stable,
  price: protocol.pool.buckets.find((b) => b.symbol === a.symbol)?.price || a.samplePrice,
}));

function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
// One stable draw for a given (seed, index), so an epoch's luck never changes between renders.
const draw = (seed, i) => {
  let a = (seed ^ Math.imul(i + 1, 0x9e3779b1)) >>> 0;
  a ^= a >>> 16; a = Math.imul(a, 0x7feb352d); a ^= a >>> 15;
  return (a >>> 0) / 4294967296;
};

export function profile(seed) {
  const r = rng(seed * 2654435761);
  const name = `${FIRST[Math.floor(r() * FIRST.length)]} ${LAST[Math.floor(r() * LAST.length)]}`;
  const level = 1 + Math.floor(r() * LEVEL_CAP);
  const wallet = `0x${Array.from({ length: 10 }, () => Math.floor(r() * 65536).toString(16).padStart(4, '0')).join('')}`;
  const held = Math.round((HOLD_AMOUNT * (1 + r() * 2.5)) / 1000) * 1000;
  const shifts = 12 + Math.floor(r() * 160);            // epochs this agent has already worked
  const condition = CONDITION_FLOOR + r() * (1 - CONDITION_FLOOR);
  // Most of the floor runs the standard card, a third never upgraded, and a handful requisitioned
  // the top one - so the office reads as a mix rather than a uniform fleet.
  const roll = r();
  const gpu = roll < 0.34 ? 0 : roll < 0.86 ? 1 : 2;
  // Lifetime earnings in USD, approximated once as this desk's share of a floor of twenty average
  // desks. Sample data, like everything else here: the real figure is the assets in their wallet.
  const share = CARDS[gpu].power / (20 * 1300);
  const claimed = shifts * POOL_PER_EPOCH * share * (0.75 + r() * 0.5);
  return { seed, name, wallet, level, gpu, held, shifts, condition, sinceClaim: Math.floor(r() * EPOCH_SECONDS * 0.8), claimed };
}

// --- the house agents ---------------------------------------------------------
// Who is on the floor of the deployed office before any holder is. Wallets the office holds the
// keys to (secrets/floor.json, made by tools/new-publisher.mjs floor <n>: fifteen at launch, six
// more on 6 Dec 2026) - real ones, so an address printed on the floor is somewhere tokens can be
// got back from, and each can be funded into a real desk later. Until then they hold no $925 and
// no desk on chain: they are the office's own staff, and the note under every panel says so.
// Hiring more is a longer list here; nav.json has 29 chairs, and anyone past that stands.
export const HOUSE_ROSTER = 928;      // the seed that names them; no name is shared with the old sample floor
export const HOUSE_WALLETS = [
  '0xa4770dE3ed4bD8CA5352199806850498E131051d', '0x1764570Edc76Cbe5ae45Ac1072587A62cE90c252',
  '0xb8aF5A649183Aed8e91e79Bb7Cd33574e1B9d473', '0x539161671F5ad9f6061D8eB3Ec01A1CE2ffF5761',
  '0xE2dC95Cfc2A668AA00a1E0a9871b7557447218D5', '0xA79457225FD992975be680Cd459Ea78ca1B6216c',
  '0x7026fB0305251b6B689A36589affd5a89F28dF1F', '0x2d2b1f223eB95C137286e26b0837e87692C90cF9',
  '0x28313e893Ba61c8F8D88F6788638e253D7E6D552', '0x775e78b621A08C965225c0fEd8c36C0db67Be67F',
  '0x73e155832fB872559445C0B47b5a99A5351a54Bd', '0x7fFECF9798A979c5154de62B7beCDfc681fB6531',
  '0xF1fa852E8859Bb090816282Cf58baACD0311962f', '0xe94AeC6d1a951AC0Ff1741BAAe233803B256FD37',
  '0xd00cd24eaD5791E3e69b832c5b183C5E9A0C67dB', '0xF8A0a3BCDE16941E84B53c1f8F860dF43C31955E',
  '0xd071b6a7C44C7B6D0007240F08494e918616a705', '0x8e65D0f5c2677E1C632bB6E4D86A0f5e2afcC748',
  '0xc21D41AcC675a1e872C17138066c9217439fDE92', '0xc2949B3E1Deffd8938342b49831457302900c543',
  '0xa52737599Fe7627a39c6907A8eEE11258464060E',
];
/// The roster's names, one per chair. Two seeds can land on the same name, and then the later chair
/// takes the next seed's instead, so nobody on the floor answers to a colleague's. Worked out for
/// every chair at once, a holder's included, so nobody is renamed when a holder sits down.
export function houseNames(seeds) {
  const taken = new Set();
  return seeds.map((seed) => {
    let name = profile(seed).name;
    for (let k = 1; taken.has(name); k++) name = profile(seed + k).name;
    taken.add(name);
    return name;
  });
}
/// How many agents the office has, which is what the header counts. On the sample floor that is
/// everyone on it. Once the office is deployed it is the house agents on the floor plus every desk
/// a holder has taken on chain - and a holder who is on the floor took a house agent's chair, so
/// is not counted twice. Agents, not seats: a house agent holds none.
export const agentCount = (onFloor, holdersOnFloor = 0) => (protocol.live
  ? onFloor - holdersOnFloor + Math.max(protocol.seatsTaken, holdersOnFloor)
  : onFloor);
/// How many of the agents drawn are holders' desks rather than the office's own.
export const holdersAmong = (agents) => agents.filter((a) => a.profile?.house === false).length;

/// A desk nobody has touched: level one, the standard card, as good as new, nothing earned.
export const freshDesk = (name, i) => ({
  name, wallet: HOUSE_WALLETS[i % HOUSE_WALLETS.length],
  level: 1, gpu: 0, condition: 1, held: 0, shifts: 0, claimed: 0, sinceClaim: 0,
  house: true,              // drawn on the floor, no desk on chain: see shareOf
  paid: null,               // and so nothing the pool has ever paid: see profitAt
  star: null,               // nor can it be the employee of the week
});

/// The line a desk wears when it is the employee of the week (`star`, from chain.js readEmployee),
/// or nothing. The publisher names one each week: the most mining power over the week's draws.
export const starText = (p) => (p?.star
  ? `★ Employee of the week ${p.star.week} · +${tokenAmount(p.star.bonus)} ${p.star.symbol} bonus`
  : '');

/// What the pool has paid a desk, from the rows chain.js reads for it (`readDrops`, settled): each
/// asset's total and what is left to pull, priced as the pool prices its buckets. This is the only
/// source of a profit figure once the office is deployed - see profitAt and pending.
export function paidFrom(rows) {
  if (!rows?.length) return null;
  const priced = rows.map((r) => ({ ...r, price: protocol.pool.buckets.find((b) => b.symbol === r.symbol)?.price ?? 0 }));
  return {
    rows: priced,
    earned: priced.reduce((s, r) => s + r.earned * r.price, 0),
    owed: priced.reduce((s, r) => s + r.amount * r.price, 0),
  };
}

/// A token amount for a label. A stock drop can be a few hundred-thousandths of a share, which four
/// decimals print as zero.
export const tokenAmount = (n) => (n >= 0.001 ? n.toFixed(4) : n.toLocaleString('en-US', { maximumSignificantDigits: 2 }));

// --- earnings ---------------------------------------------------------------
/// A desk's share of what the floor is paid.
///
/// On the sample floor that is its power over everyone's. Once the office is deployed the money
/// follows the contract rather than the picture. Only a desk the office has seated is paid, so a
/// house agent gets nothing however full the pool is; a real desk is weighed against the power the
/// contract has seated, not against the house agents drawn around it; and HYPE is tier 2, so a
/// level-1 desk's share leaves that bucket out.
// ponytail: the publisher draws one asset per desk per epoch and splits inside each asset's group.
// This is that draw's expected value on a floor of similar desks, not the draw itself. Read floor()
// and model the groups when desks at different levels need their shares told apart exactly.
export function shareOf(p, network) {
  if (!protocol.live) return network > 0 ? power(p) / network : 0;
  if (p.house) return 0;
  const opened = protocol.pool.buckets.reduce((sum, b) => sum + (b.tier <= p.level ? b.usd : 0), 0);
  const open = protocol.stockPool > 0 ? opened / protocol.stockPool : 1;
  return (power(p) / Math.max(protocol.seatedPower, ratedPower(p))) * open;
}

// Rewards accrue continuously inside an epoch, so what is owed is just the share times elapsed time.
// Once the office is deployed nothing accrues on the page: what a desk is owed is what the pool has
// committed to it and it has not pulled yet, and a desk the pool has not paid is owed nothing.
export function pending(p, network, elapsedSeconds) {
  if (protocol.live) return p.paid?.owed ?? 0;
  return shareOf(p, network) * (dropUsd() / EPOCH_SECONDS) * (p.sinceClaim + elapsedSeconds);
}

// What a desk earns in a day at the share it holds right now: the closed form of the hourly draws
// below, whose jitter averages out to exactly this. The tag over an agent's head reads this rather
// than the realised 24h figure in the panel - it has to be cheap enough for every agent on the floor
// and steady enough not to flicker while you watch it.
export const dailyUsd = (p, network) => shareOf(p, network) * dropUsd();

// Earnings are tracked by the hour, not the epoch, so a single day still has a shape to it: an agent
// away from its desk earns less that hour. The mean works out to the epoch reward.
const HOURS = 24;
const hourUsd = (p, share, h) =>
  share * (dropUsd() / HOURS) * (0.45 + draw(p.seed, h) * 1.1);

// Cumulative profit is asked for on every frame, so each agent's career is summed once and kept.
function career(p, share) {
  const need = (p.shifts + 2) * HOURS;
  if (p._career?.share === share && p._career.rows.length > need) return p._career.rows;
  const rows = [0];
  for (let h = 0; h < need; h++) rows.push(rows[h] + hourUsd(p, share, h));
  p._career = { share, rows };
  return rows;
}

/// On the sample floor, a modelled career. Once the office is deployed, what the pool has actually
/// paid this desk - the same figure wherever it is shown, and zero for a desk it has paid nothing.
export function profitAt(p, share, epochsWorked) {
  if (protocol.live) return p.paid?.earned ?? 0;
  const rows = career(p, share);
  const at = Math.max(0, Math.min(epochsWorked * HOURS, rows.length - 2));
  const whole = Math.floor(at);
  return rows[whole] + (rows[whole + 1] - rows[whole]) * (at - whole);
}

export const FRAMES = {
  '24H': { seconds: EPOCH_SECONDS, points: 25 },
  '7D': { seconds: 7 * EPOCH_SECONDS, points: 29 },
  '30D': { seconds: 30 * EPOCH_SECONDS, points: 31 },
  ALL: { seconds: null, points: 49 },
};

// Cumulative profit in USD across a window, oldest point first. t is seconds before now.
export function profitSeries(p, share, frameKey, elapsed) {
  const frame = FRAMES[frameKey] ?? FRAMES['24H'];
  const workedSeconds = p.shifts * EPOCH_SECONDS + elapsed;
  const span = Math.max(frame.seconds === null ? workedSeconds : Math.min(frame.seconds, workedSeconds), 3600);
  const step = span / (frame.points - 1);
  return Array.from({ length: frame.points }, (_, i) => {
    const ago = span - i * step;
    return { t: -ago, usd: profitAt(p, share, Math.max(0, workedSeconds - ago) / EPOCH_SECONDS) };
  });
}

// --- what the mining turned into -------------------------------------------
// One asset drops per epoch, so over a career an agent accumulates every asset its level opens.
// With a two-asset catalogue that is simply both of them, in whatever proportion the draws fell -
// the old version sampled a widening slice of an eight-ticker shelf, which has nothing left to
// sample. Put the count and the shuffle back if a third asset is ever registered.
export function stocks(p, share) {
  // A desk the pool has paid holds exactly what it was paid, not a modelled split of a total.
  if (protocol.live && p.paid) {
    return p.paid.rows.map((r) => ({ symbol: r.symbol, name: r.name, price: r.price, value: r.earned * r.price, shares: r.earned, change: 0 }))
      .sort((a, b) => b.value - a.value);
  }
  // Everything an agent is paid is an asset now, so the whole career is the portfolio.
  const usd = profitAt(p, share, p.shifts);
  const r = rng(p.seed * 40503 + 7);
  const open = payable(p);
  const weights = open.map(() => 0.4 + r());
  const total = weights.reduce((a, b) => a + b, 0);
  return open.map((s, i) => {
    const value = usd * (weights[i] / total);
    return { ...s, value, shares: value / s.price, change: s.stable ? 0 : (r() * 2 - 1) * 4.5 };
  }).sort((a, b) => b.value - a.value);
}

// The last few settled epochs, newest first: what each paid and which asset it dropped. Same draws
// as the profit curve, so the rows add up to the same career the chart shows.
export function epochLog(p, share, count = 7) {
  const open = payable(p);
  if (!open.length) return [];
  return Array.from({ length: Math.min(count, p.shifts) }, (_, k) => {
    const e = p.shifts - 1 - k;
    const usd = profitAt(p, share, e + 1) - profitAt(p, share, e);
    const asset = open[Math.floor(draw(p.seed, 5000 + e) * open.length)];
    return { ago: k, usd, symbol: asset.symbol, amount: usd / asset.price };
  });
}

// --- when refurbishing is worth it -------------------------------------------
/// Epochs for a refurbishment to pay for itself, at the floor as it stands right now.
///
/// This is the one decision on the desk that has no fixed answer. The cost per point of power is
/// constant, so it is never about timing - it is about the floor: when the office is quiet your
/// share is large and the bill is nothing, and when every seat is taken the same bill is most of
/// what you earn. Returns null when there is nothing to restore, Infinity when it never pays.
export function refurbishPayback(p, network) {
  const cost = refurbishCost(p);
  if (!cost) return null;
  const restored = ratedPower(p) - power(p);          // power the refurbishment buys back
  const after = network + restored;                   // and the floor it has to share with
  // The bill is in $925 and the reward is in dollars, so the cost crosses over at the token price.
  // On the deployed office the share is the contract's, and a refurbished desk is the same desk at
  // full condition; on the sample floor it is the roster's, which the restored power also enlarges.
  const gain = dropUsd() * (protocol.live
    ? shareOf({ ...p, condition: 1 }, network) - shareOf(p, network)
    : ratedPower(p) / after - power(p) / network);
  return gain > 0 ? (cost * TOKEN_USD) / gain : Infinity;
}

// --- the floor, in aggregate -------------------------------------------------
/// Everything the statistics panel reads, in one walk of the roster. Called several times a second,
/// so it deliberately avoids profitAt and stocks: both build per-agent career arrays and summing
/// them across the floor every tick would cost more than drawing the office does.
export function stats(profiles, elapsed = 0) {
  const network = networkPower(profiles);
  const byCard = CARDS.map((c) => ({ name: c.name, cost: c.cost, count: 0, power: 0 }));
  const byTier = DESK_NAMES.map((name, i) => ({ level: i + 1, name, count: 0 }));
  let condition = 0;
  let claimed = 0;
  let unclaimed = 0;

  for (const p of profiles) {
    const slot = byCard[p.gpu ?? 0];
    slot.count += 1;
    slot.power += power(p);
    byTier[p.level - 1].count += 1;
    condition += p.condition;
    claimed += p.claimed;
    unclaimed += pending(p, network, elapsed);
  }

  return {
    agents: profiles.length,
    seats: SEATS,
    network,
    condition: profiles.length ? condition / profiles.length : 0,
    byCard,
    byTier,
    claimed,
    unclaimed,
  };
}

// --- formatting -------------------------------------------------------------
// Mining power is shown as a virtual hashrate: presentation only, not real hashing.
export function hashrate(mp) {
  const units = [['TH/s', 1e6], ['GH/s', 1e3], ['MH/s', 1]];
  const [unit, div] = units.find(([, d]) => mp >= d) ?? units[2];
  return `${(mp / div).toFixed(2)} ${unit}`;
}

export const money = (n) => n.toLocaleString('en-US', { maximumFractionDigits: 0 });
/// "1 shift", "12 shifts": a desk in its first epoch has worked exactly one.
export const shiftsText = (n) => `${money(n)} ${Math.round(n) === 1 ? 'shift' : 'shifts'}`;
export const token = (n) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const usd = (n) => `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
/// What a desk is owed right now, which at these amounts moves in the fourth decimal. Rounding it
/// to cents would leave a figure that is supposed to be ticking up sitting still for half an hour.
export const usdFine = (n) => `$${n.toLocaleString('en-US', { minimumFractionDigits: 4, maximumFractionDigits: 4 })}`;
export const usdShort = (n) => (n >= 1000 ? `$${(n / 1000).toFixed(1)}K` : `$${n.toFixed(0)}`);
export const compact = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(0)}K` : `${Math.round(n)}`);
export const percent = (n) => `${(n * 100).toFixed(n < 0.001 ? 4 : 2)}%`;
