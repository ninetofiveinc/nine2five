// "My agent": the player's own miner. Total profit leads, a chart shows how it got there, and the two
// levers are the desk - upgrade it, and keep it in condition. Both spend $925 back into the protocol.
import { clone as skeletonClone } from 'three/addons/utils/SkeletonUtils.js';
import { createTurntable } from './turntable.js';
import { createChart } from './chart.js';
import {
  power, pending, networkPower, stocks, hashrate, upgradeCost, refurbishCost, profitAt, profitSeries,
  spend, emission, protocol, LEVEL_CAP, LEVEL_POWER, DESK_NAMES, TOKEN, EPOCH_SECONDS, FRAMES,
  BURN_SHARE, CONDITION_FLOOR, SEATS, money, token, usd, usdShort, compact, percent,
} from './mining.js';
import { SKIN_TONES, setSkin } from './skin.js';
import { SOURCE_NOTE } from './ui.js';
import { short } from './wallet.js';

const el = (html) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; };

const MARKUP = `
<div class="sheet" hidden>
  <div class="sheet__box">
    <button class="sheet__close" type="button" aria-label="Close">&times;</button>
    <div class="sheet__cols">
      <div class="sheet__preview">
        <canvas class="me__canvas"></canvas>
        <span class="sheet__hint">Drag to turn</span>
      </div>
      <div class="sheet__body">
        <header class="me__head">
          <h2 class="me__name"></h2>
          <p class="me__wallet"></p>
          <p class="me__rank"></p>
          <div class="me__acts">
            <button class="btn me__find" type="button">Find on map</button>
            <button class="btn me__edit" type="button">Edit character</button>
          </div>
        </header>

        <section class="me__profit">
          <span>Total profit</span>
          <b class="me__total"></b>
          <p class="me__window"></p>
          <nav class="chips me__frames"></nav>
          <div class="me__chart"></div>
        </section>

        <section>
          <div class="row"><span>Desk</span><b class="me__desk"></b></div>
          <div class="pips me__pips"></div>
          <div class="row muted"><span>Next level</span><b class="me__next"></b></div>
          <button class="btn btn--primary me__upgrade" type="button"></button>
        </section>

        <section>
          <div class="row"><span>Condition</span><b class="me__condition"></b></div>
          <div class="bar"><i class="me__wear"></i></div>
          <p class="me__wearNote"></p>
          <button class="btn me__refurb" type="button"></button>
        </section>

        <section class="me__grid">
          <div><span>Mining power</span><b class="me__power"></b></div>
          <div><span>Network share</span><b class="me__share"></b></div>
          <div><span>Per epoch</span><b class="me__epochreward"></b></div>
          <div><span>$${TOKEN} held</span><b class="me__held"></b></div>
        </section>

        <section class="me__earn">
          <span>Unclaimed</span>
          <b class="me__pending"></b>
          <button class="btn me__claim" type="button">Claim</button>
        </section>

        <section>
          <div class="row"><span>Stocks mined</span><b class="me__stockTotal"></b></div>
          <ul class="holdings me__holdings"></ul>
        </section>

        <section>
          <div class="row"><span>Protocol</span><b class="me__epoch"></b></div>
          <div class="me__grid me__pools">
            <div><span>Emission now</span><b class="me__emission"></b></div>
            <div><span>Mining vault left</span><b class="me__vault"></b></div>
            <div><span>Stock pool</span><b class="me__pool"></b></div>
            <div><span>Burned to date</span><b class="me__burned"></b></div>
          </div>
          <p class="me__sink"></p>
        </section>

        <section>
          <div class="row"><span>Skin tone</span><b class="me__skinName"></b></div>
          <div class="swatches me__swatches"></div>
        </section>

        <p class="card__note me__note"></p>
      </div>
    </div>
  </div>
</div>`;

export function createMyAgent({ onEdit, onFind } = {}) {
  const wrap = el(MARKUP);
  document.body.appendChild(wrap);
  const $ = (s) => wrap.querySelector(s);
  const parts = Object.fromEntries(['name', 'wallet', 'rank', 'desk', 'pips', 'next', 'upgrade', 'power',
    'share', 'epochreward', 'held', 'pending', 'claim', 'holdings', 'stockTotal', 'total', 'window',
    'frames', 'chart', 'canvas', 'skinName', 'swatches', 'edit', 'find', 'condition', 'wear', 'wearNote',
    'refurb', 'epoch', 'emission', 'vault', 'pool', 'burned', 'sink', 'note']
    .map((k) => [k, $(`.me__${k}`)]));

  let roster = [];
  let me = null;
  let network = 1;
  let elapsed = 0;
  let frame = '24H';

  const stage = createTurntable(parts.canvas);
  const mount = (agent) => stage.show(skeletonClone(agent.root), agent.clips.Idle ?? Object.values(agent.clips)[0]);
  if (new URLSearchParams(location.search).has('dbg')) window.__facePreview = (a = 0) => stage.face(a);

  const chart = createChart(parts.chart, { format: usdShort, label: 'Profit' });

  parts.frames.innerHTML = Object.keys(FRAMES).map((k) => `<button class="chip${k === frame ? ' is-on' : ''}" type="button" data-frame="${k}">${k}</button>`).join('');
  parts.frames.querySelectorAll('.chip').forEach((b) => b.addEventListener('click', () => {
    frame = b.dataset.frame;
    parts.frames.querySelectorAll('.chip').forEach((c) => c.classList.toggle('is-on', c === b));
    draw(true);
  }));

  parts.edit.addEventListener('click', () => { close(); onEdit?.(); });
  parts.find.addEventListener('click', () => { close(); onFind?.(me); });

  parts.swatches.innerHTML = SKIN_TONES.map((t, i) => `
    <button type="button" data-i="${i}" title="${t.name}"
      style="${t.hex === null ? '' : `background:#${t.hex.toString(16).padStart(6, '0')}`}"
      class="swatch${t.hex === null ? ' swatch--default' : ''}"></button>`).join('');
  parts.swatches.querySelectorAll('.swatch').forEach((b) => b.addEventListener('click', () => {
    if (!me) return;
    me.skin = SKIN_TONES[+b.dataset.i].hex;
    setSkin(me.root, me.skin);
    draw();
  }));

  // The two levers. Both spend $925, and the spend is what refills the pools everyone is paid from.
  parts.upgrade.addEventListener('click', () => {
    const p = me?.profile;
    const cost = p && upgradeCost(p.level);
    if (!cost) return;
    spend(cost);
    p.level += 1;
    draw(true);
  });
  parts.refurb.addEventListener('click', () => {
    const p = me?.profile;
    const cost = p && refurbishCost(p);
    if (!cost) return;
    spend(cost);
    p.condition = 1;
    draw(true);
  });

  parts.claim.addEventListener('click', () => {
    if (!me) return;
    me.profile.claimed += pending(me.profile, network, elapsed);
    me.profile.sinceClaim = -elapsed;
    draw();
  });

  const close = () => { wrap.hidden = true; stage.stop(); };
  $('.sheet__close').addEventListener('click', close);
  wrap.addEventListener('click', (e) => { if (e.target === wrap) close(); });   // click the backdrop
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && !wrap.hidden) close(); });

  let chartAt = -99;
  function draw(redrawChart = false) {
    if (!me) return;
    parts.note.textContent = SOURCE_NOTE();
    const p = me.profile;
    network = networkPower(roster.map((a) => a.profile));
    const mine = power(p);
    const share = mine / network;
    const rank = roster.filter((a) => power(a.profile) > mine).length + 1;

    parts.name.textContent = p.name;
    // Always shortened: a full 42-character address wraps and shoves the whole column out of shape.
    parts.wallet.textContent = short(me.address ?? p.wallet);
    parts.rank.textContent = `Rank ${rank} of ${roster.length} by mining power`;

    // Lifetime profit leads; the chart below shows only what the chosen window added.
    const worked = p.shifts + elapsed / EPOCH_SECONDS;
    parts.total.textContent = usd(profitAt(p, share, worked));
    const series = profitSeries(p, share, frame, elapsed);
    const base = series[0].usd;
    parts.window.textContent = `${usd(series.at(-1).usd - base)} earned in the last ${frame === 'ALL' ? `${p.shifts} shifts` : frame.toLowerCase()}`;
    // Redrawing the plot ten times a second is wasted work and fights the pointer, so it lags behind.
    if (redrawChart || elapsed - chartAt > 1) {
      chartAt = elapsed;
      chart.update(series.map((pt) => ({ t: pt.t, usd: pt.usd - base })));
    }

    parts.desk.textContent = `${DESK_NAMES[p.level - 1]}, level ${p.level}`;
    parts.pips.innerHTML = Array.from({ length: LEVEL_CAP }, (_, i) => `<i class="${i < p.level ? 'on' : ''}"></i>`).join('');
    const cost = upgradeCost(p.level);
    parts.next.textContent = cost === null ? 'At the cap' : `${DESK_NAMES[p.level]}, ${hashrate(LEVEL_POWER[p.level])}`;
    parts.upgrade.textContent = cost === null ? 'Max level reached' : `Upgrade for ${money(cost)} $${TOKEN}`;
    parts.upgrade.disabled = cost === null;

    const refurb = refurbishCost(p);
    parts.condition.textContent = `${Math.round(p.condition * 100)}%`;
    parts.wear.style.width = `${((p.condition - CONDITION_FLOOR) / (1 - CONDITION_FLOOR)) * 100}%`;
    parts.wearNote.textContent = p.condition >= 0.999
      ? 'As good as new. Condition falls 2% an epoch from here.'
      : `A worn desk mines less: ${hashrate(mine)} instead of ${hashrate(LEVEL_POWER[p.level - 1])}.`;
    parts.refurb.textContent = refurb ? `Refurbish for ${money(refurb)} $${TOKEN}` : 'Nothing to refurbish';
    parts.refurb.disabled = !refurb;

    parts.power.textContent = hashrate(mine);
    parts.share.textContent = percent(share);
    parts.epochreward.textContent = `${money(share * emission())} $${TOKEN}`;
    parts.held.textContent = money(p.held);

    const owed = pending(p, network, elapsed);
    parts.pending.textContent = `${token(owed)} $${TOKEN}`;
    parts.claim.disabled = owed < 0.01;

    const book = stocks(p, share);
    parts.stockTotal.textContent = usd(book.reduce((s, h) => s + h.value, 0));
    parts.holdings.innerHTML = book.map((h) => `
      <li>
        <span class="tick">${h.symbol}</span>
        <div class="hname"><b>${h.name}</b><small>${h.shares.toFixed(3)} shares</small></div>
        <div class="hval"><b>${usd(h.value)}</b><small class="${h.change >= 0 ? 'up' : 'down'}">${h.change >= 0 ? '+' : ''}${h.change.toFixed(2)}%</small></div>
      </li>`).join('');

    parts.epoch.textContent = `Epoch ${money(Math.floor(protocol.epoch))}`;
    parts.emission.textContent = `${money(emission())} $${TOKEN}`;
    parts.vault.textContent = `${compact(protocol.vault)} $${TOKEN}`;
    parts.pool.textContent = usd(protocol.stockPool);
    parts.burned.textContent = `${compact(protocol.burned)} $${TOKEN}`;
    parts.sink.textContent = `${SEATS} seats on the floor, ${protocol.seatsTaken} taken. Every $${TOKEN} spent on a desk is ${Math.round(BURN_SHARE * 100)}% burned and ${Math.round((1 - BURN_SHARE) * 100)}% into the stock pool that pays the drops.`;

    const tone = SKIN_TONES.find((t) => t.hex === me.skin) ?? SKIN_TONES.at(-1);
    parts.skinName.textContent = tone.name;
    parts.swatches.querySelectorAll('.swatch').forEach((b, i) => b.classList.toggle('is-on', SKIN_TONES[i] === tone));
  }

  return {
    setAgents(agents, player) { roster = agents; me = player; },
    open() {
      if (!me) return;
      wrap.hidden = false;
      draw(true);      // fill the body first so the preview column has its final height
      mount(me);
      stage.start();
    },
    close,
    tick(seconds) { elapsed = seconds; if (!wrap.hidden) draw(); },
    get isOpen() { return !wrap.hidden; },
    get player() { return me; },
  };
}
