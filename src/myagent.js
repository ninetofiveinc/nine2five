// "My agent": the player's own miner. Total profit leads, a chart shows how it got there, and the two
// levers are the desk - upgrade it, and keep it in condition. Both spend $925 back into the protocol.
import { clone as skeletonClone } from 'three/addons/utils/SkeletonUtils.js';
import { createTurntable } from './turntable.js';
import { createChart } from './chart.js';
import {
  power, pending, networkPower, stocks, hashrate, upgradeCost, refurbishCost, profitAt, profitSeries, shareOf,
  spend, dropUsd, protocol, LEVEL_CAP, levelSlots, tierSlots, DESK_NAMES, TOKEN, EPOCH_SECONDS, FRAMES,
  POOL_PER_WEEK, CONDITION_FLOOR, SEATS, CARDS, card, ratedPower, refurbishPayback, HOLD_AMOUNT,
  money, token, usd, usdFine, usdShort, compact, percent, shiftsText, paidFrom, tokenAmount, starText, stopped, STOP_NOTE,
} from './mining.js';
import { buildCard } from './gpu.js';
import { sfx } from './sfx.js';
import { present, dismiss, isOpen } from './motion.js';
import { SKIN_TONES, setSkin } from './skin.js';
import { SOURCE_NOTE } from './ui.js';
import { short } from './wallet.js';
import {
  configured, approveIfNeeded, held, tokens, readAgent, readDrops, claimDrop, watchCommand,
  upgrade as chainUpgrade, fitCard as chainFitCard, refurbish as chainRefurbish,
} from './chain.js';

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
          <p class="me__star eotw" hidden></p>
          <div class="me__acts">
            <button class="btn me__find" type="button">Find on map</button>
            <button class="btn me__edit" type="button">Edit character</button>
            <button class="btn btn--primary me__pnl" type="button">Share PnL</button>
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
          <div class="row muted"><span>Paid in</span><b class="me__paidIn"></b></div>
          <div class="row muted"><span>Next level</span><b class="me__next"></b></div>
          <button class="btn btn--primary me__upgrade" type="button"></button>
        </section>

        <section>
          <div class="row"><span>Graphics card</span><b class="me__cardName"></b></div>
          <p class="gpu__tier me__cardTier"></p>
          <div class="gpu__stage">
            <canvas class="me__cardCanvas"></canvas>
            <span class="sheet__hint">Drag to turn</span>
          </div>
          <nav class="gpu__picks me__cardPicks"></nav>
          <dl class="gpu__spec me__cardSpec"></dl>
          <p class="gpu__note me__cardNote"></p>
          <button class="btn btn--primary me__cardFit" type="button"></button>
        </section>

        <section>
          <div class="row"><span>Condition</span><b class="me__condition"></b></div>
          <div class="bar"><i class="me__wear"></i></div>
          <p class="me__wearNote"></p>
          <button class="btn me__refurb" type="button"></button>
          <p class="card__note me__payback"></p>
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
          <div class="row"><span>Assets mined</span><b class="me__stockTotal"></b></div>
          <ul class="holdings me__holdings"></ul>
          <div class="drops" hidden>
            <div class="row"><span>Waiting to be pulled</span><b class="me__dropTotal"></b></div>
            <ul class="holdings me__drops"></ul>
            <p class="card__note me__dropNote"></p>
          </div>
        </section>

        <section>
          <div class="row"><span>Protocol</span><b class="me__epoch"></b></div>
          <div class="me__grid me__pools">
            <div><span>Pool this epoch</span><b class="me__emission"></b></div>
            <div><span>Pool on hand</span><b class="me__vault"></b></div>
            <div><span>Stock pool</span><b class="me__pool"></b></div>
            <div><span>Burned to date</span><b class="me__burned"></b></div>
          </div>
          <p class="me__sink"></p>
        </section>

        <section>
          <div class="row"><span>Watch from a terminal</span><button class="btn me__watchCopy" type="button">Copy</button></div>
          <pre class="watch"><code class="me__watchCmd"></code></pre>
          <p class="card__note">Reads only. The key is your public address &mdash; nothing here can sign, and nothing in Nine2Five will ever ask you to paste a private key.</p>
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

export function createMyAgent({ onEdit, onFind, onShare } = {}) {
  const wrap = el(MARKUP);
  document.body.appendChild(wrap);
  const $ = (s) => wrap.querySelector(s);
  const parts = Object.fromEntries(['name', 'wallet', 'rank', 'star', 'desk', 'pips', 'next', 'upgrade', 'power',
    'share', 'epochreward', 'held', 'pending', 'claim', 'holdings', 'stockTotal', 'total', 'window',
    'frames', 'chart', 'canvas', 'skinName', 'swatches', 'edit', 'find', 'condition', 'wear', 'wearNote',
    'refurb', 'epoch', 'emission', 'vault', 'pool', 'burned', 'sink', 'note',
    'paidIn', 'cardName', 'cardTier', 'cardCanvas', 'cardPicks', 'cardSpec', 'cardNote', 'cardFit',
    'drops', 'dropTotal', 'dropNote', 'payback', 'watchCmd', 'watchCopy', 'pnl']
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

  // The card picker gets its own small stage. A card is drawn from code rather than loaded, so it
  // animates from a per-frame callback instead of a clip. `viewing` is whatever the spec sheet is
  // describing, which is not always what is fitted: comparing before spending is the point.
  const cardStage = createTurntable(parts.cardCanvas);
  let cardModel = null;
  let viewing = 0;

  function showCard(i) {
    const old = cardModel;
    cardModel = buildCard(CARDS[i]);
    // Looked down on, because the fans are on top and they are the whole tell.
    cardStage.show(cardModel.group, null, { onTick: (dt) => cardModel.update(dt), elevate: 0.46 });
    old?.dispose();
  }

  parts.cardPicks.innerHTML = CARDS.map((c, i) => `
    <button class="pick" type="button" data-i="${i}"><b>${c.name}</b><small>${hashrate(c.power)}</small></button>`).join('');
  parts.cardPicks.querySelectorAll('.pick').forEach((b) => b.addEventListener('click', () => {
    viewing = +b.dataset.i;
    sfx('tick');
    showCard(viewing);
    draw();
  }));

  parts.frames.innerHTML = Object.keys(FRAMES).map((k) => `<button class="chip${k === frame ? ' is-on' : ''}" type="button" data-frame="${k}">${k}</button>`).join('');
  parts.frames.querySelectorAll('.chip').forEach((b) => b.addEventListener('click', () => {
    frame = b.dataset.frame;
    parts.frames.querySelectorAll('.chip').forEach((c) => c.classList.toggle('is-on', c === b));
    draw(true);
  }));

  parts.watchCopy.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(parts.watchCmd.textContent);
      parts.watchCopy.textContent = 'Copied';
    } catch {
      parts.watchCopy.textContent = 'Select it and copy';   // no clipboard on http, or refused
    }
    setTimeout(() => { parts.watchCopy.textContent = 'Copy'; }, 2000);
  });

  parts.edit.addEventListener('click', () => { close(); onEdit?.(); });
  parts.find.addEventListener('click', () => { close(); onFind?.(me); });
  parts.pnl.addEventListener('click', () => { if (me) onShare?.(me, parts.pnl); });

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

  // --- the levers ----------------------------------------------------------
  // Each one is a transaction once the office is on chain, and a move of the sample figures before
  // it. The local branch is not a stand-in for the chain: it is how the loop can be judged at all
  // while $925 does not exist yet.
  const REASONS = {
    HoldTooLow: 'Your wallet no longer holds enough $925.',
    AtLevelCap: 'This desk is already on the top tier.',
    NoSeat: 'That wallet has no desk on the floor.',
    NothingToClaim: 'There is nothing to claim yet.',
    'wrong-account': 'Your wallet is on a different account from the one that holds this desk.',
    'wrong-chain': 'Your wallet has to be on Elysium to do that.',
    'no-wallet': 'Reconnect your wallet to do that.',

    BadInput: 'The office turned that down.',
  };
  const reason = (err) => {
    const hit = Object.keys(REASONS).find((k) => String(err?.message ?? '').includes(k));
    if (hit) return REASONS[hit];
    return /user rejected|denied/i.test(err?.message ?? '') ? 'You turned that signature down.' : 'That transaction did not go through.';
  };

  // What the wallet said last, held on screen for a few seconds: the note under the sheet is
  // otherwise rewritten on every tick, and a refusal that lasts a tenth of a second is no message.
  let notice = '';
  let noticeUntil = 0;
  const say = (text) => { notice = text; noticeUntil = performance.now() + 8000; };

  // While a lever is with the wallet its three buttons belong to it. Without this the next tick
  // repainted the pressed button as live again, and a second press was a second transaction.
  let busy = false;
  const setLever = (btn, label, disabled) => { if (busy) return; btn.textContent = label; btn.disabled = disabled; };

  /// Why this wallet cannot pay a fee right now, or '' if it can. Only asked once the office is on
  /// chain, where the fee is real $925 burned out of the wallet: it has to hold the fee, and it has
  /// to still hold a seat's worth afterwards - a desk whose owner falls under the hold can be taken
  /// by anyone, so a lever that would cost the seat is refused here rather than regretted later.
  const blocked = (cost) => {
    const have = me?.profile.held ?? 0;
    if (!configured() || !cost) return '';
    // Nothing is paid any more, so nobody is invited to burn $925 on a desk.
    if (stopped()) return 'Mining has stopped';
    if (have < cost) return `Needs ${money(cost)} $${TOKEN}, wallet holds ${money(have)}`;
    if (have - cost < HOLD_AMOUNT) return `Hold ${money(Math.ceil(HOLD_AMOUNT + cost - have))} more $${TOKEN} first`;
    return '';
  };

  /// Run a lever. `onChain` signs; `local` moves the sample state. `cost` in whole $925 is approved
  /// first, because every sink pulls the fee rather than being sent it.
  async function lever(btn, { onChain, local, cost = 0, approve = cost }) {
    const p = me?.profile;
    if (!p || busy) return;
    if (!configured()) { sfx('spend'); local(); draw(true); return; }
    // On chain a desk moves for its owner's wallet and nothing else: no address, no lever.
    if (!me.address || blocked(cost)) return;

    btn.textContent = 'Confirm in your wallet...';
    btn.disabled = true;
    busy = true;
    try {
      sfx('spend');
      if (approve > 0) await approveIfNeeded(me.address, BigInt(Math.ceil(approve)) * 10n ** 18n);
      await onChain();
      // The chain is the truth once it exists, so the desk and the wallet are re-read, not guessed.
      const [a, balance] = await Promise.all([readAgent(me.address), held(me.address)]);
      p.level = a.level;
      p.gpu = a.card;
      p.condition = Number(a.condition) / 1e18;
      p.held = tokens(balance);
    } catch (err) {
      say(reason(err));
    } finally {
      busy = false;
      draw(true);
    }
  }

  parts.upgrade.addEventListener('click', () => {
    const p = me?.profile;
    const cost = p && upgradeCost(p.level);
    if (!cost) return;
    lever(parts.upgrade, {
      cost,
      onChain: () => chainUpgrade(me.address),
      local: () => { spend(cost, 'upgrade'); p.level += 1; },
    });
  });

  parts.cardFit.addEventListener('click', () => {
    const p = me?.profile;
    if (!p || viewing === (p.gpu ?? 0)) return;
    const cost = CARDS[viewing].cost;
    lever(parts.cardFit, {
      cost,
      onChain: () => chainFitCard(me.address, viewing),
      local: () => { spend(cost, 'card'); p.gpu = viewing; },
    });
  });

  parts.refurb.addEventListener('click', () => {
    const p = me?.profile;
    const cost = p && refurbishCost(p);
    if (!cost) return;
    lever(parts.refurb, {
      cost,
      // The contract prices a refurbishment to the wei and the second: the figure here is rounded
      // to a whole token, and the desk goes on wearing while the wallet is being read. An allowance
      // for exactly what was printed comes up short about half the time, so it is given headroom.
      approve: Math.ceil(cost * 1.05) + 1,
      onChain: () => chainRefurbish(me.address),
      local: () => { spend(cost, 'refurbish'); p.condition = 1; },
    });
  });

  // --- stock drops ---------------------------------------------------------
  // What the publisher has committed to this address and nobody has pulled yet. The proofs come
  // from a static file; the contract checks each one against the live root. Only shown once the
  // drops contract exists - before that the list above is sample data and there is nothing to pull.
  let pulling = false;
  const dropAmount = tokenAmount;

  // parts.drops is the list; the section around it is what is shown and hidden. They were taken for
  // each other, so the section never appeared and the first real drop threw instead of listing.
  const dropBox = parts.drops.closest('.drops');
  // What the pool has really paid this desk, asset by asset, valued at the pool's own prices. Once
  // there is any, it is what the panel reports: draw() shows it in place of the model's estimate.
  let paidOut = null;
  let reopen = 0;
  const WAIT_NOTE = 'These open at';

  async function refreshDrops() {
    if (!configured() || !me?.address) { dropBox.hidden = true; paidOut = null; return; }
    let paid = [];
    try { paid = await readDrops(me.address, { settled: true }); } catch { paid = []; }
    paidOut = paidFrom(paid);
    // The same figures go on the profile, which is what the card, the list and the statistics read.
    Object.assign(me.profile, { paid: paidOut, claimed: paidOut ? paidOut.earned - paidOut.owed : 0 });
    const rows = paid.filter((r) => r.outstanding > 0n);
    dropBox.hidden = !rows.length;
    if (!rows.length) return;

    // A drop published in the last half hour cannot be pulled yet. The row says when it can, the
    // button waits, and the list is read again once the time has come.
    const opens = Math.max(0, ...rows.map((r) => r.opensAt ?? 0));
    const waiting = opens > Date.now();
    const clock = new Date(opens).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    clearTimeout(reopen);
    if (waiting) reopen = setTimeout(refreshDrops, opens - Date.now() + 5000);
    if (waiting || parts.dropNote.textContent.startsWith(WAIT_NOTE)) {
      parts.dropNote.textContent = waiting ? `${WAIT_NOTE} ${clock}. A new drop waits 30 minutes on chain before it can be pulled.` : '';
    }

    parts.dropTotal.textContent = `${rows.length} asset${rows.length === 1 ? '' : 's'}`;
    parts.drops.innerHTML = rows.map((r, i) => `
      <li>
        <span class="tick">${r.symbol}</span>
        <div class="hname"><b>${r.name}</b><small>${waiting ? `opens ${clock}` : 'earned, not yet pulled'}</small></div>
        <button class="btn btn--primary drops__pull" type="button" data-i="${i}"${waiting ? ' disabled' : ''}>Pull ${dropAmount(r.amount)}</button>
      </li>`).join('');

    parts.drops.querySelectorAll('.drops__pull').forEach((b) => b.addEventListener('click', async () => {
      if (pulling) return;
      pulling = true;
      const row = rows[+b.dataset.i];
      const label = b.textContent;
      b.disabled = true;
      b.textContent = 'Confirm...';
      try {
        await claimDrop(me.address, row);
        parts.dropNote.textContent = `Pulled ${dropAmount(row.amount)} ${row.symbol}.`;
      } catch (err) {
        parts.dropNote.textContent = reason(err);
        b.textContent = label;
        b.disabled = false;
      } finally {
        pulling = false;
      }
      refreshDrops();
    }));
  }

  // The office has nothing to pay out, so there is no transaction behind this button: it settles
  // the sample figure so the loop can be felt before the chain exists. What an agent is really owed
  // arrives as assets in StockDrop, and is pulled from the section below.
  parts.claim.addEventListener('click', () => {
    if (!me || configured()) return;
    me.profile.claimed += pending(me.profile, network, elapsed);
    me.profile.sinceClaim = -elapsed;
    draw(true);
  });

  // The previews keep turning while the sheet shrinks away, and stop only once it is gone.
  const close = () => {
    if (!isOpen(wrap)) return;
    sfx('close');
    dismiss(wrap, { done: () => { stage.stop(); cardStage.stop(); } });
  };
  $('.sheet__close').addEventListener('click', close);
  wrap.addEventListener('click', (e) => { if (e.target === wrap) close(); });   // click the backdrop
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && !wrap.hidden) close(); });

  // draw() runs several times a second. Markup is written only when it changes, so a badge is not
  // torn down and rebuilt under the pointer.
  const setMarkup = (node, html) => { if (node.dataset.markup !== html) { node.innerHTML = html; node.dataset.markup = html; } };

  let chartAt = -99;
  function draw(redrawChart = false) {
    if (!me) return;
    parts.note.textContent = performance.now() < noticeUntil ? notice : SOURCE_NOTE();
    const p = me.profile;
    network = networkPower(roster.map((a) => a.profile));
    const mine = power(p);
    const share = shareOf(p, network);
    const rank = roster.filter((a) => power(a.profile) > mine).length + 1;

    parts.name.textContent = p.name;
    // Always shortened: a full 42-character address wraps and shoves the whole column out of shape.
    parts.wallet.textContent = short(me.address ?? p.wallet);
    parts.rank.textContent = `Rank ${rank} of ${roster.length} by mining power`;
    parts.star.textContent = starText(p);
    parts.star.hidden = !p.star;

    // Lifetime profit leads; the chart below shows only what the chosen window added.
    const worked = p.shifts + elapsed / EPOCH_SECONDS;
    parts.total.textContent = usd(profitAt(p, share, worked));
    const series = profitSeries(p, share, frame, elapsed);
    const base = series[0].usd;
    parts.window.textContent = `${usd(series.at(-1).usd - base)} earned in the last ${frame === 'ALL' ? shiftsText(p.shifts) : frame.toLowerCase()}`;
    // Redrawing the plot ten times a second is wasted work and fights the pointer, so it lags behind.
    if (redrawChart || elapsed - chartAt > 1) {
      chartAt = elapsed;
      chart.update(series.map((pt) => ({ t: pt.t, usd: pt.usd - base })));
    }

    parts.desk.textContent = `${DESK_NAMES[p.level - 1]}, level ${p.level}`;
    parts.pips.innerHTML = Array.from({ length: LEVEL_CAP }, (_, i) => `<i class="${i < p.level ? 'on' : ''}"></i>`).join('');
    const cost = upgradeCost(p.level);
    const fitted = card(p);
    // A level is a licence, not a speed, so what it buys is a list of tickers rather than a figure.
    // A stock that is waiting to be registered is named and badged, never passed off as paid today.
    // The labels are the catalogue's own constants, so they are safe to set as markup.
    const line = (s) => (s.state === 'soon' ? `${s.label} <span class="soon">Soon</span>` : s.label);
    setMarkup(parts.paidIn, levelSlots(p.level).map(line).join(', '));
    setMarkup(parts.next, cost === null ? 'At the cap' : `${DESK_NAMES[p.level]}, adds ${tierSlots(p.level + 1).map(line).join(', ')}`);
    setLever(parts.upgrade, cost === null ? 'Max level reached' : blocked(cost) || `Upgrade for ${money(cost)} $${TOKEN}`,
      cost === null || Boolean(blocked(cost)));

    // The card: what is fitted up top, what the sheet below is describing, and the gap between them.
    const shown = CARDS[viewing];
    parts.cardName.textContent = fitted.name;
    parts.cardTier.textContent = fitted.tier;
    parts.cardPicks.querySelectorAll('.pick').forEach((b, i) => {
      b.classList.toggle('is-on', i === viewing);
      b.classList.toggle('is-fitted', i === (p.gpu ?? 0));
    });
    // Speed is quoted at this desk's own level, because that is the figure the player actually gets.
    parts.cardSpec.innerHTML = [
      ['Rated speed', hashrate(shown.power)],
      ['Against fitted', `${(shown.power / fitted.power).toFixed(2)}×`],
      ['Core clock', `${money(shown.clock)} MHz`],
      ['Memory', shown.memory],
      ['Bandwidth', `${shown.bandwidth} GB/s`],
      ['Fans', `${shown.fans}`],
      ['Power draw', `${shown.draw} W`],
      ['Desk wear', `${(shown.wear * 100).toFixed(1)}% an epoch`],
    ].map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('');
    parts.cardNote.textContent = shown.note;
    const alreadyFitted = viewing === (p.gpu ?? 0);
    const fitBlocked = alreadyFitted ? '' : blocked(shown.cost);
    setLever(parts.cardFit, alreadyFitted ? `${shown.name} is fitted`
      : fitBlocked || (shown.cost ? `Fit ${shown.name} for ${money(shown.cost)} $${TOKEN}` : `Fit ${shown.name}`),
    alreadyFitted || Boolean(fitBlocked));

    const refurb = refurbishCost(p);
    parts.condition.textContent = `${Math.round(p.condition * 100)}%`;
    parts.wear.style.width = `${((p.condition - CONDITION_FLOOR) / (1 - CONDITION_FLOOR)) * 100}%`;
    parts.wearNote.textContent = p.condition >= 0.999
      ? `As good as new. The ${fitted.name} wears it ${(fitted.wear * 100).toFixed(1)}% an epoch from here.`
      : `A worn desk mines less: ${hashrate(mine)} instead of ${hashrate(ratedPower(p))}.`;
    setLever(parts.refurb, refurb ? blocked(refurb) || `Refurbish for ${money(refurb)} $${TOKEN}` : 'Nothing to refurbish',
      !refurb || Boolean(blocked(refurb)));
    // What the bill actually buys, at the floor as it stands. The answer moves every time somebody
    // else fits a card or leaves, which is the reason to come back and look.
    const back = refurbishPayback(p, network);
    parts.payback.textContent = back === null ? ''
      : back === Infinity ? 'At this floor it would not earn the cost back.'
        : `Pays for itself in ${back < 1 ? 'under an epoch' : `${back.toFixed(1)} epochs`} at the floor's current power.`;

    parts.power.textContent = hashrate(mine);
    parts.share.textContent = percent(share);
    // Paid in assets, not in $925: there is no emission, only this epoch's share of the pool.
    parts.epochreward.textContent = usd(share * dropUsd());
    parts.held.textContent = money(p.held);

    const owed = pending(p, network, elapsed);
    parts.pending.textContent = usdFine(owed);
    parts.claim.disabled = owed < 0.01;
    // On chain there is nothing behind this button: what is really owed is pulled, asset by asset,
    // from the list below it.
    parts.claim.hidden = configured();

    // A desk the pool has paid is shown what it was paid; only a desk with nothing on chain yet is
    // shown the model's estimate.
    if (paidOut) {
      parts.total.textContent = usd(paidOut.earned);
      parts.pending.textContent = usdFine(paidOut.owed);
      parts.stockTotal.textContent = usd(paidOut.earned);
      parts.holdings.innerHTML = paidOut.rows.map((r) => `
      <li>
        <span class="tick">${r.symbol}</span>
        <div class="hname"><b>${r.name}</b><small>${dropAmount(r.earned)} ${r.symbol}</small></div>
        <div class="hval"><b>${usdFine(r.earned * r.price)}</b><small>${r.outstanding > 0n ? 'to pull' : 'pulled'}</small></div>
      </li>`).join('');
    } else {
      const book = stocks(p, share);
      parts.stockTotal.textContent = usd(book.reduce((s, h) => s + h.value, 0));
      parts.holdings.innerHTML = book.map((h) => `
      <li>
        <span class="tick">${h.symbol}</span>
        <div class="hname"><b>${h.name}</b><small>${h.shares.toFixed(3)} ${h.symbol}</small></div>
        <div class="hval"><b>${usd(h.value)}</b><small class="${h.change >= 0 ? 'up' : 'down'}">${h.change >= 0 ? '+' : ''}${h.change.toFixed(2)}%</small></div>
      </li>`).join('');
    }

    parts.epoch.textContent = `Epoch ${money(Math.floor(protocol.epoch))}`;
    parts.emission.textContent = usd(dropUsd());
    parts.vault.textContent = usd(protocol.stockPool);
    parts.pool.textContent = usd(protocol.stockPool);
    parts.burned.textContent = `${compact(protocol.burned)} $${TOKEN}`;
    parts.sink.textContent = `${SEATS} seats on the floor, ${protocol.seatsTaken} taken. Every $${TOKEN} spent on a desk is burned outright: the office holds nothing and pays nothing. ${stopped() ? STOP_NOTE : `Agents are paid in real assets, out of a pool topped up with ${usd(POOL_PER_WEEK)} a week.`}`;

    // The watcher runs against a wallet. On the headless ?guest=1 route there is no connected
    // address, so the generated one stands in and the command still reads as it will in the wild.
    parts.watchCmd.textContent = watchCommand(me.address ?? p.wallet);

    const tone = SKIN_TONES.find((t) => t.hex === me.skin) ?? SKIN_TONES.at(-1);
    parts.skinName.textContent = tone.name;
    parts.swatches.querySelectorAll('.swatch').forEach((b, i) => b.classList.toggle('is-on', SKIN_TONES[i] === tone));
  }

  return {
    setAgents(agents, player) { roster = agents; me = player; },
    open(from = null) {
      if (!me || isOpen(wrap)) return;
      present(wrap, { from, box: wrap.querySelector('.sheet__box') });
      sfx('open');
      // The sheet opens on whatever is fitted, so the first thing it describes is what you own.
      viewing = me.profile.gpu ?? 0;
      draw(true);      // fill the body first so the preview column has its final height
      mount(me);
      showCard(viewing);
      stage.start();
      cardStage.start();
      parts.dropNote.textContent = '';
      refreshDrops();      // a chain read, so it fills in after the panel is already up
    },
    close,
    tick(seconds) { elapsed = seconds; if (!wrap.hidden) draw(); },
    get isOpen() { return isOpen(wrap); },
    get player() { return me; },
  };
}
