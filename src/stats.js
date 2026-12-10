// The floor in numbers. Everything the office is doing, on one sheet: who is seated and on what,
// what has been paid out, what has been spent to earn it, and how far through its own schedule the
// protocol is.
//
// It reads the roster rather than any stored total, so nothing here can drift from what the office
// is actually showing. The one exception is the sink volume, which has to be a running count:
// spent $925 leaves no trace on the floor once it is spent.
//
// It is paper like every other panel in the app. Every accent is still taken from the object it
// describes - the card bars use each card's own LED colour out of CARDS, so the chart and the thing
// on the desk cannot drift apart - but a colour that is a light on a dark desk is not a colour that
// can be read on cream, so each one is turned into a pigment on the way in. See `pigment` below.
//
// It is built once and then moved. The first version rebuilt its whole body ten times a second, which
// is why nothing on it could ever animate - every bar, ring and figure was thrown away and drawn
// fresh before a transition had a frame to run in, and a hover lasted a tenth of a second. Now every
// element is made the first time the sheet opens and only its values change after that: figures glide
// to their new value, bars and rings ease to their new length, and the sheet plays its entrance
// every time it is opened.
import {
  stats, dropUsd, protocol, totalSpent, SINK_NAMES, hashrate, money, usd, compact, percent,
  TOKEN, POOL_PER_WEEK, POOL_STEADY_STATE, POOL_SOURCES, FEE_TO_POOL, SEATS, CARDS, CONDITION_FLOOR, agentCount, holdersAmong, stopped, STOP_NOTE,
  levelSlots, LEVEL_CAP,
} from './mining.js';
import { ADDRESS, readCreatorFees } from './chain.js';
import { SOURCE_NOTE } from './ui.js';
import { sfx } from './sfx.js';
import { present, dismiss, isOpen } from './motion.js';

const el = (html) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; };
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/// Every accent on this sheet goes through here. The source colours are lights - an LED on a card,
/// a glow on a tier chip - and a light laid on cream is a pastel nobody can read a figure in. This
/// keeps the hue, which is the part that carries the meaning, and drives the lightness down to
/// something ink can hold. Saturation is clamped rather than kept: left at its source value every
/// one of these lands on full chroma, and six fully saturated accents on cream is a paint chart,
/// not this app. The clamp only applies to colours that have some saturation to begin with, so the
/// Ledger's steel stays steel instead of turning blue.
function pigment(source, l = 41) {
  const n = typeof source === 'number' ? source : parseInt(source.slice(1), 16);
  const [r, g, b] = [16, 8, 0].map((s) => ((n >> s) & 255) / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  const h = !d ? 0
    : max === r ? ((g - b) / d + (g < b ? 6 : 0))
      : max === g ? (b - r) / d + 2
        : (r - g) / d + 4;
  let s = d ? d / (1 - Math.abs(max + min - 1)) : 0;
  if (s > 0.2) s = Math.min(0.72, Math.max(0.5, s));
  return `hsl(${Math.round(h * 60)} ${Math.round(s * 100)}% ${l}%)`;
}

/// A card's accent is its own LED. The Ledger has none - it is the cupboard card - so it gets steel.
const cardTint = (c) => pigment(c.led ?? 0x8b96a8);

// Tier accents run cool to warm as the ladder climbs, so the tier chart reads as a progression
// rather than five arbitrary colours.
const TIER_TINT = ['#4ef0a0', '#7ad6ff', '#a78bfa', '#ff9ad6', '#ffc96b'].map((c) => pigment(c));
/// One chip for each line of a level's ladder: a ticker the pool pays in a colour of its own, a
/// ticker that is waiting to be registered outlined and marked "soon", or a dash for an empty tier.
const chipsFor = (level) => levelSlots(level).map((s, i) => {
  const tint = `--c:${TIER_TINT[i % TIER_TINT.length]};--i:${i}`;
  if (s.state === 'live') return `<span class="st-chip is-real" style="${tint}">${s.label}</span>`;
  if (s.state === 'soon') return `<span class="st-chip is-soon" style="${tint}">${s.label} <i>soon</i></span>`;
  return `<span class="st-chip" style="--i:${i}">&mdash;</span>`;
}).join('');
/// Changes exactly when what the tiers pay does, which on the deployed office is the contract's call.
const ladderKey = () => levelSlots(LEVEL_CAP).map((s) => `${s.state}:${s.label}`).join('|');
const SINK_TINT = {
  refurbish: pigment('#ff6b35'), upgrade: pigment('#a78bfa'), card: pigment('#7ad6ff'),
};
const HERO_TINT = {
  network: pigment('#7ad6ff'), agents: pigment('#a78bfa'),
  paid: pigment('#2fbd77'), burn: pigment('#ff6b35'),
};
const STEEL = pigment('#8b96a8');
const GOLD = pigment('#ffc96b');

// --- icons ------------------------------------------------------------------
// One line each, currentColor, 20px. Drawn rather than imported: eight glyphs is not a font.
const I = (d, extra = '') => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}${extra}</svg>`;
const ICONS = {
  network: I('<path d="M3 12h3l2.5-7 3.5 14 3-9 2 2h4"/>'),
  agents: I('<circle cx="9" cy="8" r="3.2"/><path d="M3 20c0-3.3 2.7-5.5 6-5.5s6 2.2 6 5.5"/><path d="M16 5.5a3.2 3.2 0 010 5.6M18 20c0-2.6-1-4.4-2.6-5.3"/>'),
  paid: I('<circle cx="12" cy="12" r="8.5"/><path d="M12 7v10M14.8 9.4C14.2 8.5 13.2 8 12 8c-1.6 0-2.7.8-2.7 2s1.1 1.8 2.7 2 2.7.8 2.7 2-1.1 2-2.7 2c-1.2 0-2.2-.5-2.8-1.4"/>'),
  burn: I('<path d="M12 3c.6 3.2 2.4 4.3 3.8 6A7 7 0 1 1 6.6 17 7.6 7.6 0 0 0 9 11c1.6 1 2.2 2.1 2.2 2.1S9.9 9.2 12 3z"/>'),
  card: I('<rect x="2.5" y="7" width="19" height="10" rx="2"/><circle cx="8" cy="12" r="2.4"/><circle cx="15" cy="12" r="2.4"/><path d="M5 17v3"/>'),
  tier: I('<path d="M12 3l9 5-9 5-9-5 9-5z"/><path d="M3 13l9 5 9-5M3 17.5l9 5 9-5"/>'),
  sink: I('<path d="M4 6h16M9 6V4h6v2M6.5 6l1 14h9l1-14"/><path d="M10.5 10v6M13.5 10v6"/>'),
  pool: I('<path d="M3 8.5l9-4.5 9 4.5-9 4.5-9-4.5z"/><path d="M3 13l9 4.5 9-4.5"/><circle cx="12" cy="8.5" r="1.6"/>'),
  condition: I('<path d="M12 3l7.5 3.4v5.1c0 4.4-3.1 8.1-7.5 9.5-4.4-1.4-7.5-5.1-7.5-9.5V6.4L12 3z"/><path d="M9 12l2.2 2.2L15.5 10"/>'),
  epoch: I('<circle cx="12" cy="12" r="8.5"/><path d="M12 7.2V12l3 1.8"/>'),
};

// --- the market -----------------------------------------------------------------
// The one part of this sheet that is real before the contracts are: what $925 actually traded.
// DexScreener indexes Elysium, so this is one request from the browser rather than a walk over swap
// logs on an RPC every user of the network shares. Every pool the token trades in is added up; the
// price is the deepest pool's, since that is the one a buyer would actually get.
const MARKET_URL = `https://api.dexscreener.com/latest/dex/tokens/${ADDRESS.token}`;
async function readMarket() {
  const { pairs } = await (await fetch(MARKET_URL)).json();
  const ours = (pairs ?? []).filter((p) => p.chainId === 'elysium');
  if (!ours.length) return null;
  const sum = (f) => ours.reduce((s, p) => s + (Number(f(p)) || 0), 0);
  const top = ours.reduce((a, b) => ((b.liquidity?.usd ?? 0) > (a.liquidity?.usd ?? 0) ? b : a));
  return {
    volume: sum((p) => p.volume?.h24), buys: sum((p) => p.txns?.h24?.buys), sells: sum((p) => p.txns?.h24?.sells),
    liquidity: sum((p) => p.liquidity?.usd), price: Number(top.priceUsd) || 0, change: Number(top.priceChange?.h24) || 0,
    url: top.url,
    // The deepest pool quotes $925 in HYPE, so its two prices of the same token give HYPE in dollars.
    hypeUsd: top.quoteToken?.symbol === 'HYPE' && Number(top.priceNative) > 0 ? Number(top.priceUsd) / Number(top.priceNative) : 0,
  };
}
// A token price has more leading zeros than any fixed number of decimals allows for.
const price = (v) => `$${v.toLocaleString('en-US', { maximumSignificantDigits: 3 })}`;

// --- moving figures -----------------------------------------------------------
/// A number that glides to its new value instead of jumping to it. A new target arriving mid-glide
/// takes over from wherever the figure has got to, so ten updates a second read as one smooth run
/// rather than ten small jolts. `format` is the sheet's own formatter, applied every frame.
function figure(node, format) {
  let shown = 0;
  let target = 0;
  let from = 0;
  let start = 0;
  let raf = 0;
  const DUR = 650;
  const frame = (now) => {
    const k = Math.min(1, (now - start) / DUR);
    shown = from + (target - from) * (1 - (1 - k) ** 3);
    node.textContent = format(shown);
    raf = k < 1 ? requestAnimationFrame(frame) : 0;
  };
  return {
    set(v, now = false) {
      if (now || calm()) { cancelAnimationFrame(raf); raf = 0; shown = target = v; node.textContent = format(v); return; }
      if (v === target) return;
      from = shown;
      target = v;
      start = performance.now();
      if (!raf) raf = requestAnimationFrame(frame);
    },
  };
}

/// A sparkline of the last few dozen samples, drawn into a fixed 100×30 box. Scaled to its own range,
/// with a floor on that range of a few tenths of a percent: enough that the network's slow wear and
/// the pool's slow climb show as the motion they are, not so little that rounding noise in the last
/// decimal draws as a cliff. It has no axis; it says which way, not how much.
function sparkPath(values) {
  if (values.length < 2) return { line: 'M0 22 L100 22', area: 'M0 22 L100 22 L100 30 L0 30 Z', y: 22 };
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const span = Math.max(hi - lo, Math.abs(hi) * .004, 1e-9);
  const pts = values.map((v, i) => [(i / (values.length - 1)) * 100, 26 - ((v - lo) / span) * 20]);
  const line = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join(' ');
  return { line, area: `${line} L100 30 L0 30 Z`, y: pts.at(-1)[1] };
}

// --- markup -------------------------------------------------------------------
const R = 46;
const CIRC = 2 * Math.PI * R;

const ring = (cls, tint, label) => `
  <div class="st-ringbox st-anim" data-tip="">
    <svg class="st-ring ${cls}" viewBox="0 0 120 120" role="img" aria-label="${label}">
      <circle class="st-ring__track" cx="60" cy="60" r="${R}" />
      <circle class="st-ring__arc" cx="60" cy="60" r="${R}" stroke="${tint}"
        stroke-dasharray="${CIRC.toFixed(1)}" stroke-dashoffset="${CIRC.toFixed(1)}" transform="rotate(-90 60 60)" />
      <text class="st-ring__v" x="60" y="58" text-anchor="middle">0</text>
      <text class="st-ring__u" x="60" y="76" text-anchor="middle">${label}</text>
    </svg>
  </div>`;

const hero = (key, label, note, tint) => `
  <div class="st-hero st-anim" style="--tint:${tint}" data-key="${key}">
    <span class="st-hero__ico">${ICONS[key === 'burned' ? 'burn' : key]}</span>
    <span class="st-hero__label">${label}</span>
    <b class="st-hero__v"><span class="st-hero__n">0</span><small class="st-of"></small></b>
    <small class="st-hero__note">${note}</small>
    <svg class="st-spark" viewBox="0 0 100 30" preserveAspectRatio="none" aria-hidden="true">
      <path class="st-spark__area" d="" fill="${tint}" />
      <path class="st-spark__line" d="" stroke="${tint}" />
    </svg>
    <i class="st-spark__dot" style="background:${tint}"></i>
  </div>`;

const head = (icon, title, note = '') =>
  `<h4><span class="st-h4__ico">${icon}</span>${title}${note ? `<em>${note}</em>` : ''}</h4>`;

const MARKUP = `
<div class="sheet statsheet" hidden>
  <div class="sheet__box statsheet__box">
    <button class="sheet__close stats__close" type="button" aria-label="Close">&times;</button>
    <header class="statsheet__head">
      <div>
        <h2>The floor, in numbers</h2>
        <p class="statsheet__sub">Everything the office is doing, read off the floor rather than stored.</p>
      </div>
      <span class="st-live"><i></i>Live</span>
    </header>
    <div class="statsheet__body">
      <div class="st-heroes">
        ${hero('network', 'Network', 'every desk, worn as it stands', HERO_TINT.network)}
        ${hero('agents', 'Agents', '', HERO_TINT.agents)}
        ${hero('paid', 'Paid to date', 'in real assets, not in tokens', HERO_TINT.paid)}
        ${hero('burned', 'Supply burned', 'and none was ever minted', HERO_TINT.burn)}
      </div>

      <div class="st-split">
        <section class="st-panel st-anim">
          ${head(ICONS.card, 'Mining power, by card', 'each card&rsquo;s share of the floor')}
          <div class="st-list st-cardlist"></div>
        </section>
        <section class="st-panel st-anim">
          ${head(ICONS.condition, 'The floor')}
          <div class="st-rings">
            ${ring('st-ring--seats', HERO_TINT.agents, 'seats taken')}
            ${ring('st-ring--cond', HERO_TINT.paid, 'condition')}
          </div>
          <div class="st-ringnote">
            <p><b style="color:${HERO_TINT.agents}">Seats</b> fill once and free only when a holder sells below the threshold.</p>
            <p><b style="color:${HERO_TINT.paid}">Condition</b> falls from the moment a desk is refurbished and stops at
              ${percent(CONDITION_FLOOR)}. Anything below 100% is output nobody is paid.</p>
            <p class="st-epoch">${ICONS.epoch}<span class="st-epoch__t"></span></p>
          </div>
        </section>
      </div>

      <div class="st-split">
        <section class="st-panel st-anim">
          ${head(ICONS.tier, 'Desks, by tier', 'and what each one may be paid in')}
          <div class="st-list st-tiers"></div>
        </section>
        <section class="st-panel st-anim">
          ${head(ICONS.sink, 'Volume through the sinks', 'every token of it destroyed')}
          <div class="st-sinks"><div class="st-cols"></div><p class="st-sinktotal"></p></div>
        </section>
      </div>

      <section class="st-panel st-panel--pool st-anim">
        ${head(ICONS.pool, 'The reward pool', 'refilled by hand, drawn at a fixed share a day')}
        <div class="st-pool">
          ${ring('st-ring--pool', GOLD, 'on hand')}
          <div class="st-poolside">
            <div class="st-poolgrid"></div>
            <div class="st-poolbar" data-tip="">
              <div class="st-poolbar__track"><i></i><b></b></div>
              <div class="st-poolbar__ends"><span>$0</span><span class="st-poolbar__goal"></span></div>
            </div>
          </div>
        </div>
      </section>

      <section class="st-panel st-panel--market st-anim">
        ${head(ICONS.network, `The $${TOKEN} market`, 'live from DexScreener, the last 24 hours')}
        <div class="st-marketgrid"></div>
        <a class="st-marketlink" target="_blank" rel="noopener" hidden>Open the chart &#8599;</a>
      </section>

      <footer class="st-foot st-anim">
        <p class="st-note"></p>
        <p class="card__note st-source"></p>
      </footer>
    </div>
    <div class="st-tip" role="tooltip" hidden></div>
  </div>
</div>`;

export function createStats() {
  const wrap = el(MARKUP);
  document.body.appendChild(wrap);
  const $ = (s) => wrap.querySelector(s);
  const box = $('.statsheet__box');
  const body = $('.statsheet__body');

  let roster = [];
  let holderOnFloor = 0;       // how many of the floor's chairs a holder is sitting in
  let elapsed = 0;
  let built = false;
  let fresh = true;       // the next draw is the first since opening: run the entrance

  // --- what the hero tiles have been doing --------------------------------------------------
  // Sampled once a second whether the sheet is open or not, so a sparkline has a history the
  // moment it is first seen rather than starting flat.
  const HISTORY = 48;
  const history = { network: [], agents: [], paid: [], burned: [] };
  let sampledAt = -1;

  // --- the parts that move -------------------------------------------------------------------
  const heroFig = {};
  const rowsOf = { cards: [], tiers: [] };
  let laddered = ladderKey();   // the ladder the tier chips were last drawn for
  const cols = [];
  const rings = {};
  const minis = {};

  function build(s) {
    // Figures on the four tiles.
    const fmt = { network: hashrate, agents: (v) => String(Math.round(v)), paid: usd, burned: (v) => compact(v) };
    for (const key of Object.keys(fmt)) {
      const tile = $(`.st-hero[data-key="${key}"]`);
      heroFig[key] = { fig: figure(tile.querySelector('.st-hero__n'), fmt[key]), tile };
    }
    $('.st-hero[data-key="agents"] .st-of').textContent = `/ ${s.seats}`;
    $('.st-hero[data-key="burned"] .st-of').textContent = `$${TOKEN}`;

    // One row per card. Share of the floor's power, not of the headcount: one Arbiter desk is worth
    // two Ledgers, and a count alone would hide exactly that.
    const cardList = $('.st-cardlist');
    s.byCard.forEach((c, i) => {
      const spec = CARDS[i];
      const tint = cardTint(spec);
      const row = el(`
        <div class="st-bar st-anim" style="--tint:${tint}">
          <img class="st-gpu" src="/gpu/${spec.id}.png" alt="" loading="lazy" decoding="async" />
          <div class="st-bar__text"><span>${c.name} <em class="st-bar__count"></em></span><b>0</b></div>
          <div class="st-bar__track"><i style="width:0%;background:${tint}"></i></div>
          <div class="st-bar__pct" style="color:${tint}">0%</div>
        </div>`);
      cardList.append(row);
      rowsOf.cards.push({
        row, count: row.querySelector('.st-bar__count'), bar: row.querySelector('.st-bar__track i'),
        val: figure(row.querySelector('.st-bar__text b'), hashrate),
        pct: figure(row.querySelector('.st-bar__pct'), (v) => percent(v)),
      });
    });

    // The ladder: each level holds one more asset than the last, and shows it, so a level that
    // unlocks nothing yet is visible as an empty slot.
    const tierList = $('.st-tiers');
    s.byTier.forEach((t, k) => {
      const tint = TIER_TINT[t.level - 1];
      const row = el(`
        <div class="st-bar st-anim" style="--tint:${tint}">
          <div class="st-bar__chips">${chipsFor(t.level)}</div>
          <div class="st-bar__text"><span>L${t.level} &middot; ${t.name}</span><b>0 desks</b></div>
          <div class="st-bar__track"><i style="width:0%;background:${tint}"></i></div>
          <div class="st-bar__pct" style="color:${tint}">0%</div>
        </div>`);
      tierList.append(row);
      rowsOf.tiers.push({
        row, bar: row.querySelector('.st-bar__track i'),
        val: figure(row.querySelector('.st-bar__text b'), (v) => `${Math.round(v)} desk${Math.round(v) === 1 ? '' : 's'}`),
        pct: figure(row.querySelector('.st-bar__pct'), (v) => percent(v)),
      });
      row.dataset.k = k;
    });

    // The sinks: three columns that only mean anything against each other.
    const colBox = $('.st-cols');
    for (const kind of Object.keys(protocol.spent)) {
      const tint = SINK_TINT[kind] ?? STEEL;
      const col = el(`
        <div class="st-col st-anim" style="--tint:${tint}">
          <b style="color:${tint}">0</b>
          <div class="st-col__bar"><i style="height:0%;background:${tint}"></i></div>
          <span>${SINK_NAMES[kind] ?? kind}</span>
        </div>`);
      colBox.append(col);
      cols.push({ kind, col, bar: col.querySelector('i'), fig: figure(col.querySelector('b'), (v) => compact(v)) });
    }
    $('.st-sinktotal').innerHTML = '<b class="st-sinktotal__n">0</b> $' + TOKEN + ' all time, every token of it destroyed';
    minis.sinkTotal = figure($('.st-sinktotal__n'), (v) => compact(v));

    for (const [key, cls] of [['seats', '.st-ring--seats'], ['cond', '.st-ring--cond'], ['pool', '.st-ring--pool']]) {
      const svg = $(cls);
      rings[key] = { box: svg.parentElement, arc: svg.querySelector('.st-ring__arc'), label: svg.querySelector('.st-ring__v') };
    }
    rings.seats.fig = figure(rings.seats.label, (v) => String(Math.round(v)));
    rings.cond.fig = figure(rings.cond.label, (v) => percent(v));
    rings.pool.fig = figure(rings.pool.label, (v) => usd(v).replace('.00', ''));

    // The pool's figures. Figures, not bars: most of them are not a share of anything, and a
    // track drawn for them would sit at 100% every time it was looked at. The first two are where
    // what is on hand came from.
    const mini = (key, label, note, tint) => `
      <div class="st-mini st-anim"><span>${label}</span><b style="color:${tint}" data-mini="${key}">0</b><small data-note="${key}">${note}</small></div>`;
    const share = (n) => `${Math.round(n * 100)}%`;
    // On the sample floor the two sources are a split of the sample pool. Once the office is
    // deployed they are what they really are: the dev has topped nothing up yet, and the fees are
    // what the token has earned on Montra, filled in when Montra's contracts have been read.
    $('.st-poolgrid').innerHTML = [
      mini('dev', 'Dev pool', protocol.live ? 'nothing topped up yet' : `${share(POOL_SOURCES.dev)} of the pool, the dev&rsquo;s top-up`, HERO_TINT.agents),
      mini('fees', 'Fees pool', protocol.live ? 'reading Montra&hellip;' : `${share(POOL_SOURCES.fees)} of the pool, ${share(FEE_TO_POOL)} of every trading fee`, HERO_TINT.burn),
      // The weekly top-up is the plan, and on the deployed office it has not started: the two
      // figures that follow from it are marked as the plan there rather than stated as fact.
      mini('settles', 'Settles at', stopped() ? 'the plan, before mining stopped' : protocol.live ? `at the planned ${usd(POOL_PER_WEEK).replace('.00', '')} a week` : 'where in and out balance', GOLD),
      mini('topped', 'Topped up', stopped() ? 'in all, before mining stopped' : protocol.live ? `so far; ${usd(POOL_PER_WEEK).replace('.00', '')} a week is the plan` : 'a week, by hand', HERO_TINT.paid),
      mini('owed', 'Owed right now', 'earned, not yet pulled', HERO_TINT.agents),
      mini('daily', 'Pays every day', 'at the settled level', HERO_TINT.network),
    ].join('');
    minis.settles = figure($('[data-mini="settles"]'), (v) => usd(v).replace('.00', ''));
    minis.topped = figure($('[data-mini="topped"]'), (v) => usd(v).replace('.00', ''));
    minis.owed = figure($('[data-mini="owed"]'), usd);
    minis.daily = figure($('[data-mini="daily"]'), usd);
    minis.dev = figure($('[data-mini="dev"]'), usd);
    // In dollars once HYPE has a price to convert at, and in HYPE - which is what it is held in -
    // until then.
    minis.fees = figure($('[data-mini="fees"]'), (v) => (protocol.live && !feesInUsd ? `${v.toFixed(3)} HYPE` : usd(v)));
    $('.st-poolbar__goal').textContent = usd(POOL_STEADY_STATE).replace('.00', '');

    $('.st-marketgrid').innerHTML = [
      mini('volume', 'Volume', 'reading the market&hellip;', HERO_TINT.network),
      mini('trades', 'Trades', '', HERO_TINT.agents),
      mini('price', 'Price', '', HERO_TINT.paid),
      mini('liquidity', 'Liquidity', 'across every pool', GOLD),
    ].join('');
    minis.volume = figure($('[data-mini="volume"]'), usd);
    minis.trades = figure($('[data-mini="trades"]'), (v) => money(Math.round(v)));
    minis.price = figure($('[data-mini="price"]'), price);
    minis.liquidity = figure($('[data-mini="liquidity"]'), usd);

    // Stagger order for the entrance: reading order, top to bottom.
    body.querySelectorAll('.st-anim').forEach((n, i) => n.style.setProperty('--i', i));
    built = true;
  }

  // --- the entrance ------------------------------------------------------------------------
  // Everything starts from nothing each time the sheet opens - zero on every figure, every bar and
  // ring empty - and then grows to where the floor actually is, in reading order. Played each time,
  // not once, because each opening is a fresh look at a floor that has moved since.
  function zero() {
    Object.values(heroFig).forEach(({ fig }) => fig.set(0, true));
    for (const r of [...rowsOf.cards, ...rowsOf.tiers]) { r.bar.style.width = '0%'; r.val.set(0, true); r.pct.set(0, true); }
    cols.forEach((c) => { c.bar.style.height = '0%'; c.fig.set(0, true); });
    Object.values(rings).forEach((r) => { r.arc.style.strokeDashoffset = CIRC; r.fig.set(0, true); });
    Object.values(minis).forEach((m) => m.set(0, true));
    $('.st-poolbar__track i').style.width = '0%';
    wrap.classList.remove('is-shown');
  }

  // --- tooltips --------------------------------------------------------------------------
  // Anything carrying data-tip shows its exact figure at the pointer: the bars round, the tooltip
  // does not. One element for the whole sheet, moved rather than recreated.
  const tip = $('.st-tip');
  const tipFor = new WeakMap();
  box.addEventListener('pointermove', (e) => {
    const target = e.target.closest('[data-tip]');
    const text = target && (tipFor.get(target) ?? target.dataset.tip);
    if (!text) { tip.hidden = true; return; }
    tip.textContent = text;
    tip.hidden = false;
    const r = box.getBoundingClientRect();
    const x = Math.min(e.clientX - r.left + 14, r.width - tip.offsetWidth - 10);
    tip.style.transform = `translate(${x}px, ${e.clientY - r.top + 16}px)`;
  });
  box.addEventListener('pointerleave', () => { tip.hidden = true; });

  // --- drawing ---------------------------------------------------------------------------
  /// How many seats are taken. On the sample floor that is everyone on it. Once the office is
  /// deployed it is the contract's count: the house agents sit on the floor and hold no seat.
  /// The tile above the ring counts agents instead, the same figure the header shows.
  const seatedOf = (s) => (protocol.live ? protocol.seatsTaken : s.agents);
  const agentsOf = (s) => agentCount(s.agents, holderOnFloor);

  function sample(s) {
    const second = Math.floor(elapsed);
    // Nothing until the floor has people on it: a sample taken before the roster arrives is a zero,
    // and every sparkline then opens on a cliff that never happened.
    if (second === sampledAt || !s.agents) return;
    sampledAt = second;
    const now = { network: s.network, agents: agentsOf(s), paid: s.claimed, burned: protocol.burned };
    for (const k of Object.keys(history)) {
      history[k].push(now[k]);
      if (history[k].length > HISTORY) history[k].shift();
    }
  }

  // --- the market ------------------------------------------------------------------------------
  // Read when the sheet opens and once a minute while it stays open; never while it is shut.
  let market = null;
  let marketAt = -Infinity;
  let fees = null;            // the creator fee $925 has earned on Montra, in HYPE; live office only
  let feesInUsd = false;
  async function refreshMarket() {
    if (performance.now() - marketAt < 60_000) return;
    marketAt = performance.now();
    if (protocol.live) {
      fees = await readCreatorFees().catch(() => null);
      const hype = (n) => n.toFixed(2);
      $('[data-note="fees"]').textContent = !fees ? 'Montra could not be read just now'
        : fees.collected === null ? `${hype(fees.waiting)} HYPE waiting on Montra`
          : `${hype(fees.earned)} HYPE in creator fees on Montra: ${hype(fees.collected)} claimed, ${hype(fees.waiting)} waiting`;
    }
    try { market = await readMarket(); } catch { market = null; }
    $('[data-note="volume"]').textContent = market ? 'traded in the last 24 hours' : 'the market could not be read just now';
    if (!market) return;
    $('[data-note="trades"]').textContent = `${money(market.buys)} buys, ${money(market.sells)} sells`;
    $('[data-note="price"]').textContent = `${market.change >= 0 ? '+' : ''}${market.change.toFixed(1)}% in 24 hours`;
    // The address comes from someone else's API, so it is only followed where it is expected to lead.
    if (/^https:\/\/dexscreener\.com\//.test(market.url ?? '')) Object.assign($('.st-marketlink'), { href: market.url, hidden: false });
  }

  function draw() {
    const s = stats(roster.map((a) => a.profile).filter(Boolean), elapsed);
    sample(s);
    if (wrap.hidden) return;
    if (!built) build(s);
    refreshMarket();
    if (fresh) {
      fresh = false;
      zero();
      // Two frames: one to commit the zeroes, one to let the transitions see them change.
      requestAnimationFrame(() => requestAnimationFrame(() => { wrap.classList.add('is-shown'); paint(s); }));
      return;
    }
    paint(s);
  }

  function paint(s) {
    heroFig.network.fig.set(s.network);
    heroFig.agents.fig.set(agentsOf(s));
    heroFig.paid.fig.set(s.claimed);
    heroFig.burned.fig.set(protocol.burned);
    $('.st-hero[data-key="agents"] .st-hero__note').textContent = `${percent(agentsOf(s) / SEATS)} of the floor`;
    for (const [key, { tile }] of Object.entries(heroFig)) {
      const { line, area, y } = sparkPath(history[key]);
      tile.querySelector('.st-spark__line').setAttribute('d', line);
      tile.querySelector('.st-spark__area').setAttribute('d', area);
      tile.style.setProperty('--dot', `${(y / 30 * 100).toFixed(1)}%`);
    }

    s.byCard.forEach((c, i) => {
      const r = rowsOf.cards[i];
      const share = s.network ? c.power / s.network : 0;
      r.count.textContent = `${c.count} desk${c.count === 1 ? '' : 's'}`;
      r.val.set(c.power);
      r.pct.set(share);
      r.bar.style.width = `${(share * 100).toFixed(2)}%`;
      tipFor.set(r.row, `${c.name}: ${c.count} desks, ${hashrate(c.power)} — ${percent(share)} of all mining power`);
      r.row.dataset.tip = '1';
    });

    s.byTier.forEach((t, i) => {
      const r = rowsOf.tiers[i];
      const share = s.agents ? t.count / s.agents : 0;
      r.val.set(t.count);
      r.pct.set(share);
      r.bar.style.width = `${(share * 100).toFixed(2)}%`;
      // The chips are drawn when the sheet is built, which on the deployed office is before the
      // chain has said what each tier pays - so they are redrawn whenever that answer changes.
      if (laddered !== ladderKey()) r.row.querySelector('.st-bar__chips').innerHTML = chipsFor(t.level);
      const slots = levelSlots(t.level);
      const pays = slots.filter((x) => x.state === 'live').map((x) => x.label);
      const soon = slots.filter((x) => x.state === 'soon').map((x) => x.label);
      tipFor.set(r.row, `Level ${t.level}, ${t.name}: ${t.count} of ${s.agents} desks — paid in ${pays.join(', ')}`
        + (soon.length ? `; ${soon.join(', ')} coming soon` : ''));
      r.row.dataset.tip = '1';
    });
    laddered = ladderKey();

    const top = Math.max(...cols.map((c) => protocol.spent[c.kind] ?? 0), 1);
    for (const c of cols) {
      const v = protocol.spent[c.kind] ?? 0;
      c.fig.set(v);
      c.bar.style.height = `${Math.max(3, (v / top) * 100).toFixed(1)}%`;
      tipFor.set(c.col, `${SINK_NAMES[c.kind] ?? c.kind}: ${money(Math.round(v))} $${TOKEN} burned`);
      c.col.dataset.tip = '1';
    }
    minis.sinkTotal.set(totalSpent());

    const seat = seatedOf(s) / SEATS;
    rings.seats.arc.style.strokeDashoffset = CIRC * (1 - seat);
    rings.seats.fig.set(seatedOf(s));
    tipFor.set(rings.seats.box, `${seatedOf(s)} of ${s.seats} seats taken — ${percent(seat)}`);
    rings.seats.box.dataset.tip = '1';
    const cond = s.agents ? s.condition : 0;
    rings.cond.arc.style.strokeDashoffset = CIRC * (1 - cond);
    rings.cond.fig.set(cond);
    tipFor.set(rings.cond.box, `Average condition across the floor: ${percent(cond)} (it never falls below ${percent(CONDITION_FLOOR)})`);
    rings.cond.box.dataset.tip = '1';

    // The pool is drawn at a fixed share a day and refilled at a fixed rate, so it does not run
    // out - it settles. Saying where it settles is more use than any balance on any one day.
    const full = Math.min(1, protocol.stockPool / POOL_STEADY_STATE);
    rings.pool.arc.style.strokeDashoffset = CIRC * (1 - full);
    rings.pool.fig.set(protocol.stockPool);
    tipFor.set(rings.pool.box, `${usd(protocol.stockPool)} in the pool — ${percent(full)} of the way to ${usd(POOL_STEADY_STATE)}`);
    rings.pool.box.dataset.tip = '1';
    if (protocol.live) {
      // Where the pool's money comes from. The dev's figure is what has actually been paid into the
      // pool contract; the fees are what Montra holds and are not in the pool until they are sent.
      // ponytail: every top-up so far is the dev's, so "paid in" and "the dev's" are one number. The
      // buckets are keyed by asset, not by payer - once Montra's fees are sent in as well, tell the
      // two apart by the funder address on StockDrop's Funded events.
      const { buckets, toppedUsd } = protocol.pool;
      const held = buckets.filter((b) => b.amount > 0).map((b) => `${b.amount.toFixed(b.price === 1 ? 2 : 3)} ${b.symbol}`);
      minis.dev.set(toppedUsd);
      $('[data-note="dev"]').textContent = held.length ? `${held.join(', ')} in the pool now` : 'nothing topped up yet';
      feesInUsd = Boolean(market?.hypeUsd);
      minis.fees.set((fees?.earned ?? 0) * (feesInUsd ? market.hypeUsd : 1));
    } else {
      minis.dev.set(protocol.stockPool * POOL_SOURCES.dev);
      minis.fees.set(protocol.stockPool * POOL_SOURCES.fees);
    }
    minis.settles.set(POOL_STEADY_STATE);
    minis.topped.set(protocol.live ? protocol.pool.toppedUsd : POOL_PER_WEEK);
    minis.owed.set(s.unclaimed);
    minis.daily.set(dropUsd());
    $('.st-poolbar__track i').style.width = `${(full * 100).toFixed(2)}%`;
    $('.st-poolbar__track b').style.left = `${(full * 100).toFixed(2)}%`;
    tipFor.set($('.st-poolbar'), `${percent(full)} of the way to where the pool settles`);

    if (market) {
      minis.volume.set(market.volume);
      minis.trades.set(market.buys + market.sells);
      minis.price.set(market.price);
      minis.liquidity.set(market.liquidity);
    }

    $('.st-epoch__t').textContent = `Epoch ${money(Math.floor(protocol.epoch))} · one a day since launch`;
    $('.st-note').textContent = stopped()
      ? `${STOP_NOTE} The pool goes on holding what desks were promised and have not pulled yet.`
      : `The office emits nothing. It holds no reward and cannot mint: `
      + `agents are paid out of this pool, and every $${TOKEN} spent on a desk is burned. `
      + (protocol.live
        ? `It holds ${usd(protocol.stockPool)} today. `
          + (protocol.pool.toppedUsd > 0
            ? `The dev pool is what the dev has paid in: ${protocol.pool.buckets.filter((b) => b.amount > 0)
              .map((b) => `${b.symbol} (${b.tier <= 1 ? 'every desk' : `level ${b.tier} and up`})`).join(', ')}. `
            : `The dev pool is empty for now. `)
          + `The fees pool is what `
          + `$${TOKEN} has earned in creator fees on Montra, read from Montra's own contracts; it reaches the `
          + `pool when it is sent there. At the planned ${usd(POOL_PER_WEEK)} a week the pool would settle around `
          + `${usd(POOL_STEADY_STATE)}.`
        : `At ${usd(POOL_PER_WEEK)} a week the pool settles around ${usd(POOL_STEADY_STATE)} `
          + `and pays ${usd(dropUsd())} a day indefinitely. `
          + `For now half of what goes in is the dev's top-up and half is the pool's cut of the trading fee.`);
    $('.st-source').textContent = SOURCE_NOTE();
  }

  // --- open and close ----------------------------------------------------------------------
  let trigger = null;
  const close = () => {
    if (!isOpen(wrap)) return;
    sfx('close');
    tip.hidden = true;
    dismiss(wrap);
  };
  $('.stats__close').addEventListener('click', close);
  wrap.addEventListener('click', (e) => { if (e.target === wrap) close(); });   // the backdrop
  addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });

  function open(from) {
    trigger = from ?? trigger;
    fresh = true;
    // Built before it is shown, so the box the entrance measures is the box that lands.
    if (!built) build(stats(roster.map((a) => a.profile).filter(Boolean), elapsed));
    present(wrap, { from: trigger, box });
    body.scrollTop = 0;
    sfx('open');
    draw();
  }

  return {
    setAgents(agents) { roster = agents; holderOnFloor = holdersAmong(agents); },
    toggle(from) { if (isOpen(wrap)) close(); else open(from); return isOpen(wrap); },
    close,
    tick(seconds) { elapsed = seconds; draw(); },
    get isOpen() { return isOpen(wrap); },
  };
}
