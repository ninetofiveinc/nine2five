// The gate you pass through before the office: connect a wallet, then build an agent.
// Shown full screen on a first visit, and reusable later as an edit panel over the map.
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as skeletonClone } from 'three/addons/utils/SkeletonUtils.js';
import { createTurntable } from './turntable.js';
import { SKIN_TONES, setSkin } from './skin.js';
import { connect, onWallets, remembered, rescan, short, wallets } from './wallet.js';
import { BRAND, TOKEN, HOLD_TO_CREATE, SUPPLY, HOLD_AMOUNT, money } from './mining.js';
import { configured, held, tokens, claimSeat, setLook, readAgent } from './chain.js';

const NICK_OK = /^[\p{L}\p{N} _.-]{2,16}$/u;
const keyFor = (address) => `nine2five.agent.${(address ?? '').toLowerCase()}`;

export const loadCharacter = (address) => {
  try { return JSON.parse(localStorage.getItem(keyFor(address))) || null; } catch { return null; }
};
const saveCharacter = (address, v) => {
  try { localStorage.setItem(keyFor(address), JSON.stringify(v)); } catch { /* private mode */ }
};

const el = (html) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; };

const MARKUP = `
<div class="gate" hidden>
  <div class="gate__inner">
    <header class="gate__head">
      <img class="gate__mark" src="/mark.png" alt="" />
      <h1 class="gate__title">${BRAND}</h1>
      <p class="gate__sub">Your agent works the nine to five. You keep the output.</p>
    </header>

    <section class="gate__connect">
      <div class="gate__connectBox">
        <p class="gate__lead">Connect a wallet to put an agent on the floor.</p>
        <p class="gate__need">Creating an agent needs <b>${money(SUPPLY * HOLD_TO_CREATE)} $${TOKEN}</b> held in your wallet, which is ${(HOLD_TO_CREATE * 100).toFixed(1)}% of supply. Nothing is deposited and nothing is locked.</p>
        <div class="gate__wallets"></div>
        <p class="gate__err" hidden></p>
      </div>
    </section>

    <div class="gate__cols" hidden>
      <div class="gate__stage">
        <canvas class="gate__canvas"></canvas>
        <button class="gate__arrow gate__prev" type="button" aria-label="Previous character">&#8249;</button>
        <button class="gate__arrow gate__next" type="button" aria-label="Next character">&#8250;</button>
        <span class="gate__count"></span>
        <span class="sheet__hint">Drag to turn</span>
      </div>
      <form class="gate__form">
        <p class="gate__who"></p>
        <p class="gate__held" hidden></p>
        <label class="gate__label">Nickname
          <input class="gate__nick" type="text" maxlength="16" autocomplete="off" spellcheck="false" placeholder="How the office knows you" />
        </label>
        <p class="gate__nickErr" hidden></p>

        <div class="gate__field">
          <div class="row"><span>Skin tone</span><b class="gate__skinName"></b></div>
          <div class="swatches gate__swatches"></div>
        </div>

        <div class="gate__field">
          <div class="row"><span>Character</span><b class="gate__charName"></b></div>
        </div>

        <button class="btn btn--primary gate__go" type="submit">Enter the office</button>
        <button class="btn gate__cancel" type="button" hidden>Cancel</button>
      </form>
    </div>
  </div>
</div>`;

export function createCreator(cast) {
  const wrap = el(MARKUP);
  document.body.appendChild(wrap);
  const $ = (s) => wrap.querySelector(s);
  const connectStep = $('.gate__connect'), buildStep = $('.gate__cols');
  const nick = $('.gate__nick'), nickErr = $('.gate__nickErr'), connectErr = $('.gate__err');
  const go = $('.gate__go'), cancel = $('.gate__cancel');
  const stage = createTurntable($('.gate__canvas'));
  // Same hook the profile panel carries: the preview turns by itself, so a headless shot of it
  // catches whatever angle it happened to be at - usually the back of someone's head.
  if (new URLSearchParams(location.search).has('dbg')) window.__faceGate = (a = 0) => stage.face(a);
  const loader = new GLTFLoader();
  const cache = new Map();
  const tones = SKIN_TONES.filter((t) => t.hex !== null);

  let index = 0;
  let skin = tones[2].hex;
  let session = null;
  let resolve = null;
  let seated = false;    // this wallet already has a desk on chain, so changes are setLook

  $('.gate__swatches').innerHTML = tones.map((t, i) => `
    <button type="button" data-i="${i}" title="${t.name}" class="swatch"
      style="background:#${t.hex.toString(16).padStart(6, '0')}"></button>`).join('');

  const load = (name) => {
    if (!cache.has(name)) cache.set(name, loader.loadAsync(`/${cast.dir}/${name}.gltf`));
    return cache.get(name);
  };

  async function showCurrent({ keepAngle = false } = {}) {
    const name = cast.names[index];
    $('.gate__count').textContent = `${index + 1} / ${cast.names.length}`;
    $('.gate__charName').textContent = name.replace(/^[MW]_/, '').replace(/_/g, ' ');
    const gltf = await load(name);
    if (cast.names[index] !== name) return;             // someone clicked on past this one
    const model = skeletonClone(gltf.scene);
    model.scale.setScalar(cast.scale);
    setSkin(model, skin);
    stage.show(model, gltf.animations.find((a) => a.name === 'Idle') ?? gltf.animations[0], { keepAngle });
    paintTone();
  }

  function paintTone() {
    const tone = tones.find((t) => t.hex === skin) ?? tones[0];
    $('.gate__skinName').textContent = tone.name;
    wrap.querySelectorAll('.gate__swatches .swatch').forEach((b, i) => b.classList.toggle('is-on', tones[i] === tone));
  }

  const step = (by) => { index = (index + by + cast.names.length) % cast.names.length; showCurrent(); };
  $('.gate__prev').addEventListener('click', () => step(-1));
  $('.gate__next').addEventListener('click', () => step(1));
  addEventListener('keydown', (e) => {
    if (wrap.hidden || buildStep.hidden) return;
    if (e.key === 'ArrowLeft') step(-1);
    if (e.key === 'ArrowRight') step(1);
  });
  wrap.querySelectorAll('.gate__swatches .swatch').forEach((b) => b.addEventListener('click', () => {
    skin = tones[+b.dataset.i].hex;
    showCurrent({ keepAngle: true });
  }));
  nick.addEventListener('input', () => { nickErr.hidden = true; });

  // --- step 1: the wallet ---------------------------------------------------
  // One button per installed wallet rather than one button for "the" wallet. See src/wallet.js:
  // window.ethereum is a single slot, so a floor where everyone has two extensions would otherwise
  // reach whichever one loaded last.
  const walletBox = $('.gate__wallets');

  // The name comes from an extension, so it is escaped rather than trusted into innerHTML.
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  function paintWallets() {
    const list = wallets();
    if (!list.length) {
      walletBox.innerHTML = '<p class="gate__none">No browser wallet found. Install one — MetaMask,'
        + ' Rabby, OKX or any EVM wallet — to put an agent on the floor.</p>';
      return;
    }
    walletBox.innerHTML = list.map((w) => `
      <button class="btn gate__walletBtn" type="button" data-rdns="${esc(w.rdns)}">
        ${w.icon ? `<img src="${esc(w.icon)}" alt="" />` : ''}<span>${esc(w.name)}</span>
      </button>`).join('');
  }

  walletBox.addEventListener('click', async (e) => {
    const btn = e.target.closest('.gate__walletBtn');
    if (!btn || btn.disabled) return;
    connectErr.hidden = true;
    walletBox.querySelectorAll('.gate__walletBtn').forEach((b) => { b.disabled = true; });
    try {
      session = await connect(btn.dataset.rdns);
      toBuildStep();
    } catch (err) {
      connectErr.textContent = err?.message === 'no-wallet'
        ? 'That wallet did not respond. Try another one.'
        : 'That connection was refused. Try again.';
      connectErr.hidden = false;
    } finally {
      walletBox.querySelectorAll('.gate__walletBtn').forEach((b) => { b.disabled = false; });
    }
  });

  // A wallet can announce itself after the gate is on screen, so the list is repainted rather than
  // read once. Cheaper and more honest than waiting a fixed number of milliseconds for all of them.
  onWallets(paintWallets);
  paintWallets();
  rescan();

  // --- step 2: the character ------------------------------------------------
  function toBuildStep({ editing = false, force = false } = {}) {
    const existing = loadCharacter(session?.address);
    if (existing && !editing && !force) { finish(existing); return; }   // already has an agent: straight in

    connectStep.hidden = true;
    buildStep.hidden = false;
    $('.gate__title').textContent = editing ? 'Edit your agent' : 'Create your agent';
    $('.gate__sub').textContent = editing ? 'Change how your agent looks on the floor.' : 'Pick who works your shift.';
    $('.gate__who').textContent = session ? `Wallet ${short(session.address)}` : '';
    go.textContent = editing ? 'Save changes' : 'Enter the office';
    cancel.hidden = !editing;

    index = Math.max(0, cast.names.indexOf(existing?.model ?? cast.names[0]));
    skin = existing?.skin ?? tones[2].hex;
    nick.value = existing?.nickname ?? '';
    nickErr.hidden = true;
    stage.start();
    showCurrent();
    checkHold();
    if (!existing) setTimeout(() => nick.focus(), 60);
  }

  // --- the hold -------------------------------------------------------------
  // Holding $925 is the only entry requirement, so it is read from chain rather than asserted.
  // Before the token launches there is nothing to read and the figure is left out entirely.
  async function checkHold() {
    const heldOut = $('.gate__held');
    go.disabled = false;
    if (!configured() || session?.kind !== 'wallet') { heldOut.hidden = true; return true; }
    heldOut.hidden = false;
    heldOut.textContent = 'Checking your $925 balance...';
    seated = await readAgent(session.address).then((a) => a.level > 0).catch(() => false);
    if (seated) { heldOut.hidden = true; return true; }   // already paid for, nothing to re-check
    const balance = tokens(await held(session.address));
    const enough = balance >= HOLD_AMOUNT;
    heldOut.textContent = enough
      ? `Holding ${money(balance)} $${TOKEN}, which qualifies.`
      : `Holding ${money(balance)} $${TOKEN}. A seat needs ${money(HOLD_AMOUNT)}, so you are ${money(HOLD_AMOUNT - balance)} short.`;
    heldOut.classList.toggle('is-bad', !enough);
    go.disabled = !enough;
    return enough;
  }

  $('.gate__form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = nick.value.trim();
    if (!NICK_OK.test(name)) {
      nickErr.textContent = 'Pick a nickname of 2 to 16 letters, numbers, spaces, dot, dash or underscore.';
      nickErr.hidden = false;
      nick.focus();
      return;
    }
    const character = { model: cast.names[index], skin, nickname: name };

    // With the contract live the seat is a transaction, not a local save. The wallet signs
    // claimSeat the first time and setLook on every later change.
    if (configured() && session?.kind === 'wallet') {
      if (!await checkHold()) return;
      const label = go.textContent;
      go.disabled = true;
      go.textContent = 'Confirm in your wallet...';
      try {
        const args = { character: index, skin: tones.findIndex((t) => t.hex === skin), nickname: name };
        await (seated ? setLook : claimSeat)(session.address, args);
        seated = true;
      } catch (err) {
        nickErr.textContent = reason(err);
        nickErr.hidden = false;
        go.disabled = false;
        go.textContent = label;
        return;
      }
      go.textContent = label;
      go.disabled = false;
    }

    saveCharacter(session?.address, character);
    finish(character);
  });

  // Contract errors arrive as names, not sentences.
  const REASONS = {
    HoldTooLow: 'Your wallet no longer holds enough $925 for a seat.',
    FloorFull: 'Every desk on the floor is taken. Wait for one to free up.',
    HasSeat: 'That wallet already has a desk.',
  };
  const reason = (err) => {
    const hit = Object.keys(REASONS).find((k) => String(err?.message ?? '').includes(k));
    if (hit) return REASONS[hit];
    return /user rejected|denied/i.test(err?.message ?? '') ? 'You turned that signature down.' : 'That transaction did not go through. Try again.';
  };

  cancel.addEventListener('click', () => { close(); resolve?.(null); resolve = null; });

  function finish(character) {
    close();
    resolve?.({ session, character });
    resolve = null;
  }

  function close() { wrap.hidden = true; stage.stop(); }

  return {
    // Full onboarding. Resolves with { session, character } once someone is on the floor.
    start({ force = false } = {}) {
      // The promise is armed before the step runs: a returning visitor is finished synchronously, and
      // without this its result would be handed to a resolver that does not exist yet.
      const done = new Promise((r) => { resolve = r; });
      session = force ? null : remembered();
      wrap.hidden = false;
      $('.gate__title').textContent = BRAND;
      $('.gate__sub').textContent = 'Your agent works the nine to five. You keep the output.';
      connectStep.hidden = Boolean(session);
      buildStep.hidden = true;
      if (session) toBuildStep({ force });
      return done;
    },
    // Just the character step again, for the Edit button. Resolves with null if cancelled.
    edit() {
      const done = new Promise((r) => { resolve = (v) => r(v?.character ?? null); })
        .finally(() => wrap.classList.remove('gate--editing'));
      session = remembered() ?? session;
      wrap.hidden = false;
      wrap.classList.add('gate--editing');
      toBuildStep({ editing: true });
      return done;
    },
    close,
  };
}
