// The gate you pass through before the office: connect a wallet, then build an agent.
// Shown full screen on a first visit, and reusable later as an edit panel over the map.
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as skeletonClone } from 'three/addons/utils/SkeletonUtils.js';
import { createTurntable } from './turntable.js';
import { SKIN_TONES, setSkin } from './skin.js';
import { connect, enterAsGuest, remembered, short } from './wallet.js';
import { BRAND, TOKEN, HOLD_TO_CREATE, SUPPLY, money } from './mining.js';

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
      <h1 class="gate__title">${BRAND}</h1>
      <p class="gate__sub">Your agent works the nine to five. You keep the output.</p>
    </header>

    <section class="gate__connect">
      <div class="gate__connectBox">
        <p class="gate__lead">Connect a wallet to put an agent on the floor.</p>
        <p class="gate__need">Creating an agent needs <b>${money(SUPPLY * HOLD_TO_CREATE)} $${TOKEN}</b> held in your wallet, which is ${(HOLD_TO_CREATE * 100).toFixed(1)}% of supply. Nothing is deposited and nothing is locked.</p>
        <button class="btn btn--primary gate__connectBtn" type="button">Connect wallet</button>
        <button class="btn gate__guestBtn" type="button">Look around as a guest</button>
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
  const loader = new GLTFLoader();
  const cache = new Map();
  const tones = SKIN_TONES.filter((t) => t.hex !== null);

  let index = 0;
  let skin = tones[2].hex;
  let session = null;
  let resolve = null;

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
  $('.gate__connectBtn').addEventListener('click', async () => {
    connectErr.hidden = true;
    try {
      session = await connect();
      toBuildStep();
    } catch (e) {
      connectErr.textContent = e?.message === 'no-wallet'
        ? 'No browser wallet found. Install one, or look around as a guest.'
        : 'That connection was refused. Try again, or look around as a guest.';
      connectErr.hidden = false;
    }
  });
  $('.gate__guestBtn').addEventListener('click', () => { session = enterAsGuest(); toBuildStep(); });

  // --- step 2: the character ------------------------------------------------
  function toBuildStep({ editing = false, force = false } = {}) {
    const existing = loadCharacter(session?.address);
    if (existing && !editing && !force) { finish(existing); return; }   // already has an agent: straight in

    connectStep.hidden = true;
    buildStep.hidden = false;
    $('.gate__title').textContent = editing ? 'Edit your agent' : 'Create your agent';
    $('.gate__sub').textContent = editing ? 'Change how your agent looks on the floor.' : 'Pick who works your shift.';
    $('.gate__who').textContent = session
      ? `${session.kind === 'guest' ? 'Guest' : 'Wallet'} ${short(session.address)}`
      : '';
    go.textContent = editing ? 'Save changes' : 'Enter the office';
    cancel.hidden = !editing;

    index = Math.max(0, cast.names.indexOf(existing?.model ?? cast.names[0]));
    skin = existing?.skin ?? tones[2].hex;
    nick.value = existing?.nickname ?? '';
    nickErr.hidden = true;
    stage.start();
    showCurrent();
    if (!existing) setTimeout(() => nick.focus(), 60);
  }

  $('.gate__form').addEventListener('submit', (e) => {
    e.preventDefault();
    const name = nick.value.trim();
    if (!NICK_OK.test(name)) {
      nickErr.textContent = 'Pick a nickname of 2 to 16 letters, numbers, spaces, dot, dash or underscore.';
      nickErr.hidden = false;
      nick.focus();
      return;
    }
    const character = { model: cast.names[index], skin, nickname: name };
    saveCharacter(session?.address, character);
    finish(character);
  });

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
