// Nine2Five economics, whole mechanism, in one module.
//
// Nobody deposits anything. Holding $925 is what qualifies an address for one of the 200 seats on the
// floor. After that an agent's output comes from its desk: the level it has been upgraded to, times
// how worn that desk is. Both levers spend $925, and that spend is the only thing that refills the
// pools everyone is paid from - half is burned, half buys the tokenised stock that drops each epoch.
//
// Every figure is sample data so the interface can be judged before anything is on chain. When the
// contracts land this file is the only one that changes.

export const BRAND = 'Nine2Five';
export const TOKEN = '925';
export const TOKEN_USD = 0.085;
export const SUPPLY = 1_000_000_000;

// --- who gets a seat --------------------------------------------------------
export const HOLD_TO_CREATE = 0.005;                 // share of supply an address must hold
export const HOLD_AMOUNT = SUPPLY * HOLD_TO_CREATE;
export const SEATS = Math.floor(1 / HOLD_TO_CREATE); // 200 desks, and no more

// --- the desk ---------------------------------------------------------------
export const LEVEL_CAP = 5;
export const DESK_NAMES = ['Hot desk', 'Single screen', 'Dual screen', 'Trading desk', 'Corner office'];
export const LEVEL_POWER = [1000, 1600, 2560, 4100, 6550];
const UPGRADE_COST = [5000, 12000, 28000, 65000];

// A desk wears out, which is what keeps the sink alive after everyone reaches the cap: output falls
// until it is refurbished, and refurbishing costs $925 again.
export const WEAR_PER_EPOCH = 0.02;
export const CONDITION_FLOOR = 0.35;
export const REFURB_RATE = 1.4;                      // $925 per point of mining power restored

export const upgradeCost = (level) => UPGRADE_COST[level - 1] ?? null;
export const refurbishCost = (p) => Math.max(0, Math.round(LEVEL_POWER[p.level - 1] * REFURB_RATE * (1 - p.condition)));
export const power = (p) => LEVEL_POWER[p.level - 1] * p.condition;
export const networkPower = (profiles) => profiles.reduce((sum, p) => sum + power(p), 0);

// --- emission ---------------------------------------------------------------
export const EPOCH_SECONDS = 86400;
export const MINING_ALLOCATION = 250_000_000;        // $925 set aside for mining, funded up front
export const BASE_EMISSION = 100_000;                // per epoch before any halving
export const HALVING_EPOCHS = 1000;

// Half of everything spent on desks is destroyed; the other half buys the stock that drops each epoch.
export const BURN_SHARE = 0.5;

// Live protocol state. The sinks move it, so the loop is visible rather than asserted.
export const protocol = {
  live: false,              // flipped once chain.js is pointed at a deployed office
  epoch: 1241,
  vault: 182_451_400,       // $925 still to be emitted
  stockPool: 48_900,        // USD on hand to buy tokenised stock
  burned: 41_320_600,
  seatsTaken: 0,
};

export const emission = (epoch = protocol.epoch) =>
  Math.min(protocol.vault, BASE_EMISSION / 2 ** Math.floor(epoch / HALVING_EPOCHS));

// The protocol may never owe more stock than it holds, so a drop is capped by the pool.
export const stockDropUsd = () => Math.min(protocol.stockPool * 0.04, protocol.stockPool);

export function spend(amount) {
  const burn = amount * BURN_SHARE;
  protocol.burned += burn;
  protocol.stockPool += (amount - burn) * TOKEN_USD;
  return { burned: burn, toPool: amount - burn };
}

// Wear is what the clock does to every desk on the floor.
export function advance(profiles, dtSeconds) {
  const epochs = dtSeconds / EPOCH_SECONDS;
  if (!epochs) return;
  for (const p of profiles) p.condition = Math.max(CONDITION_FLOOR, p.condition - epochs * WEAR_PER_EPOCH);
  protocol.epoch += epochs;
}

const FIRST = ['Ava', 'Noah', 'Mia', 'Liam', 'Zoe', 'Kai', 'Iris', 'Enzo', 'Nora', 'Theo',
  'Luna', 'Milo', 'Sana', 'Rex', 'Vera', 'Dov', 'Hana', 'Otto', 'Juno', 'Cy'];
const LAST = ['Marlow', 'Vance', 'Okafor', 'Reyes', 'Halvorsen', 'Nakamura', 'Bianchi', 'Duarte',
  'Kessler', 'Amari', 'Novak', 'Strand', 'Petrov', 'Ibarra', 'Lindqvist', 'Adeyemi'];

const STOCKS = [
  { symbol: 'NVDA', name: 'NVIDIA', price: 184.22 },
  { symbol: 'TSLA', name: 'Tesla', price: 412.60 },
  { symbol: 'AAPL', name: 'Apple', price: 238.14 },
  { symbol: 'MSFT', name: 'Microsoft', price: 498.05 },
  { symbol: 'HOOD', name: 'Robinhood', price: 96.31 },
  { symbol: 'COIN', name: 'Coinbase', price: 322.77 },
  { symbol: 'AMZN', name: 'Amazon', price: 221.48 },
  { symbol: 'META', name: 'Meta', price: 617.90 },
];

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
  return { seed, name, wallet, level, held, shifts, condition, sinceClaim: Math.floor(r() * EPOCH_SECONDS * 0.8), claimed: 0 };
}

// --- earnings ---------------------------------------------------------------
// Rewards accrue continuously inside an epoch, so what is owed is just the share times elapsed time.
export function pending(p, network, elapsedSeconds) {
  const share = network > 0 ? power(p) / network : 0;
  return share * (emission() / EPOCH_SECONDS) * (p.sinceClaim + elapsedSeconds);
}

// Earnings are tracked by the hour, not the epoch, so a single day still has a shape to it: an agent
// away from its desk earns less that hour. The mean works out to the epoch reward.
const HOURS = 24;
const hourUsd = (p, share, h) =>
  share * ((BASE_EMISSION * TOKEN_USD + stockDropUsd()) / HOURS) * (0.45 + draw(p.seed, h) * 1.1);

// Cumulative profit is asked for on every frame, so each agent's career is summed once and kept.
function career(p, share) {
  const need = (p.shifts + 2) * HOURS;
  if (p._career?.share === share && p._career.rows.length > need) return p._career.rows;
  const rows = [0];
  for (let h = 0; h < need; h++) rows.push(rows[h] + hourUsd(p, share, h));
  p._career = { share, rows };
  return rows;
}

export function profitAt(p, share, epochsWorked) {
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
// One stock drops per epoch, so the spread of tickers widens the longer an agent has been working.
export function stocks(p, share) {
  const drop = stockDropUsd();
  const usd = profitAt(p, share, p.shifts) * (drop / (BASE_EMISSION * TOKEN_USD + drop || 1));
  const r = rng(p.seed * 40503 + 7);
  const count = Math.min(6, Math.max(2, 2 + Math.floor(p.shifts / 40)));
  const pool = STOCKS.slice().sort(() => r() - 0.5).slice(0, count);
  const weights = pool.map(() => 0.4 + r());
  const total = weights.reduce((a, b) => a + b, 0);
  return pool.map((s, i) => {
    const value = usd * (weights[i] / total);
    return { ...s, value, shares: value / s.price, change: (r() * 2 - 1) * 4.5 };
  }).sort((a, b) => b.value - a.value);
}

// --- formatting -------------------------------------------------------------
// Mining power is shown as a virtual hashrate: presentation only, not real hashing.
export function hashrate(mp) {
  const units = [['TH/s', 1e6], ['GH/s', 1e3], ['MH/s', 1]];
  const [unit, div] = units.find(([, d]) => mp >= d) ?? units[2];
  return `${(mp / div).toFixed(2)} ${unit}`;
}

export const money = (n) => n.toLocaleString('en-US', { maximumFractionDigits: 0 });
export const token = (n) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const usd = (n) => `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const usdShort = (n) => (n >= 1000 ? `$${(n / 1000).toFixed(1)}K` : `$${n.toFixed(0)}`);
export const compact = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(0)}K` : `${Math.round(n)}`);
export const percent = (n) => `${(n * 100).toFixed(n < 0.001 ? 4 : 2)}%`;
