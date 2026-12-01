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
import {
  stats, dropUsd, protocol, totalSpent, SINK_NAMES, hashrate, money, usd, compact, percent,
  TOKEN, POOL_PER_WEEK, POOL_STEADY_STATE, SEATS, CARDS, TIER_ASSETS, CONDITION_FLOOR,
} from './mining.js';
import { SOURCE_NOTE } from './ui.js';
import { sfx } from './sfx.js';

const el = (html) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; };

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

// --- chart primitives -------------------------------------------------------
// Hand-written SVG. There is no chart library in this project and these are three shapes; adding
// one to draw a ring and some rectangles would be the heaviest dependency in the app.

/// A progress ring. `value` is 0..1, and the gap at the end keeps the cap off its own tail.
function ring(value, tint, centre, under) {
  const R = 42;
  const C = 2 * Math.PI * R;
  const on = Math.max(0, Math.min(1, value)) * C;
  return `<svg class="st-ring" viewBox="0 0 110 110" role="img" aria-label="${percent(value)}">
    <circle cx="55" cy="55" r="${R}" fill="none" stroke="rgba(20,20,20,.09)" stroke-width="11" />
    <circle cx="55" cy="55" r="${R}" fill="none" stroke="${tint}" stroke-width="11" stroke-linecap="round"
      stroke-dasharray="${on.toFixed(1)} ${(C - on).toFixed(1)}" transform="rotate(-90 55 55)" />
    <text class="st-ring__v" x="55" y="52" text-anchor="middle">${centre}</text>
    <text class="st-ring__u" x="55" y="68" text-anchor="middle">${under}</text>
  </svg>`;
}

/// One row of a horizontal bar chart: a label, a track, and the figure at the end.
const barRow = (label, value, share, tint, lead = '') => `
  <div class="st-bar">
    ${lead}
    <div class="st-bar__text"><span>${label}</span><b>${value}</b></div>
    <div class="st-bar__track"><i style="width:${(share * 100).toFixed(1)}%;background:${tint}"></i></div>
    <div class="st-bar__pct" style="color:${tint}">${percent(share)}</div>
  </div>`;

/// A column chart. Values are drawn against the largest of them, so a small series still fills
/// the box rather than hugging the floor of it.
function columns(items) {
  const top = Math.max(...items.map((i) => i.value), 1);
  return `<div class="st-cols">${items.map((i) => `
    <div class="st-col">
      <b style="color:${i.tint}">${i.figure}</b>
      <div class="st-col__bar"><i style="height:${Math.max(4, i.value / top * 100).toFixed(1)}%;background:${i.tint}"></i></div>
      <span>${i.label}</span>
    </div>`).join('')}</div>`;
}

/// The hero tiles across the top. Big figure, its own colour, an icon that is not decoration -
/// it is how the eye finds the tile again on the second visit.
const hero = (icon, label, value, note, tint) => `
  <div class="st-hero" style="--tint:${tint}">
    <span class="st-hero__ico">${icon}</span>
    <span class="st-hero__label">${label}</span>
    <b class="st-hero__v">${value}</b>
    <small>${note}</small>
  </div>`;

const head = (icon, title, note = '') =>
  `<h4><span class="st-h4__ico">${icon}</span>${title}${note ? `<em>${note}</em>` : ''}</h4>`;

const MARKUP = `
<div class="sheet statsheet" hidden>
  <div class="sheet__box statsheet__box">
    <button class="sheet__close stats__close" type="button" aria-label="Close">&times;</button>
    <header class="statsheet__head">
      <h2>The floor, in numbers</h2>
      <p class="statsheet__sub">Everything the office is doing, read off the floor rather than stored.</p>
    </header>
    <div class="statsheet__body">
      <div class="st-heroes"></div>

      <div class="st-split st-split--3">
        <section class="st-panel st-panel--cards">
          ${head(ICONS.card, 'Mining power, by card', 'each card&rsquo;s share of the floor')}
          <div class="st-cardlist"></div>
        </section>
        <section class="st-panel st-panel--floor">
          ${head(ICONS.condition, 'The floor')}
          <div class="st-rings"></div>
        </section>
        <section class="st-panel st-panel--pool">
          ${head(ICONS.pool, 'The reward pool')}
          <div class="st-pool"></div>
        </section>
      </div>

      <div class="st-split">
        <section class="st-panel">
          ${head(ICONS.tier, 'Desks, by tier', 'and what each one may be paid in')}
          <div class="st-tiers"></div>
        </section>
        <section class="st-panel">
          ${head(ICONS.sink, 'Volume through the sinks', 'every token of it destroyed')}
          <div class="st-sinks"></div>
        </section>
      </div>

      <footer class="st-foot">
        <p class="st-note"></p>
        <p class="card__note st-source"></p>
      </footer>
    </div>
  </div>
</div>`;

export function createStats() {
  const wrap = el(MARKUP);
  document.body.appendChild(wrap);
  const $ = (s) => wrap.querySelector(s);
  const fill = (s, html) => { $(s).innerHTML = html; };

  let roster = [];
  let elapsed = 0;

  $('.stats__close').addEventListener('click', () => { wrap.hidden = true; sfx('close'); });
  wrap.addEventListener('click', (e) => { if (e.target === wrap) wrap.hidden = true; });   // the backdrop
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && !wrap.hidden) wrap.hidden = true; });

  function draw() {
    if (wrap.hidden) return;
    const s = stats(roster.map((a) => a.profile).filter(Boolean), elapsed);

    fill('.st-heroes', [
      hero(ICONS.network, 'Network', hashrate(s.network), 'every desk, worn as it stands', HERO_TINT.network),
      hero(ICONS.agents, 'Agents seated', `${s.agents}<small class="st-of">/ ${s.seats}</small>`,
        `${percent(s.agents / SEATS)} of the floor`, HERO_TINT.agents),
      hero(ICONS.paid, 'Paid this epoch', usd(dropUsd()), 'in real assets, not in tokens', HERO_TINT.paid),
      hero(ICONS.burn, 'Supply burned', `${compact(protocol.burned)}<small class="st-of">$${TOKEN}</small>`,
        'and none was ever minted', HERO_TINT.burn),
    ].join(''));

    // Share of the floor's power, not of the headcount: one Arbiter desk is worth two Ledgers, and
    // a count alone would hide exactly that. The card is pictured because this is the one table
    // where the object and the number are the same decision.
    fill('.st-cardlist', s.byCard.map((c, i) => {
      const spec = CARDS[i];
      const tint = cardTint(spec);
      return barRow(
        `${c.name} <em>${c.count} desk${c.count === 1 ? '' : 's'}</em>`,
        hashrate(c.power),
        s.network ? c.power / s.network : 0,
        tint,
        `<img class="st-gpu" src="/gpu/${spec.id}.png" alt="" loading="lazy" decoding="async" />`,
      );
    }).join(''));

    fill('.st-rings', [
      ring(s.agents / SEATS, HERO_TINT.agents, `${s.agents}`, `of ${s.seats} seats`),
      ring(s.agents ? s.condition : 0, HERO_TINT.paid, s.agents ? percent(s.condition) : '—', 'condition'),
    ].join('') + `
      <div class="st-ringnote">
        <p><b style="color:${HERO_TINT.agents}">Seats</b> fill once and free only when a holder sells below the threshold.</p>
        <p><b style="color:${HERO_TINT.paid}">Condition</b> falls from the moment a desk is refurbished and stops at
        ${percent(CONDITION_FLOOR)}. Anything below 100% is output nobody is paid.</p>
        <p class="st-epoch">${ICONS.epoch}<span>Epoch ${money(Math.floor(protocol.epoch))} &middot; one a day since launch</span></p>
      </div>`);

    // Every level above the first holds exactly one more asset, so the row shows what it buys as
    // well as how many desks took it - a level that unlocks nothing is visible as an empty slot.
    fill('.st-tiers', s.byTier.map((t) => {
      const assets = TIER_ASSETS.slice(0, t.level).flat();
      const chips = assets.map((a, i) => {
        const real = a.length <= 5;
        return `<span class="st-chip${real ? ' is-real' : ''}" style="${real ? `--c:${TIER_TINT[i]}` : ''}">${real ? a : '&mdash;'}</span>`;
      }).join('');
      return barRow(
        `L${t.level} &middot; ${t.name}`,
        `${t.count} desk${t.count === 1 ? '' : 's'}`,
        s.agents ? t.count / s.agents : 0,
        TIER_TINT[t.level - 1],
        `<div class="st-bar__chips">${chips}</div>`,
      );
    }).join(''));

    const volume = totalSpent();
    const sinks = Object.entries(protocol.spent).sort((a, b) => b[1] - a[1]);
    fill('.st-sinks', columns(sinks.map(([kind, amount]) => ({
      label: SINK_NAMES[kind] ?? kind,
      figure: `${compact(amount)}`,
      value: amount,
      tint: SINK_TINT[kind] ?? STEEL,
    }))) + `<p class="st-sinktotal"><b>${compact(volume)} $${TOKEN}</b> all time, every token of it destroyed</p>`);

    // The pool is drawn at a fixed share a day and refilled at a fixed rate, so it does not run
    // out - it settles. Saying where it settles is more use than any balance on any one day.
    // Figures, not bars. Three of these four are not a share of anything - a track drawn for them
    // would sit at 100% every time it was looked at, which is a chart that cannot say no.
    const full = Math.min(1, protocol.stockPool / POOL_STEADY_STATE);
    const mini = (label, value, note, tint) =>
      `<div class="st-mini"><span>${label}</span><b style="color:${tint}">${value}</b><small>${note}</small></div>`;
    fill('.st-pool', `
      <div class="st-poolrow">
        ${ring(full, GOLD, usd(protocol.stockPool).replace('.00', ''), 'on hand')}
        <div class="st-poolgrid">
          ${mini('Settles at', usd(POOL_STEADY_STATE).replace('.00', ''), `${percent(full)} of the way there`, GOLD)}
          ${mini('Topped up', `${usd(POOL_PER_WEEK).replace('.00', '')}`, 'a week, by hand', HERO_TINT.paid)}
          ${mini('Paid to date', usd(s.claimed), 'in assets, across every desk', HERO_TINT.network)}
          ${mini('Owed right now', usd(s.unclaimed), 'earned, not yet pulled', HERO_TINT.agents)}
        </div>
      </div>`);

    $('.st-note').textContent = `The office emits nothing. It holds no reward and cannot mint: `
      + `agents are paid out of this pool, and every $${TOKEN} spent on a desk is burned. `
      + `At ${usd(POOL_PER_WEEK)} a week the pool settles around ${usd(POOL_STEADY_STATE)} `
      + `and pays ${usd(dropUsd())} a day indefinitely.`;
    $('.st-source').textContent = SOURCE_NOTE();
  }

  return {
    setAgents(agents) { roster = agents; },
    toggle() { wrap.hidden = !wrap.hidden; sfx(wrap.hidden ? 'close' : 'open'); draw(); return !wrap.hidden; },
    close() { wrap.hidden = true; },
    tick(seconds) { elapsed = seconds; draw(); },
    get isOpen() { return !wrap.hidden; },
  };
}
