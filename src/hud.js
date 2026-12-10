// Top bar with live network figures, a wallet search, and a leaderboard. Picking anyone from either
// hands the agent back to the caller, which selects them and moves the camera over.
//
// It also owns connecting, and is the only place in the app that does. The office opens on the
// floor rather than on a gate, so there is no step before this one to put a wallet button in.
import {
  power, pending, networkPower, hashrate, profitAt, protocol, epochSecondsIn, agentCount, holdersAmong, shareOf,
  BRAND, X_HANDLE, EPOCH_SECONDS, HOLD_TO_CREATE, SUPPLY, TOKEN, SEATS, token, money, usd, compact, tokenAmount,
  stopped, STOP_NOTE, MINING_STOPPED,
} from './mining.js';
import { ADDRESS } from './chain.js';
import { portrait } from './portrait.js';
import { connect, forget, onWallets, rescan, short, wallets } from './wallet.js';
import { present, dismiss, isOpen } from './motion.js';

import { sfx } from './sfx.js';

const el = (html) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; };
const isPhone = () => matchMedia('(max-width: 700px)').matches;
// Wallet names come from a browser extension, so they are escaped rather than trusted into innerHTML.
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

const ICON_SEARCH = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.6-3.6"/></svg>';
const ICON_BOARD = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M5 20V10M12 20V4M19 20v-7"/></svg>';
// Tiles, not bars: the leaderboard ranks people, this one breaks the whole floor down.
const ICON_STATS = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"><rect x="3" y="3" width="8" height="8" rx="1.5"/><rect x="13" y="3" width="8" height="5" rx="1.5"/><rect x="3" y="13" width="8" height="8" rx="1.5"/><rect x="13" y="10" width="8" height="11" rx="1.5"/></svg>';
const ICON_ME = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="8" r="3.6"/><path d="M4.8 20a7.2 7.2 0 0 1 14.4 0"/></svg>';
// A sun whose rays draw in and a crescent that grows over it: one glyph that turns from one into the
// other, rather than two icons swapped, so the toggle reads as the same thing changing state.
const ICON_TIME = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><g class="rays"><path d="M12 2.5v2M12 19.5v2M4.6 4.6l1.4 1.4M18 18l1.4 1.4M2.5 12h2M19.5 12h2M4.6 19.4L6 18M18 6l1.4-1.4"/></g><circle class="disc" cx="12" cy="12" r="4.4"/><path class="moon" d="M20 14.6A8.2 8.2 0 0 1 9.4 4a8.2 8.2 0 1 0 10.6 10.6z"/></svg>';
const ICON_WALLET = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"><path d="M3 7.6A2.6 2.6 0 0 1 5.6 5H16a1 1 0 0 1 1 1v1.6"/><rect x="3" y="7.6" width="18" height="11.4" rx="2.2"/><circle cx="16.6" cy="13.3" r="1.35"/></svg>';
// One speaker, and the two arcs are what the toggle hides to read as muted.
const ICON_SOUND = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9.5h3.5L12 5.5v13L7.5 14.5H4z"/><path class="wave" d="M15.5 9.5a4 4 0 0 1 0 5M18.2 7a7.5 7.5 0 0 1 0 10"/><path class="mute" d="M16 10l4 4M20 10l-4 4"/></svg>';

const lifetime = (p, ctx) => profitAt(p, shareOf(p, ctx.network), p.shifts + ctx.elapsed / EPOCH_SECONDS);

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
      <div class="stat"><span>Agents</span><b class="hud__miners">—</b></div>
      <div class="stat"><span>Burned</span><b class="hud__vault">—</b></div>
      <div class="stat"><span>Epoch ends</span><b class="hud__epoch">—</b></div>
    </div>
    <div class="hud__actions">
      <!-- The only labelled control up here, because it is a place you go rather than a thing you
           toggle: the icons beside it all act on the office you are already looking at. -->
      <button class="menu-btn hud__statsBtn" type="button">${ICON_STATS}<span>Statistics</span></button>
      <button class="icon-btn hud__soundBtn" type="button" aria-pressed="true" aria-label="Office sound" title="Office sound">${ICON_SOUND}</button>
      <button class="icon-btn hud__timeBtn" type="button" aria-pressed="false" aria-label="Night" title="Switch to night">${ICON_TIME}</button>
      <button class="icon-btn hud__searchBtn" type="button" aria-label="Search wallet" title="Search wallet">${ICON_SEARCH}</button>
      <button class="icon-btn hud__boardBtn" type="button" aria-label="Leaderboard" title="Leaderboard">${ICON_BOARD}</button>
      <button class="icon-btn icon-btn--me hud__meBtn" type="button" aria-label="My agent" title="My agent" hidden>${ICON_ME}<span>My agent</span></button>
      <!-- The only way into the office, and the last thing on the bar because it is the one control
           that is about you rather than about the floor. -->
      <button class="menu-btn menu-btn--wallet hud__walletBtn" type="button">${ICON_WALLET}<span>Connect wallet</span></button>
    </div>
  </div>
  <!-- Said once, where nobody can miss it: the office no longer pays. See MINING_STOPPED. -->
  <p class="hud__notice" hidden></p>
</header>

<div class="wpop" hidden>
  <p class="wpop__lead"></p>
  <div class="wpop__list"></div>
  <p class="wpop__err" hidden></p>
  <!-- What someone needs before a desk is possible at all: the token to buy, and where the office
       talks. Here rather than on the bar, which has no room left on a phone. -->
  <div class="wpop__meta">
    <button class="wpop__ca" type="button" title="Copy the $${TOKEN} contract address">
      <span>$${TOKEN} CA</span><code>${ADDRESS.token.slice(0, 8)}…${ADDRESS.token.slice(-6)}</code><i>Copy</i>
    </button>
    <a class="wpop__x" href="https://x.com/${X_HANDLE}" target="_blank" rel="noopener">X @${X_HANDLE} ↗</a>
  </div>
</div>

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
  <nav class="chips">${Object.entries(SORTS).map(([k, s], i) => `<button class="chip${i ? '' : ' is-on'}" type="button" data-sort="${k}">${s.label}</button>`).join('')}<button class="chip" type="button" data-sort="week">Top workers</button></nav>
  <ol class="board__list"></ol>
  <!-- The week's race for employee of the week: a podium for the three best desks, then every
       desk's score and what it is made of. Not a sort of the list above - only desks the office has
       seated are scored, and the score is the publisher's, not something worked out on the page. -->
  <section class="week" hidden>
    <p class="week__head"><b class="week__title"></b><span class="week__closes"></span></p>
    <div class="podium"></div>
    <ol class="week__list"></ol>
    <p class="week__note"></p>
    <p class="week__last" hidden></p>
  </section>
</aside>
</div>`;

export function createHUD({ onPick, onMe, onSound, onStats, onConnect, onDisconnect, onTime } = {}) {
  const wrap = el(MARKUP);
  document.body.appendChild(wrap);
  const $ = (s) => wrap.querySelector(s);
  const hashrateOut = $('.hud__hashrate'), minersOut = $('.hud__miners'), epochOut = $('.hud__epoch');
  const vaultOut = $('.hud__vault');
  const pop = $('.pop'), input = $('.pop__input'), list = $('.pop__list'), empty = $('.pop__empty');
  const board = $('.board'), boardList = $('.board__list');
  const meBtn = $('.hud__meBtn');
  const stopNotice = $('.hud__notice');
  stopNotice.textContent = STOP_NOTE;

  let roster = [];
  let player = null;
  let network = 1;
  let elapsed = 0;
  let sort = 'power';

  meBtn.addEventListener('click', () => { dismiss(pop); if (isPhone()) dismiss(board); onMe?.(meBtn); });

  // --- the wallet ----------------------------------------------------------
  // One row per installed wallet rather than one button for "the" wallet. See src/wallet.js:
  // window.ethereum is a single slot, so a floor where everyone has two extensions would otherwise
  // reach whichever one loaded last.
  const walletBtn = $('.hud__walletBtn'), wpop = $('.wpop');
  const wlead = $('.wpop__lead'), wlist = $('.wpop__list'), werr = $('.wpop__err');
  let session = null;

  function paintWallet() {
    // "Connect wallet" is two words wider than a 390px bar has left once the other five controls
    // have taken their share, and this is the one label on it that cannot become a bare icon.
    walletBtn.querySelector('span').textContent = session ? short(session.address)
      : isPhone() ? 'Connect' : 'Connect wallet';
    walletBtn.classList.toggle('is-on', Boolean(session));
  }
  matchMedia('(max-width: 700px)').addEventListener('change', paintWallet);

  function paintWpop() {
    werr.hidden = true;
    if (session) {
      wlead.textContent = 'This wallet has a desk on the floor.';
      wlist.innerHTML = `<p class="wpop__who"><code>${esc(session.address)}</code></p>`
        + '<button class="btn wpop__off" type="button">Disconnect</button>';
      return;
    }
    wlead.innerHTML = `Connect a wallet to put an agent on the floor. A desk needs `
      + `<b>${money(SUPPLY * HOLD_TO_CREATE)} $${TOKEN}</b> held in it, which is `
      + `${(HOLD_TO_CREATE * 100).toFixed(1)}% of supply. Nothing is deposited and nothing is locked.`;
    const found = wallets();
    wlist.innerHTML = found.length
      ? found.map((w) => `
        <button class="btn wpop__btn" type="button" data-rdns="${esc(w.rdns)}">
          ${w.icon ? `<img src="${esc(w.icon)}" alt="" />` : ''}<span>${esc(w.name)}</span>
        </button>`).join('')
      : '<p class="wpop__none">No browser wallet found. Install one — MetaMask,'
        + ' Rabby, OKX or any EVM wallet — to put an agent on the floor.</p>';
  }

  walletBtn.addEventListener('click', () => {
    dismiss(pop);
    if (isPhone()) dismiss(board);
    const opening = !isOpen(wpop);
    if (opening) { paintWpop(); present(wpop, { from: walletBtn }); } else dismiss(wpop);
    sfx(opening ? 'open' : 'close');
  });

  wpop.addEventListener('click', async (e) => {
    const ca = e.target.closest('.wpop__ca');
    if (ca) {
      const tag = ca.querySelector('i');
      try {
        await navigator.clipboard.writeText(ADDRESS.token);
        tag.textContent = 'Copied';
        sfx('tick');
        setTimeout(() => { tag.textContent = 'Copy'; }, 1800);
      } catch {
        prompt(`The $${TOKEN} contract address on Elysium:`, ADDRESS.token);   // no clipboard on http, or refused
      }
      return;
    }
    if (e.target.closest('.wpop__off')) {
      forget();
      session = null;
      dismiss(wpop);
      paintWallet();
      onDisconnect?.();
      return;
    }
    const btn = e.target.closest('.wpop__btn');
    if (!btn || btn.disabled) return;
    const all = [...wpop.querySelectorAll('.wpop__btn')];
    werr.hidden = true;
    all.forEach((b) => { b.disabled = true; });
    try {
      session = await connect(btn.dataset.rdns);
      dismiss(wpop);
      paintWallet();
      onConnect?.(session);
    } catch (err) {
      werr.textContent = err?.message === 'no-wallet'
        ? 'That wallet did not respond. Try another one.'
        : 'That connection was refused. Try again.';
      werr.hidden = false;
    } finally {
      all.forEach((b) => { b.disabled = false; });
    }
  });

  // A wallet can announce itself after the list is already on screen, so it is repainted rather
  // than read once. Cheaper and more honest than waiting a fixed number of milliseconds for all.
  onWallets(() => { if (!wpop.hidden) paintWpop(); });
  rescan();
  paintWallet();

  const soundBtn = $('.hud__soundBtn');
  const paintSound = (on) => {
    soundBtn.classList.toggle('is-muted', !on);
    soundBtn.setAttribute('aria-pressed', String(on));
    soundBtn.title = on ? 'Office sound on' : 'Office sound off';
  };
  soundBtn.addEventListener('click', () => paintSound(onSound?.() ?? false));

  const timeBtn = $('.hud__timeBtn');
  const paintTime = (night) => {
    timeBtn.classList.toggle('is-night', night);
    timeBtn.setAttribute('aria-pressed', String(night));
    timeBtn.title = night ? 'Switch to day' : 'Switch to night';
  };
  timeBtn.addEventListener('click', () => { sfx('tick'); onTime?.(!timeBtn.classList.contains('is-night')); });
  paintTime(document.documentElement.classList.contains('night'));

  // Statistics is a screen of its own, so opening it puts the panels that live over the office away.
  const statsBtn = $('.hud__statsBtn');
  statsBtn.addEventListener('click', () => {
    dismiss(pop);
    dismiss(board);
    dismiss(wpop);
    onStats?.(statsBtn);
  });

  // The row that was picked is handed on, so the agent's card can grow out of it.
  const pick = (agent, closePanels, row = null) => {
    sfx('tick');
    if (closePanels) { dismiss(pop); if (isPhone()) dismiss(board); }
    onPick?.(agent, row);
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
    list.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => pick(found[+b.dataset.i], true, b)));
  }
  input.addEventListener('input', drawSearch);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { const f = results()[0]; if (f) pick(f, true, list.querySelector('button')); }
    if (e.key === 'Escape') dismiss(pop);
  });
  const searchBtn = $('.hud__searchBtn');
  searchBtn.addEventListener('click', () => {
    dismiss(wpop);
    if (isOpen(pop)) { dismiss(pop); return; }
    drawSearch();
    present(pop, { from: searchBtn });
    input.focus();
    input.select();
  });

  // --- leaderboard ---------------------------------------------------------
  // The ranking is frozen while the panel is open: rebuilding it on every tick would reorder rows and
  // tear the DOM out from under whoever is reaching for one. Only the figures refresh in place.
  let ranked = [];

  // --- top workers ---------------------------------------------------------
  const weekBox = $('.week'), podium = $('.podium'), weekList = $('.week__list');
  let week = null;          // the running week, from chain.js readWeek
  let lastWinner = null;    // and who won the one before, from readEmployee
  const whole = (n) => Math.round(n).toLocaleString('en-US');
  const deskOf = (account) => roster.find((a) => a.profile?.wallet?.toLowerCase() === account);

  function buildWeek() {
    const rows = week?.rows ?? [];
    $('.week__title').textContent = week ? `Employee of the week · week ${week.week}` : 'Employee of the week';
    const left = week ? week.closesAtEpoch - Math.floor(protocol.epoch) : 0;
    $('.week__closes').textContent = !week ? '' : stopped() ? 'not finished' : left <= 0 ? 'closes at the next draw' : `closes in ${left} epoch${left === 1 ? '' : 's'}`;

    // Second, first, third: the order a podium stands in. A step nobody has earned stays empty.
    podium.innerHTML = [1, 0, 2].map((i) => {
      const row = rows[i];
      const agent = row && deskOf(row.account);
      const face = agent ? portrait(agent.root, { full: true, stand: agent.clips?.Idle }) : '';
      return `
      <button class="podium__place podium__place--${i + 1}" type="button" data-i="${i}"${row ? '' : ' disabled'}>
        ${face ? `<img src="${face}" alt="" />` : '<span class="podium__nobody"></span>'}
        <b class="podium__name">${row ? esc(agent?.profile.name ?? short(row.account)) : 'Open'}</b>
        <span class="podium__score">${row ? whole(row.score) : '—'}</span>
        <i class="podium__step">${i === 0 ? '★' : i + 1}</i>
      </button>`;
    }).join('');
    podium.querySelectorAll('.podium__place').forEach((b) => b.addEventListener('click', () => {
      const agent = deskOf(rows[+b.dataset.i]?.account);
      if (agent) pick(agent, true, b);
    }));

    // Every scored desk, with what its score is made of: the draws it was at and what it averaged.
    const lead = rows[0]?.score ?? 0;
    weekList.innerHTML = rows.map((r, i) => {
      const agent = deskOf(r.account);
      const behind = i ? ` · ${whole(lead - r.score)} behind` : '';
      return `
      <li style="--w: ${lead ? (r.score / lead) * 100 : 0}%"><button type="button" data-i="${i}"${agent === player && player ? ' class="is-me"' : ''}>
        <span class="rank rank--${i < 3 ? i + 1 : 'n'}">${i + 1}</span>
        <span class="who"><b>${esc(agent?.profile.name ?? short(r.account))}</b>
          <code>${r.days} draw${r.days === 1 ? '' : 's'} · avg ${hashrate(r.days ? r.score / r.days : 0)}${behind}</code></span>
        <span class="metric">${whole(r.score)}</span>
      </button></li>`;
    }).join('');
    weekList.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => {
      const agent = deskOf(rows[+b.dataset.i].account);
      if (agent) pick(agent, true, b);
    }));

    const bucket = protocol.pool?.buckets?.find((b) => b.symbol === 'USDC')?.usd ?? 0;
    $('.week__note').textContent = stopped()
      ? `Mining stopped on ${MINING_STOPPED}, before this week closed. It names no winner and pays no bonus.`
      : rows.length
      ? `A score is a desk's mining power, added up at each day's draw. The best desk of the week is paid 1% of the USDC bucket${bucket ? `, about ${usd(bucket * 0.01)} today` : ''}.`
      : 'No desk has been scored this week yet. A score is a desk\'s mining power, added up at each day\'s draw.';
    const last = $('.week__last');
    last.hidden = !lastWinner;
    if (lastWinner) {
      const who = deskOf(lastWinner.account)?.profile.name ?? short(lastWinner.account);
      last.textContent = `★ Week ${lastWinner.week}: ${who}, ${whole(lastWinner.score)} · +${tokenAmount(lastWinner.bonus)} ${lastWinner.symbol}`;
    }
  }

  function buildBoard() {
    if (board.hidden) return;
    boardList.hidden = sort === 'week';
    weekBox.hidden = sort !== 'week';
    if (sort === 'week') { ranked = []; buildWeek(); return; }
    const ctx = { network, elapsed };
    ranked = roster.slice().sort((a, b) => SORTS[sort].of(b.profile, ctx) - SORTS[sort].of(a.profile, ctx));
    boardList.innerHTML = ranked.map((a, i) => `
      <li><button type="button"${a === player ? ' class="is-me"' : ''}>
        <span class="rank rank--${i < 3 ? i + 1 : 'n'}">${i + 1}</span>
        <span class="who"><b>${a.profile.name}${a.profile.star ? ' <i class="star" title="Employee of the week">★</i>' : ''}</b><code>${short(a.profile.wallet)}</code></span>
        <span class="metric"></span>
      </button></li>`).join('');
    boardList.querySelectorAll('button').forEach((b, i) => b.addEventListener('click', () => pick(ranked[i], true, b)));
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
  const boardBtn = $('.hud__boardBtn');
  boardBtn.addEventListener('click', () => {
    dismiss(pop);
    dismiss(wpop);
    const opening = !isOpen(board);
    if (opening) { present(board, { from: boardBtn }); buildBoard(); } else dismiss(board);
    sfx(opening ? 'open' : 'close');
  });
  $('.board__close').addEventListener('click', () => { dismiss(board); sfx('close'); });

  return {
    /// The speaker reflects what the visitor chose last time, which the music module remembers.
    setSound: paintSound,
    setNight: paintTime,
    /// A session restored from storage, so the bar shows the address without asking to connect again.
    setWallet(s) { session = s ?? null; paintWallet(); if (!wpop.hidden) paintWpop(); },
    /// The week's race and last week's winner, whenever the floor has read them again.
    setWeek(running, winner) { week = running; lastWinner = winner; if (sort === 'week') buildBoard(); },
    setAgents(agents, me) {
      roster = agents;
      player = me ?? null;
      // Nothing to open until a wallet has taken a desk, and a button that answers nothing is worse
      // than no button.
      meBtn.hidden = !player;
      network = networkPower(agents.map((a) => a.profile));
      // Until the office is deployed the sample floor is the seat count. After that the contract is.
      if (!protocol.live) protocol.seatsTaken = agents.length;
      minersOut.textContent = `${agentCount(roster.length, holdersAmong(roster))} / ${SEATS}`;
      hashrateOut.textContent = hashrate(network);
    },
    // Called a few times a second: network power moves whenever someone upgrades their desk, so it is
    // recomputed here rather than pushed in from the card.
    tick(seconds) {
      elapsed = seconds;
      network = networkPower(roster.map((a) => a.profile));
      hashrateOut.textContent = hashrate(network);
      minersOut.textContent = `${agentCount(roster.length, holdersAmong(roster))} / ${SEATS}`;
      // There is no vault to run down, so the figure worth watching is the supply that is gone.
      vaultOut.textContent = `${compact(protocol.burned)} $${TOKEN}`;
      stopNotice.hidden = !stopped();
      const left = EPOCH_SECONDS - epochSecondsIn(seconds);
      epochOut.textContent = `${String(Math.floor(left / 3600)).padStart(2, '0')}:${String(Math.floor(left / 60) % 60).padStart(2, '0')}:${String(Math.floor(left) % 60).padStart(2, '0')}`;
      refreshBoard();
    },
  };
}
