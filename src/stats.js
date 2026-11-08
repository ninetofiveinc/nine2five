// The floor in numbers. Everything the office is doing, on one sheet: who is seated and on what,
// what has been paid out, what has been spent to earn it, and how far through its own schedule the
// protocol is.
//
// Laid out as tiles rather than bars. A bar spends a whole row saying one thing, and most of these
// figures want to be read against the figure beside them, not against a track.
//
// It reads the roster rather than any stored total, so nothing here can drift from what the office
// is actually showing. The one exception is the sink volume, which has to be a running count:
// spent $925 leaves no trace on the floor once it is spent.
import {
  stats, dropUsd, protocol, totalSpent, SINK_NAMES, hashrate, money, usd, compact, percent,
  TOKEN, TOKEN_USD, POOL_PER_WEEK, POOL_STEADY_STATE, SEATS,
} from './mining.js';
import { SOURCE_NOTE } from './ui.js';
import { sfx } from './sfx.js';

const el = (html) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; };

const MARKUP = `
<div class="sheet statsheet" hidden>
  <div class="sheet__box statsheet__box">
    <button class="sheet__close stats__close" type="button" aria-label="Close">&times;</button>
    <header class="statsheet__head">
      <h2>The floor, in numbers</h2>
      <p class="statsheet__sub">Everything the office is doing, read off the floor rather than stored.</p>
    </header>
    <div class="statsheet__body">
      <section class="statsheet__first">
        <h4>The floor</h4>
        <div class="tiles tiles--6 st-floor"></div>
      </section>
      <section>
        <h4>Mining power, by card</h4>
        <div class="tiles tiles--3 st-cards"></div>
      </section>
      <section>
        <h4>Desks, by tier &mdash; what each one may be paid in</h4>
        <div class="tiles tiles--5 st-tiers"></div>
      </section>
      <section>
        <h4>Paid out</h4>
        <div class="tiles tiles--4 st-paid"></div>
      </section>
      <section>
        <h4>Volume through the sinks</h4>
        <div class="tiles tiles--4 st-sinks"></div>
      </section>
      <section>
        <h4>The reward pool</h4>
        <div class="tiles tiles--4 st-emission"></div>
        <p class="st-note"></p>
      </section>
      <p class="card__note st-source"></p>
    </div>
  </div>
</div>`;

/// One tile: what it is, the figure, and the line that puts the figure in context.
const tile = (label, value, note = '') =>
  `<div class="tile"><span>${label}</span><b>${value}</b>${note ? `<small>${note}</small>` : ''}</div>`;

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

    fill('.st-floor', [
      tile('Agents seated', `${s.agents} / ${s.seats}`, `${percent(s.agents / SEATS)} of the floor`),
      tile('Network', hashrate(s.network), 'every desk, worn as it stands'),
      tile('Average condition', s.agents ? percent(s.condition) : '—', 'below 100% is output nobody is paid'),
      tile('Epoch', money(Math.floor(protocol.epoch)), 'one a day since launch'),
      tile('Paid this epoch', usd(dropUsd()), 'in real assets, not in tokens'),
      tile('Supply burned', `${compact(protocol.burned)} $${TOKEN}`, 'and none was ever minted'),
    ].join(''));

    // Share of the floor's power, not of the headcount: one Arbiter desk is worth two Ledgers, and
    // a count alone would hide exactly that.
    fill('.st-cards', s.byCard.map((c) => tile(
      c.name,
      hashrate(c.power),
      `${c.count} desk${c.count === 1 ? '' : 's'} · ${s.network ? percent(c.power / s.network) : '0%'} of power`,
    )).join(''));

    fill('.st-tiers', s.byTier.map((t) => tile(
      `L${t.level} · ${t.name}`,
      `${t.count}`,
      `${s.agents ? percent(t.count / s.agents) : '0%'} of the floor`,
    )).join(''));

    fill('.st-paid', [
      tile('Paid to date', usd(s.claimed), 'in assets, across every desk'),
      tile('Owed right now', usd(s.unclaimed), 'earned, not yet pulled'),
      tile('Stock dropped', usd(protocol.stockPaid), 'tokenised equities, at cost'),
      tile('Stock pool on hand', usd(protocol.stockPool), 'what the next drops come out of'),
    ].join(''));

    const volume = totalSpent();
    const sinks = Object.entries(protocol.spent).sort((a, b) => b[1] - a[1]);
    fill('.st-sinks', [
      tile('All time', `${compact(volume)} $${TOKEN}`, 'every token of it destroyed'),
      ...sinks.map(([kind, amount]) => tile(
        SINK_NAMES[kind] ?? kind,
        `${compact(amount)} $${TOKEN}`,
        `${volume ? percent(amount / volume) : '0%'} of volume`,
      )),
    ].join(''));

    fill('.st-emission', [
      tile('This epoch', usd(dropUsd()), 'shared across the floor, in real assets'),
      tile('Pool on hand', usd(protocol.stockPool), 'USDG and stock, waiting to drop'),
      tile('Topped up', `${usd(POOL_PER_WEEK)} / wk`, 'by hand, in USDG'),
      tile('Burned to date', `${compact(protocol.burned)} $${TOKEN}`, 'every fee ever paid, destroyed'),
    ].join(''));

    // The pool is drained at a fixed 5% a day and refilled at a fixed rate, so it does not run out -
    // it settles. Saying where it settles is more use than any balance on any one day.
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
