// Top bar with live network figures, a wallet search, and a leaderboard. Picking anyone from either
// hands the agent back to the caller, which selects them and moves the camera over.
import {
  power, pending, networkPower, hashrate, profitAt, protocol,
  BRAND, EPOCH_SECONDS, TOKEN, SEATS, token, money, usd, compact,
} from './mining.js';

import { sfx } from './sfx.js';

const el = (html) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; };
const short = (w) => `${w.slice(0, 6)}…${w.slice(-4)}`;
const isPhone = () => matchMedia('(max-width: 700px)').matches;

const ICON_SEARCH = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.6-3.6"/></svg>';
const ICON_BOARD = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M5 20V10M12 20V4M19 20v-7"/></svg>';
// Tiles, not bars: the leaderboard ranks people, this one breaks the whole floor down.
const ICON_STATS = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"><rect x="3" y="3" width="8" height="8" rx="1.5"/><rect x="13" y="3" width="8" height="5" rx="1.5"/><rect x="3" y="13" width="8" height="8" rx="1.5"/><rect x="13" y="10" width="8" height="11" rx="1.5"/></svg>';
const ICON_ME = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="8" r="3.6"/><path d="M4.8 20a7.2 7.2 0 0 1 14.4 0"/></svg>';
// One speaker, and the two arcs are what the toggle hides to read as muted.
const ICON_SOUND = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9.5h3.5L12 5.5v13L7.5 14.5H4z"/><path class="wave" d="M15.5 9.5a4 4 0 0 1 0 5M18.2 7a7.5 7.5 0 0 1 0 10"/><path class="mute" d="M16 10l4 4M20 10l-4 4"/></svg>';

const lifetime = (p, ctx) => profitAt(p, power(p) / ctx.network, p.shifts + ctx.elapsed / EPOCH_SECONDS);

const SORTS = {
  power: { label: 'Top mining', of: (p) => power(p), show: (p) => hashrate(power(p)) },
  level: { label: 'Level', of: (p) => p.level, show: (p) => `Level ${p.level}` },
  pending: { label: 'Owed', of: (p, ctx) => pending(p, ctx.network, ctx.elapsed), show: (p, ctx) => usd(pending(p, ctx.network, ctx.elapsed)) },
  profit: { label: 'Total profit', of: lifetime, show: (p, ctx) => usd(lifetime(p, ctx)) },
};

const MARKUP = `
<div>
<header class="hud">
  <div class="hud__bar">
    <div class="hud__brand"><img class="hud__mark" src="/mark.png" alt="" /><b>${BRAND}</b><span class="hud__dot" title="Live"></span></div>
    <div class="hud__stats">
      <div class="stat"><span>Network</span><b class="hud__hashrate">—</b></div>
      <div class="stat"><span>Seats</span><b class="hud__miners">—</b></div>
      <div class="stat"><span>Burned</span><b class="hud__vault">—</b></div>
      <div class="stat"><span>Epoch ends</span><b class="hud__epoch">—</b></div>
    </div>
    <div class="hud__actions">
      <!-- The only labelled control up here, because it is a place you go rather than a thing you
           toggle: the icons beside it all act on the office you are already looking at. -->
      <button class="menu-btn hud__statsBtn" type="button">${ICON_STATS}<span>Statistics</span></button>
      <button class="icon-btn hud__soundBtn" type="button" aria-pressed="true" aria-label="Office sound" title="Office sound">${ICON_SOUND}</button>
      <button class="icon-btn hud__searchBtn" type="button" aria-label="Search wallet" title="Search wallet">${ICON_SEARCH}</button>
      <button class="icon-btn hud__boardBtn" type="button" aria-label="Leaderboard" title="Leaderboard">${ICON_BOARD}</button>
      <button class="icon-btn icon-btn--me hud__meBtn" type="button" aria-label="My agent" title="My agent">${ICON_ME}<span>My agent</span></button>
    </div>
  </div>
</header>

<div class="pop" hidden>
  <input class="pop__input" type="search" placeholder="Wallet address or name" autocomplete="off" />
  <ul class="pop__list"></ul>
  <p class="pop__empty" hidden>No agent matches that.</p>
</div>

<aside class="board" hidden>
  <header class="board__head">
    <b>Leaderboard</b>
    <button class="board__close" type="button" aria-label="Close">&times;</button>
  </header>
  <nav class="chips">${Object.entries(SORTS).map(([k, s], i) => `<button class="chip${i ? '' : ' is-on'}" type="button" data-sort="${k}">${s.label}</button>`).join('')}</nav>
  <ol class="board__list"></ol>
</aside>
</div>`;

export function createHUD({ onPick, onMe, onSound, onStats } = {}) {
  const wrap = el(MARKUP);
  document.body.appendChild(wrap);
  const $ = (s) => wrap.querySelector(s);
  const hashrateOut = $('.hud__hashrate'), minersOut = $('.hud__miners'), epochOut = $('.hud__epoch');
  const vaultOut = $('.hud__vault');
  const pop = $('.pop'), input = $('.pop__input'), list = $('.pop__list'), empty = $('.pop__empty');
  const board = $('.board'), boardList = $('.board__list');

  let roster = [];
  let player = null;
  let network = 1;
  let elapsed = 0;
  let sort = 'power';

  $('.hud__meBtn').addEventListener('click', () => { pop.hidden = true; if (isPhone()) board.hidden = true; onMe?.(); });

  const soundBtn = $('.hud__soundBtn');
  const paintSound = (on) => {
    soundBtn.classList.toggle('is-muted', !on);
    soundBtn.setAttribute('aria-pressed', String(on));
    soundBtn.title = on ? 'Office sound on' : 'Office sound off';
  };
  soundBtn.addEventListener('click', () => paintSound(onSound?.() ?? false));

  // Statistics is a screen of its own, so opening it puts the panels that live over the office away.
  $('.hud__statsBtn').addEventListener('click', () => {
    pop.hidden = true;
    board.hidden = true;
    onStats?.();
  });

  const pick = (agent, closePanels) => {
    sfx('tick');
    if (closePanels) { pop.hidden = true; if (isPhone()) board.hidden = true; }
    onPick?.(agent);
  };

  // --- search --------------------------------------------------------------
  function results() {
    const q = input.value.trim().toLowerCase();
    if (!q) return roster.slice(0, 8);
    return roster.filter((a) => a.profile.wallet.toLowerCase().includes(q) || a.profile.name.toLowerCase().includes(q)).slice(0, 8);
  }
  function drawSearch() {
    const found = results();
    empty.hidden = found.length > 0;
    list.innerHTML = found.map((a, i) => `
      <li><button type="button" data-i="${i}">
        <b>${a.profile.name}</b>
        <code>${short(a.profile.wallet)}</code>
        <small>${hashrate(power(a.profile))}</small>
      </button></li>`).join('');
    list.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => pick(found[+b.dataset.i], true)));
  }
  input.addEventListener('input', drawSearch);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { const f = results()[0]; if (f) pick(f, true); }
    if (e.key === 'Escape') pop.hidden = true;
  });
  $('.hud__searchBtn').addEventListener('click', () => {
    pop.hidden = !pop.hidden;
    if (!pop.hidden) { drawSearch(); input.focus(); input.select(); }
  });

  // --- leaderboard ---------------------------------------------------------
  // The ranking is frozen while the panel is open: rebuilding it on every tick would reorder rows and
  // tear the DOM out from under whoever is reaching for one. Only the figures refresh in place.
  let ranked = [];

  function buildBoard() {
    if (board.hidden) return;
    const ctx = { network, elapsed };
    ranked = roster.slice().sort((a, b) => SORTS[sort].of(b.profile, ctx) - SORTS[sort].of(a.profile, ctx));
    boardList.innerHTML = ranked.map((a, i) => `
      <li><button type="button"${a === player ? ' class="is-me"' : ''}>
        <span class="rank rank--${i < 3 ? i + 1 : 'n'}">${i + 1}</span>
        <span class="who"><b>${a.profile.name}</b><code>${short(a.profile.wallet)}</code></span>
        <span class="metric"></span>
      </button></li>`).join('');
    boardList.querySelectorAll('button').forEach((b, i) => b.addEventListener('click', () => pick(ranked[i], true)));
    refreshBoard();
  }

  function refreshBoard() {
    if (board.hidden || !ranked.length) return;
    const ctx = { network, elapsed };
    boardList.querySelectorAll('.metric').forEach((cell, i) => { cell.textContent = SORTS[sort].show(ranked[i].profile, ctx); });
  }

  wrap.querySelectorAll('.chip').forEach((chip) => chip.addEventListener('click', () => {
    wrap.querySelectorAll('.chip').forEach((c) => c.classList.toggle('is-on', c === chip));
    sort = chip.dataset.sort;
    buildBoard();
  }));
  $('.hud__boardBtn').addEventListener('click', () => { board.hidden = !board.hidden; pop.hidden = true; sfx(board.hidden ? 'close' : 'open'); buildBoard(); });
  $('.board__close').addEventListener('click', () => { board.hidden = true; sfx('close'); });

  return {
    /// The speaker reflects what the visitor chose last time, which the music module remembers.
    setSound: paintSound,
    setAgents(agents, me) {
      roster = agents;
      player = me ?? null;
      network = networkPower(agents.map((a) => a.profile));
      protocol.seatsTaken = agents.length;
      minersOut.textContent = `${agents.length} / ${SEATS}`;
      hashrateOut.textContent = hashrate(network);
    },
    // Called a few times a second: network power moves whenever someone upgrades their desk, so it is
    // recomputed here rather than pushed in from the card.
    tick(seconds) {
      elapsed = seconds;
      network = networkPower(roster.map((a) => a.profile));
      hashrateOut.textContent = hashrate(network);
      // There is no vault to run down, so the figure worth watching is the supply that is gone.
      vaultOut.textContent = `${compact(protocol.burned)} $${TOKEN}`;
      const left = EPOCH_SECONDS - (seconds % EPOCH_SECONDS);
      epochOut.textContent = `${String(Math.floor(left / 3600)).padStart(2, '0')}:${String(Math.floor(left / 60) % 60).padStart(2, '0')}:${String(Math.floor(left) % 60).padStart(2, '0')}`;
      refreshBoard();
    },
  };
}
