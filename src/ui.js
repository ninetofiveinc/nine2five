// Agent profile card: a panel on the left on desktop, a sheet that slides up from the bottom on phones.
import { portrait } from './portrait.js';
import { present, dismiss, swap } from './motion.js';
import { configured } from './chain.js';
import {
  profile, power, networkPower, pending, stocks, hashrate, upgradeCost, refurbishCost, profitAt, shareOf,
  spend, dropUsd, protocol, epochLog, epochSecondsIn, LEVEL_CAP, ratedPower, DESK_NAMES, TOKEN, EPOCH_SECONDS, CONDITION_FLOOR,
  money, token, usd, usdFine, percent, shiftsText, tokenAmount, starText, stopped, STOP_NOTE,
} from './mining.js';

// Once the office is deployed the note has to say what on screen comes from it. Seats, levels,
// cards, burns and the pool do. The fifteen agents the office opens with do not: they are its own
// house agents, each under a wallet the office holds, and none of them holds a desk on chain.
export const SOURCE_NOTE = () => (stopped()
  ? `${STOP_NOTE} Seats, levels, cards and burns are still read from Elysium.`
  : protocol.live
  ? `Seats, levels, cards, burns and the pool are live on Elysium. The agents the office opens with are its own house agents: they hold no $925 and no desk on chain, so the pool pays them nothing. ${protocol.stockPool > 0 ? 'It pays only desks a holder has claimed.' : 'Nothing is paid until the reward pool is funded.'}`
  : 'Sample figures until the contracts are live.');

/// True when the office is deployed. From then on nothing on this card can be changed from here:
/// a desk is moved by its owner's wallet, in My agent, and by nobody else.
const live = configured;

const el = (html) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; };

const CARD = `
<aside id="card" class="card" hidden>
  <button class="card__close" type="button" aria-label="Close">&times;</button>
  <div class="card__grab"></div>
  <header class="card__head">
    <img class="card__photo" alt="" />
    <div class="card__id">
      <h2 class="card__name"></h2>
      <p class="card__wallet"></p>
      <p class="card__star eotw" hidden></p>
      <p class="card__status"><span class="dot"></span><span class="card__statusText"></span></p>
    </div>
  </header>

  <div class="card__focus">
    <span class="badge badge--power"><b class="card__power"></b></span>
    <span class="badge badge--level">LV <b class="card__level"></b></span>
    <button class="btn card__pnl" type="button">Share PnL</button>
  </div>

  <nav class="tabs">
    <button class="tab-btn is-on" type="button" data-pane="mining">Mining</button>
    <button class="tab-btn" type="button" data-pane="assets">Assets</button>
  </nav>

  <div class="pane" data-pane="mining">
  <section class="card__desk">
    <div class="row"><span>Desk</span><b class="card__desk-name"></b></div>
    <div class="pips card__pips"></div>
    <div class="row muted"><span>Condition</span><b class="card__condition"></b></div>
    <div class="bar"><i class="card__wear"></i></div>
  </section>

  <section class="card__grid">
    <div><span>At full condition</span><b class="card__boost"></b></div>
    <div><span>Network share</span><b class="card__share"></b></div>
    <div><span>Per epoch</span><b class="card__epochreward"></b></div>
    <div><span>Total profit</span><b class="card__profit"></b></div>
  </section>

  <section class="card__earn">
    <span>Unclaimed</span>
    <b class="card__pending"></b>
    <p class="card__rate"></p>
    <div class="bar"><i class="card__epochbar"></i></div>
    <p class="card__epoch muted"></p>
  </section>

  <button class="btn btn--primary card__upgrade" type="button"></button>
  <div class="card__actions">
    <button class="btn card__refurb" type="button"></button>
    <button class="btn card__claim" type="button">Claim</button>
  </div>
  </div>

  <div class="pane" data-pane="assets" hidden>
    <section class="card__book">
      <span>Stocks mined</span>
      <b class="card__portfolio"></b>
      <p class="card__mined"></p>
    </section>
    <ul class="holdings card__holdings"></ul>
    <div class="row log__head"><span>Last 7 epochs</span><b class="card__logTotal"></b></div>
    <ol class="log card__log"></ol>
  </div>

  <p class="card__note">Sample figures until the contracts are live.</p>
</aside>`;

export function createUI({ onShare } = {}) {
  const card = el(CARD);
  document.body.appendChild(card);
  const q = (c) => card.querySelector(`.card__${c}`);
  const parts = Object.fromEntries(['photo', 'name', 'wallet', 'star', 'statusText', 'desk-name', 'pips', 'level', 'boost',
    'power', 'share', 'epochreward', 'profit', 'pending', 'rate', 'epochbar', 'epoch', 'upgrade', 'claim', 'close',
    'portfolio', 'mined', 'holdings', 'condition', 'wear', 'refurb', 'note', 'pnl', 'log', 'logTotal']
    .map((k) => [k, q(k)]));

  // Two panes behind one card: how the agent mines, and what the mining turned into.
  card.querySelectorAll('.tab-btn').forEach((btn) => btn.addEventListener('click', () => {
    card.querySelectorAll('.tab-btn').forEach((b) => b.classList.toggle('is-on', b === btn));
    const panes = [...card.querySelectorAll('.pane')];
    swap(panes.find((p) => !p.hidden), panes.find((p) => p.dataset.pane === btn.dataset.pane));
    card.scrollTop = 0;
  }));

  let current = null;     // the selected agent
  let roster = [];
  let network = 1;
  let clock = 0;          // seconds since the page loaded, fed by tick()
  let onClose = () => {};

  let handlers = {};
  // Back into the agent it came out of, wherever they have walked to since.
  const close = () => {
    if (!current) return;
    const point = handlers.where?.(current);
    current = null;
    dismiss(card, { to: point });
    onClose();
  };
  parts.close.addEventListener('click', close);
  card.addEventListener('click', (e) => e.stopPropagation());

  // Both desk levers spend $925 back into the protocol for a bigger share of every later epoch.
  // On the sample floor only: with the office deployed these are hidden, and refuse if reached.
  parts.upgrade.addEventListener('click', () => {
    const p = current?.profile;
    const cost = p && upgradeCost(p.level);
    if (!cost || live()) return;
    spend(cost, 'upgrade');
    p.level += 1;
    network = networkPower(roster.map((a) => a.profile));
    fill(current);
    tick(clock);
  });

  parts.refurb.addEventListener('click', () => {
    const p = current?.profile;
    const cost = p && refurbishCost(p);
    if (!cost || live()) return;
    spend(cost, 'refurbish');
    p.condition = 1;
    network = networkPower(roster.map((a) => a.profile));
    fill(current);
    tick(clock);
  });

  parts.pnl.addEventListener('click', () => { if (current) onShare?.(current, parts.pnl); });

  parts.claim.addEventListener('click', () => {
    const p = current?.profile;
    if (!p || live()) return;
    p.claimed += pending(p, network, clock);
    p.sinceClaim = -clock;
    tick(clock);
  });

  function fill(agent) {
    const p = agent.profile;
    parts.note.textContent = SOURCE_NOTE();
    card.dataset.tag = p.name.split(' ')[0];   // the ghost word behind the header
    parts.photo.src = portrait(agent.root);
    parts.name.textContent = p.name;
    parts.wallet.textContent = `${p.wallet.slice(0, 6)}…${p.wallet.slice(-4)}`;
    parts['desk-name'].textContent = DESK_NAMES[p.level - 1];
    parts.level.textContent = p.level;
    parts.boost.textContent = hashrate(ratedPower(p));
    parts.pips.innerHTML = Array.from({ length: LEVEL_CAP }, (_, i) => `<i class="${i < p.level ? 'on' : ''}"></i>`).join('');
    parts.power.textContent = hashrate(power(p));
    parts.share.textContent = percent(shareOf(p, network));

    // A card describes a desk. On mainnet it does not operate one: there is no upgrading, repairing
    // or claiming for somebody else, and the owner's own controls are in My agent, behind a wallet.
    parts.upgrade.hidden = live();
    parts.refurb.parentElement.hidden = live();

    const cost = upgradeCost(p.level);
    parts.upgrade.textContent = cost === null ? 'Max level' : `Upgrade desk, ${money(cost)} $${TOKEN}`;
    parts.upgrade.disabled = cost === null;

    const refurb = refurbishCost(p);
    parts.condition.textContent = `${Math.round(p.condition * 100)}%`;
    parts.wear.style.width = `${((p.condition - CONDITION_FLOOR) / (1 - CONDITION_FLOOR)) * 100}%`;
    parts.refurb.textContent = refurb ? `Refurbish ${money(refurb)}` : 'Refurbished';
    parts.refurb.disabled = !refurb;
  }

  // Unclaimed rewards keep counting while the card is open.
  function tick(elapsed) {
    clock = elapsed;
    if (!current) return;
    const p = current.profile;
    const state = current.state === 'sit' ? ['Working', 'ok'] : ['Away from desk', 'idle'];
    parts.statusText.textContent = state[0];
    card.dataset.status = state[1];
    parts.star.textContent = starText(p);
    parts.star.hidden = !p.star;

    const share = shareOf(p, network);
    // Paid in assets, not in $925: there is no emission, only this epoch's share of the pool.
    parts.epochreward.textContent = usd(share * dropUsd());
    parts.profit.textContent = usd(profitAt(p, share, p.shifts + elapsed / EPOCH_SECONDS));

    const owed = pending(p, network, elapsed);
    parts.pending.textContent = usdFine(owed);
    parts.rate.textContent = `${usd(share * dropUsd() / 24)} per hour`;
    parts.claim.disabled = owed < 0.01;

    const book = stocks(p, share);
    parts.portfolio.textContent = usd(book.reduce((s, h) => s + h.value, 0));
    parts.mined.textContent = `${shiftsText(p.shifts)} worked, one stock dropped per epoch`;
    parts.holdings.innerHTML = book.map((h) => `
      <li>
        <span class="tick">${h.symbol}</span>
        <div class="hname"><b>${h.name}</b><small>${protocol.live ? tokenAmount(h.shares) : h.shares.toFixed(3)} ${h.symbol}</small></div>
        <div class="hval"><b>${protocol.live ? usdFine(h.value) : usd(h.value)}</b><small class="${h.change >= 0 ? 'up' : 'down'}">${h.change >= 0 ? '+' : ''}${h.change.toFixed(2)}%</small></div>
      </li>`).join('');

    // Line by line, so the total above is something you can check rather than take on trust.
    const log = epochLog(p, share);
    parts.logTotal.textContent = usd(log.reduce((s, r) => s + r.usd, 0));
    const rows = log.map((r) => `
      <li><span class="log__ep">#${Math.max(1, Math.floor(protocol.epoch) - 1 - r.ago)}</span>
        <span class="tick">${r.symbol}</span><small>${r.amount.toFixed(r.symbol === 'USDC' ? 2 : 4)} ${r.symbol}</small>
        <b>+${usd(r.usd)}</b></li>`).join('');
    if (parts.log.innerHTML !== rows) parts.log.innerHTML = rows;

    const into = epochSecondsIn(p.sinceClaim + elapsed);
    parts.epochbar.style.width = `${(into / EPOCH_SECONDS) * 100}%`;
    const left = EPOCH_SECONDS - into;
    parts.epoch.textContent = `Epoch settles in ${String(Math.floor(left / 3600)).padStart(2, '0')}:${String(Math.floor(left / 60) % 60).padStart(2, '0')}:${String(Math.floor(left) % 60).padStart(2, '0')}`;
  }

  return {
    setAgents(agents) {
      roster = agents;
      // Keep any profile already in play, so editing your character does not reset your level.
      agents.forEach((a) => { a.profile ??= profile(a.seed); if (a.nickname) a.profile.name = a.nickname; });
      network = networkPower(agents.map((a) => a.profile));
    },
    /// `from` is where on screen the card grows out of: the agent that was tapped, or the row of the
    /// list it was picked from. Picking a second agent while a card is open refills it in place.
    select(agent, opts = {}) {
      handlers = opts;
      onClose = opts.onClose ?? (() => {});
      current = agent;
      fill(agent);
      present(card, { from: opts.from ?? null });
    },
    close,
    tick,
    get selected() { return current; },
  };
}
