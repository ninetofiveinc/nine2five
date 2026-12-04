#!/usr/bin/env node
// Nine2Five — watch your desk from a terminal.
//
//   curl -fsSL https://nine2five-sigma.vercel.app/watch.mjs -o watch.mjs
//   node watch.mjs n25_<your key>
//
// Your key is your public wallet address, encoded so it is short enough to paste. It is NOT a
// private key, this script never asks for one, and it cannot sign anything: every call it makes is
// a read. If anything ever asks you to paste a private key to watch a desk, it is not this.
//
// Zero dependencies on purpose. It speaks JSON-RPC over fetch and decodes the few return values by
// hand, so it runs on a bare Node with nothing installed and nothing to trust but this file.

const RPC = process.env.ELYSIUM_RPC ?? 'https://rpc.elysium.kinetiq.xyz';
// Where the published proofs live. Passed as the second argument by the command the panel hands
// out, so the script always asks the site it was downloaded from - an env prefix would not survive
// a copy-paste into PowerShell.
const SITE = process.argv[3] ?? process.env.N25_SITE ?? 'https://nine2five.studio';
const OFFICE = process.env.OFFICE ?? '0x0000000000000000000000000000000000000000';
const DROPS = process.env.DROPS ?? '0x0000000000000000000000000000000000000000';
const EVERY = Number(process.env.N25_EVERY ?? 60) * 1000;

// Function selectors, fixed at write time so this file needs no keccak implementation.
const SEL = {
  agent: '0x92e423b5',          // agent(address)
  totalCardPower: '0x1a47919a',
  seatsTaken: '0x6b81562d',
  seats: '0x9c5655d6',
  epoch: '0x900cf0cf',
  burned: '0x73f42561',
  claimedBy: '0x32150fbb',      // claimedBy(address,address)
};

const CARDS = [
  { name: 'Ledger 4', power: 1000, wear: 0.020 },
  { name: 'Quant 8X', power: 1450, wear: 0.024 },
  { name: 'Arbiter 16 Pro', power: 2100, wear: 0.0394 },
];
const DESKS = ['Hot desk', 'Single screen', 'Dual screen', 'Trading desk', 'Corner office'];
// Laddered by funding source: tier 1 is the dev's weekly USDC, tier 2 the Montra creator fee, which
// arrives as HYPE. Tiers 3 to 5 each pay a wrapped xStock, registered on 4 December 2026 - see
// docs/STOCKS.md. The contract is what decides this; the list below is only the labels.
const TIERS = [['USDC'], ['HYPE'], ['wNVDAx'], ['wQQQx'], ['wSPYx']];

// --- the key -----------------------------------------------------------------

/// n25_<base64url of the 20 address bytes>. Short enough to paste, and obviously not a secret once
/// you know it decodes straight back to the address it names - which the banner prints.
export function decodeKey(key) {
  const body = String(key ?? '').replace(/^n25_/, '');
  if (/^0x[0-9a-fA-F]{40}$/.test(key ?? '')) return key.toLowerCase();
  try {
    const bytes = Buffer.from(body.replace(/-/g, '+').replace(/_/g, '/'), 'base64');
    if (bytes.length !== 20) return null;
    return `0x${bytes.toString('hex')}`;
  } catch { return null; }
}

// --- the chain, by hand ------------------------------------------------------

let rpcId = 0;
async function call(to, data) {
  const res = await fetch(RPC, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: ++rpcId, method: 'eth_call', params: [{ to, data }, 'latest'] }),
  });
  const json = await res.json();
  if (json.error) throw new Error(json.error.message);
  return json.result;
}

const pad = (addr) => addr.replace(/^0x/, '').toLowerCase().padStart(64, '0');
const word = (hex, i) => hex.slice(2 + i * 64, 2 + (i + 1) * 64);
const num = (hex, i) => BigInt(`0x${word(hex, i)}`);
const text = (hex, i) => Buffer.from(word(hex, i), 'hex').toString('utf8').replace(/\0+$/, '');

/// The Agent struct is all fixed-width, so it comes back as eight plain words in order.
async function readAgent(who) {
  const hex = await call(OFFICE, SEL.agent + pad(who));
  return {
    level: Number(num(hex, 1)),
    card: Number(num(hex, 2)),
    nickname: text(hex, 5),
    condition: Number(num(hex, 6)) / 1e18,
    power: Number(num(hex, 7)),
  };
}

async function readFloor() {
  const [total, taken, seats, epoch, burned] = await Promise.all(
    [SEL.totalCardPower, SEL.seatsTaken, SEL.seats, SEL.epoch, SEL.burned].map((s) => call(OFFICE, s)),
  );
  return {
    total: Number(num(total, 0)),
    taken: Number(num(taken, 0)),
    seats: Number(num(seats, 0)),
    epoch: Number(num(epoch, 0)),
    burned: Number(num(burned, 0) / 10n ** 18n),
  };
}

/// What the published roots still owe this address, if anything has been published at all.
async function readDrops(who) {
  if (DROPS === '0x0000000000000000000000000000000000000000') return [];
  const file = await fetch(`${SITE}/drops.json`).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  const mine = file?.proofs?.[who] ?? [];
  const out = [];
  for (const row of mine) {
    const done = await call(DROPS, SEL.claimedBy + pad(who) + pad(row.asset)).catch(() => '0x0');
    const owed = BigInt(row.cumulative) - BigInt(done || '0x0');
    if (owed > 0n) out.push({ asset: row.asset, owed, decimals: row.asset.toLowerCase().includes('5fc5360d') ? 6 : 18 });
  }
  return out;
}

// --- drawing -----------------------------------------------------------------

const C = process.env.NO_COLOR ? new Proxy({}, { get: () => (s) => s }) : {
  dim: (s) => `\x1b[2m${s}\x1b[0m`,
  bold: (s) => `\x1b[1m${s}\x1b[0m`,
  amber: (s) => `\x1b[38;5;215m${s}\x1b[0m`,
  ember: (s) => `\x1b[38;5;202m${s}\x1b[0m`,
  green: (s) => `\x1b[38;5;78m${s}\x1b[0m`,
  gold: (s) => `\x1b[38;5;222m${s}\x1b[0m`,
};

const hashrate = (mp) => {
  const [unit, div] = mp >= 1e6 ? ['TH/s', 1e6] : mp >= 1e3 ? ['GH/s', 1e3] : ['MH/s', 1];
  return `${(mp / div).toFixed(2)} ${unit}`;
};

/// Condition drawn across the range a desk can move in, 35% to 100%. Drawn 0-100 it would still
/// look a third full at the floor and the warning would never land.
function energy(condition) {
  const span = Math.max(0, (condition - 0.35) / 0.65);
  const on = Math.round(span * 24);
  const ink = condition > 0.75 ? C.green : condition > 0.5 ? C.gold : C.ember;
  return `${ink('█'.repeat(on))}${C.dim('░'.repeat(24 - on))} ${(condition * 100).toFixed(1)}%`;
}

const row = (label, value) => `  ${C.dim(label.padEnd(16))}${value}`;

function draw(who, a, floor, drops, poolPerDay) {
  const card = CARDS[a.card] ?? CARDS[0];
  const share = floor.total ? a.power / floor.total : 0;
  const perDay = share * poolPerDay;
  const upkeep = card.power * 0.18 * card.wear;

  const lines = [
    '',
    `  ${C.amber('▚▚')} ${C.bold('NINE2FIVE')}  ${C.dim(who)}`,
    '',
    row('Agent', `${C.bold(a.nickname || '(unnamed)')}`),
    row('Desk', `${DESKS[a.level - 1] ?? '—'}  ${C.dim(`level ${a.level}`)}`),
    row('Paid in', C.dim(TIERS.slice(0, a.level).flat().join(', '))),
    row('Card', `${card.name}  ${C.dim(hashrate(card.power))}`),
    '',
    row('Energy', energy(a.condition)),
    row('Mining', `${hashrate(a.power)}  ${C.dim(`${(share * 100).toFixed(3)}% of the floor`)}`),
    row('Earning', `${C.green(`$${perDay.toFixed(4)}`)} ${C.dim('a day, in assets')}`),
    row('Upkeep', C.dim(`${upkeep.toFixed(1)} $925 a day`)),
    '',
  ];

  if (drops.length) {
    lines.push(`  ${C.gold('Waiting to be pulled')}`);
    for (const d of drops) {
      lines.push(row('', `${(Number(d.owed) / 10 ** d.decimals).toFixed(4)}  ${C.dim(d.asset)}`));
    }
    lines.push('');
  }

  lines.push(
    row('Floor', `${floor.taken} / ${floor.seats} desks  ${C.dim(hashrate(floor.total))}`),
    row('Epoch', `${floor.epoch}`),
    row('Burned', C.dim(`${floor.burned.toLocaleString('en-US')} $925, and none was ever minted`)),
    '',
    C.dim(`  refreshed ${new Date().toLocaleTimeString()} · every ${EVERY / 1000}s · ctrl-c to stop`),
    '',
  );
  process.stdout.write(`\x1b[2J\x1b[H${lines.join('\n')}\n`);
}

// --- go ----------------------------------------------------------------------

// Only when run directly. tools/check-drops.mjs imports decodeKey above to prove it still agrees
// with the encoder in the page, and importing must not start watching anything.
const RUN = process.argv[1] && import.meta.url === new URL(`file://${process.argv[1].replace(/\\/g, '/')}`).href;
if (!RUN) { /* imported for its helpers */ } else await main();

async function main() {
const who = decodeKey(process.argv[2]);
if (!who) {
  console.error('Usage: node watch.mjs n25_<your key>\n\nThe key is on your agent panel. It is your public address, never a private key.');
  process.exit(1);
}
if (OFFICE === '0x0000000000000000000000000000000000000000') {
  console.error('The office contract is not live yet, so there is nothing to watch.\nSet OFFICE=0x… once it is deployed.');
  process.exit(1);
}

// The pool pays a fixed slice of itself each day; the figure here is what the site publishes.
const poolPerDay = Number(process.env.N25_POOL_PER_DAY ?? 200 / 7);

async function tick() {
  const who = decodeKey(process.argv[2]);
  try {
    const [a, floor] = await Promise.all([readAgent(who), readFloor()]);
    if (!a.level) {
      process.stdout.write(`\x1b[2J\x1b[H\n  ${C.dim(who)}\n\n  No desk on the floor for this address.\n\n`);
      return;
    }
    draw(who, a, floor, await readDrops(who), poolPerDay);
  } catch (e) {
    process.stdout.write(`\n  ${C.ember('could not reach the chain')} ${C.dim(e.message)}\n`);
  }
}

await tick();
setInterval(tick, EVERY);
}
