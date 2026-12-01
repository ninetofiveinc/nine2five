import * as THREE from 'three';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { initAgents, CHAR_SETS } from './agents.js';
import { createCreator, loadCharacter } from './create.js';
import { remembered } from './wallet.js';
import { advance, protocol } from './mining.js';
import { configured, readProtocol, tokens } from './chain.js';
import { createUI } from './ui.js';
import { createHUD } from './hud.js';
import { createMyAgent } from './myagent.js';
import { createTags } from './tags.js';
import { createMusic } from './music.js';
import { createStats } from './stats.js';
import { setSfx } from './sfx.js';

const params = new URLSearchParams(location.search);
// Unity is left-handed, Three.js right-handed. mirror=x|z|0 picks the axis flipped on conversion.
const MIRROR = params.get('mirror') ?? 'x';
const toThree = (obj, [x, y, z], [qx, qy, qz, qw]) => {
  if (MIRROR === 'z') { obj.position.set(x, y, -z); obj.quaternion.set(-qx, -qy, qz, qw); }
  else if (MIRROR === 'x') { obj.position.set(-x, y, z); obj.quaternion.set(qx, -qy, -qz, qw); }
  else { obj.position.set(x, y, z); obj.quaternion.set(qx, qy, qz, qw); }
};

// alpha lets the plan export shoot the office on a transparent background; the scene sets its own
// background colour, so nothing changes in the app itself.
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true, alpha: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
// Nothing behind the office: the canvas stays transparent and the page's own sheet shows through, so
// the ruled background is genuinely behind the assets rather than laid over them. The floor then
// reads as a model on paper rather than a room in the dark, and the dark glass panels read as cards
// on it - the same contrast the landing page gets from its bands.
scene.background = null;

const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 1000);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableRotate = true; // left-drag orbits 360°, right-drag pans, wheel zooms
controls.enableDamping = true;
controls.zoomToCursor = true;
controls.minPolarAngle = 0.15;            // never flip under the floor
controls.maxPolarAngle = Math.PI / 2 - 0.05;
controls.minZoom = 0.3;
controls.maxZoom = 8;

// Lit for the same hour the landing page is set at: a low warm sun, and bounce off a floor that is
// carpet rather than snow. White light here is what made the office read as a different product.
scene.add(new THREE.HemisphereLight(0xfff0dc, 0x3b2a1c, 1.6));
const sun = new THREE.DirectionalLight(0xffd6a2, 2.2);
sun.position.set(30, 60, 20);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
// Default shadow camera is only 10 units wide; cover the whole office or shadows come out as clipped triangles.
Object.assign(sun.shadow.camera, { left: -45, right: 45, top: 45, bottom: -45, near: 1, far: 200 });
sun.shadow.bias = -0.0005;
scene.add(sun);
scene.add(sun.target);

const tex = new THREE.TextureLoader().load('/tex/SimpleOffice_Texture.png');
tex.colorSpace = THREE.SRGBColorSpace;
const material = new THREE.MeshLambertMaterial({ map: tex });
const glass = new THREE.MeshLambertMaterial({ color: 0xbfe3ef, transparent: true, opacity: 0.3, depthWrite: false });
// FBX door sub-meshes come with inverted winding; double-sided keeps them visible without re-winding.
const materialDouble = new THREE.MeshLambertMaterial({ map: tex, side: THREE.DoubleSide });

// Roof-less dollhouse view: anything hanging from the ceiling would float or hide the rooms.
const HIDDEN = /^SO_(Ceiling|CeilingFan|CeilingLight|FluorescentLight)$/;

// Prefab names that differ from the shipped OBJ file names
const ALIAS = { Floor_Carpet_Grey: 'Floor_Carpet_Grey51', SO_Wall_Elevator: 'SO_Wall_Elevator2', SO_Bookbox_03: 'SO_Bookbox_02' };

// Synty's OBJ export drops child meshes (stall doors); these multi-part models come from the FBX instead.
const FBX_MODELS = new Set(['SO_ToiletStall_01', 'SO_ToiletStall_02']);

// Swing stall doors inward: the doorway reads as open and nothing juts into the walkway agents use.
const DOOR_OPEN = THREE.MathUtils.degToRad(80);
function openStallDoors(group) {
  group.traverse((m) => {
    if (!m.isMesh || !/Toilet_Door/.test(m.name)) return;
    m.geometry.computeBoundingBox();
    const b = m.geometry.boundingBox;
    const hx = b.min.x, hz = (b.min.z + b.max.z) / 2; // hinge on the divider-side edge
    m.geometry.translate(-hx, 0, -hz);
    m.position.set(hx, 0, hz);
    m.rotation.y = DOOR_OPEN;
  });
}

const objLoader = new OBJLoader();
const fbxLoader = new FBXLoader();
const cache = new Map();
function loadModel(name) {
  name = ALIAS[name] ?? name;
  if (!cache.has(name)) {
    const isGlass = /Glass/.test(name);
    const isFbx = FBX_MODELS.has(name);
    const load = isFbx ? fbxLoader.loadAsync(`/models/${name}.fbx`) : objLoader.loadAsync(`/models/${name}.obj`);
    cache.set(name, load.then((g) => {
      g.traverse((m) => {
        if (!m.isMesh) return;
        if (isFbx) m.geometry.computeVertexNormals(); // FBX door normals arrive as NaN and shade to nothing
        m.material = isGlass ? glass : isFbx ? materialDouble : material; m.castShadow = !isGlass; m.receiveShadow = true;
      });
      if (isFbx) openStallDoors(g);
      if (params.has('dbg')) {
        const s = new THREE.Box3().setFromObject(g).getSize(new THREE.Vector3());
        const parts = []; g.traverse((o) => { if (o !== g) { let bb = ''; if (o.geometry) { o.geometry.computeBoundingBox(); const b = o.geometry.boundingBox; bb = `/bb${b.min.toArray().map((v) => v.toFixed(2))}..${b.max.toArray().map((v) => v.toFixed(2))}`; } parts.push(`${o.type}:${o.name}@${o.position.toArray().map((v) => v.toFixed(2))}/rot${o.rotation.toArray().slice(0, 3).map((v) => v.toFixed(2))}/scale${o.scale.toArray().map((v) => v.toFixed(2))}/vis${o.visible}/layers${o.layers.mask}${bb}${o.geometry ? '/idx' + (o.geometry.index ? o.geometry.index.count : 'none') + '/groups' + o.geometry.groups.length + '/mat' + (Array.isArray(o.material) ? o.material.length : o.material.type) : ''}`); } });
        console.log('model', name, 'size', s.toArray().map((v) => v.toFixed(2)).join('x'), 'parts', parts.join(' | '));
      }
      return g;
    }));
  }
  return cache.get(name);
}

// The office is tens of megabytes of models, so without this the first seconds are a black canvas.
const boot = document.getElementById('boot');
const bootBar = document.getElementById('bootBar');
const bootStep = document.getElementById('bootStep');
function progress(done, total, label) {
  if (!boot || boot.classList.contains('is-done')) return;
  bootBar.style.width = `${Math.round((done / Math.max(total, 1)) * 100)}%`;
  if (label) bootStep.textContent = label;
}
function bootDone() {
  if (!boot || boot.classList.contains('is-done')) return;
  boot.classList.add('is-done');
  setTimeout(() => { boot.hidden = true; }, 500);
}

async function build() {
  const layout = await (await fetch('/layout.json')).json();
  const bounds = new THREE.Box3();
  let loaded = 0;
  progress(0, layout.length, 'Loading the floor');
  await Promise.all(layout.map(async (it) => {
    if (HIDDEN.test(it.model)) { progress(++loaded, layout.length); return; }
    const src = await loadModel(it.model).catch(() => null);
    progress(++loaded, layout.length);
    if (!src) return;
    const obj = src.clone();
    toThree(obj, it.pos, it.rot);
    obj.scale.set(...it.scale);
    scene.add(obj);
    bounds.expandByPoint(obj.position);
  }));
  frame(bounds);
  progress(layout.length, layout.length, 'Hiring the agents');
  // Nobody is "you" yet. The office opens on the floor, and a visitor who has not connected is
  // looking at it rather than working in it; a desk becomes theirs the moment they do.
  agents = await initAgents(scene, {
    people: +(params.get('people') ?? 20), chars: castName,
    pool: +(params.get('pool') ?? 0),
  });
  player = guest ? agents.list[0] : null;
  refreshPanels();
  tags.update(agents.list);     // profiles only exist once the panels have been handed the roster
  agents.list.forEach((a) => byRoot.set(a.root, a));
  for (let t = +(params.get('t') ?? 0); t > 0; t -= 0.05) agents.update(0.05); // debug: fast-forward simulation
  bootDone();
  window.__ready = true;
  if (params.has('dbg')) Object.assign(window, { __scene: scene, __THREE: THREE, __renderer: renderer, __camera: camera, __controls: controls, __protocol: protocol });
  floorReady();
  if (!guest) restore();
}

// The header is live from the first frame, so a wallet can be connected while the office is still
// loading. There is no desk to hand over until there is a floor, so seating waits for one.
let floorReady;
const onFloor = new Promise((r) => { floorReady = r; });

// Someone who has been here before is put back at their desk without being asked to sign anything.
// The character is in this browser's storage and the address beside it; reconnecting the wallet is
// only needed to spend, and the office makes nobody do that to look around.
async function restore() {
  const session = params.has('fresh') ? null : remembered();
  const character = session && loadCharacter(session.address);
  if (!character) return;
  hud.setWallet(session);
  await seat(session, character);
}

// Desk one becomes yours. Joining is the edit path with a different trigger - the body is swapped,
// the name follows, the panels are handed the roster again - because the chair was always there
// and the floor has a fixed number of them.
async function seat(session, character) {
  await onFloor;
  const me = agents?.list[0];
  if (!me) return;
  me.useModel(await agents.load(character.model), character.skin);
  me.nickname = character.nickname;
  me.address = session?.address ?? null;
  player = me;
  byRoot.clear();
  agents.list.forEach((a) => byRoot.set(a.root, a));
  refreshPanels();
}
let agents = null;
let player = null;
const tags = createTags();

// A character is chosen from the header once a wallet is connected, and remembered for next time.
const castName = params.get('chars') ?? 'chibi';
const creator = createCreator(CHAR_SETS[castName] ?? CHAR_SETS.chibi);
// ?fresh=1 ignores the character saved here, so the sheet is built from scratch. ?guest=1 seats a
// generated agent as "you" with no wallet at all, which is how the headless tools reach the panels
// that need an owner. ?bare=1 hides every panel for the landing page's hero.
if (params.has('bare')) document.body.classList.add('bare');
const guest = params.has('guest') || params.has('bare');

function refreshPanels() {
  ui.setAgents(agents.list);
  hud.setAgents(agents.list, player);
  mine.setAgents(agents.list, player);
  floorStats.setAgents(agents.list);
}

function frame(bounds) {
  let center = bounds.getCenter(new THREE.Vector3());
  const size = bounds.getSize(new THREE.Vector3());
  let radius = Math.max(size.x, size.z) * 0.45 + 4;
  // debug: focus a spot with ?cx=&cz=&r= (already in Three space)
  if (params.has('cx')) { center = new THREE.Vector3(+params.get('cx'), 0, +params.get('cz')); radius = +(params.get('r') ?? 8); }
  const aspect = innerWidth / innerHeight;
  // The radius is the half-height of the view, and the width follows from the aspect. On a phone held
  // upright that width is less than half the height, and the floor - wider than it is tall from this
  // angle - came out with both ends cut off: the first thing anyone opening the app on a phone saw
  // was part of an office. Backing off by the aspect keeps the same width in view that a square
  // screen gets, so the whole floor fits across; tried a gentler power of it first and both ends
  // were still cut. A landscape screen is untouched, and an explicit ?r= is left alone.
  if (!params.has('cx') && aspect < 1) radius /= aspect;
  camera.left = -radius * aspect; camera.right = radius * aspect;
  camera.top = radius; camera.bottom = -radius;
  const topDown = params.get('top') === '1'; // debug: plan view
  camera.position.copy(center).add(topDown ? new THREE.Vector3(0, 100, 0.01) : new THREE.Vector3(60, 60, 60));
  camera.lookAt(center);
  camera.updateProjectionMatrix();
  controls.target.copy(center);
  controls.update();
  sun.target.position.copy(center);
  sun.position.copy(center).add(new THREE.Vector3(30, 60, 20));
}

addEventListener('resize', () => {
  renderer.setSize(innerWidth, innerHeight);
  const aspect = innerWidth / innerHeight;
  const h = camera.top;
  camera.left = -h * aspect; camera.right = h * aspect;
  camera.updateProjectionMatrix();
});

// --- picking an agent ------------------------------------------------------
const ui = createUI();
const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();
let pressedAt = null;

// A ring on the floor marks who is selected, since the camera can be far out.
const marker = new THREE.Mesh(
  new THREE.RingGeometry(0.55, 0.78, 32).rotateX(-Math.PI / 2),
  new THREE.MeshBasicMaterial({ color: 0x5ee39b, transparent: true, opacity: 0.85, depthTest: false }),
);
marker.renderOrder = 5;
marker.visible = false;
scene.add(marker);

// Kept outside the objects themselves: three.js deep-copies userData through JSON, and a back
// reference to the agent would make that copy circular when a character is cloned for its portrait.
const byRoot = new Map();

const agentUnder = (x, y) => {
  pointer.set((x / innerWidth) * 2 - 1, -(y / innerHeight) * 2 + 1);
  raycaster.setFromCamera(pointer, camera);
  for (const hit of raycaster.intersectObjects([...byRoot.keys()], true)) {
    for (let o = hit.object; o; o = o.parent) if (byRoot.has(o)) return byRoot.get(o);
  }
  return null;
};

function select(agent) {
  marker.visible = true;
  ui.select(agent, { onClose: () => { marker.visible = false; } });
}

// Glide the view over to someone picked from search or the leaderboard, keeping the current angle.
let glide = null;
function focusOn(agent) {
  const to = agent.root.position.clone(); to.y = 1;
  glide = { from: controls.target.clone(), to, t: 0, zoom: Math.max(camera.zoom, 2.4) };
}

renderer.domElement.addEventListener('pointerdown', (e) => { pressedAt = { x: e.clientX, y: e.clientY }; });
renderer.domElement.addEventListener('pointerup', (e) => {
  if (!pressedAt || Math.hypot(e.clientX - pressedAt.x, e.clientY - pressedAt.y) > 6) return; // that was a drag
  pressedAt = null;
  const agent = agentUnder(e.clientX, e.clientY);
  if (!agent) { ui.close(); marker.visible = false; return; }
  select(agent);
});

const mine = createMyAgent({
  async onEdit() {
    const choice = await creator.edit();
    if (!choice || !player) return;
    player.useModel(await agents.load(choice.model), choice.skin);
    player.nickname = choice.nickname;
    byRoot.clear();
    agents.list.forEach((a) => byRoot.set(a.root, a));
    refreshPanels();
    mine.open();
  },
  // Find on map: take the camera to your own agent and put the ring under them.
  onFind(agent) {
    const who = agent ?? player;
    if (!who) return;
    select(who);
    focusOn(who);
  },
});
const music = createMusic();
const floorStats = createStats();
const hud = createHUD({
  onPick: (agent) => { if (!agent) return; select(agent); focusOn(agent); },
  onMe: () => mine.open(),
  onSound: () => music.toggle(),
  onStats: () => { mine.close(); floorStats.toggle(); },
  // Connecting is the whole of joining. A wallet that has been here keeps its character and is
  // seated without a word; a new one is asked who it wants to be.
  async onConnect(session) {
    const got = await creator.start(session, { force: params.has('fresh') });
    if (!got?.character) return;
    await seat(session, got.character);
    mine.open();
  },
  // The agent keeps the chair. It is one of the office's own again, which is what it was before
  // this wallet claimed it - re-rolling a body nobody asked to change would be the stranger move.
  onDisconnect() {
    player = null;
    mine.close();
    refreshPanels();
  },
});
hud.setSound(music.on);
// Armed here rather than once the floor is built. A browser will not make a sound until the page
// has been clicked, and the office now opens on the floor with nothing to answer, so the first
// gesture may be a long way off - whatever it turns out to be, this catches it.
music.arm();
setSfx(music.ui);
window.musicDebug = music.debug;   // headless checks only; see tools/check-app.mjs

// Once the office contract is live the network figures come from it rather than from the sample
// state. The epoch in particular has to: a countdown measured from page load reads differently for
// every visitor.
async function syncProtocol() {
  if (!configured()) return;
  try {
    const p = await readProtocol();
    protocol.epoch = Number(p.epoch);
    protocol.burned = tokens(p.burned);
    protocol.seatsTaken = Number(p.seatsTaken);
    protocol.live = true;
  } catch { /* an RPC hiccup should leave the last known figures on screen */ }
}
syncProtocol();
setInterval(syncProtocol, 30_000);

const clock = new THREE.Clock();
let elapsed = 0;
let sinceRefresh = 0;
renderer.setAnimationLoop(() => {
  const dt = Math.min(clock.getDelta(), 0.1);
  elapsed += dt;
  agents?.update(dt);
  const picked = ui.selected;
  if (picked) marker.position.set(picked.root.position.x, 0.03, picked.root.position.z);
  if (glide) {
    glide.t = Math.min(1, glide.t + dt / 0.45);
    const e = glide.t * glide.t * (3 - 2 * glide.t);
    const before = controls.target.clone();
    controls.target.lerpVectors(glide.from, glide.to, e);
    camera.position.add(controls.target.clone().sub(before));   // keep the viewing angle, shift the view
    camera.zoom += (glide.zoom - camera.zoom) * e * 0.3;
    camera.updateProjectionMatrix();
    if (glide.t >= 1) glide = null;
  }
  sinceRefresh += dt;
  if (sinceRefresh > 0.1) {
    if (agents) advance(agents.list.map((a) => a.profile).filter(Boolean), sinceRefresh);  // desks wear
    if (agents) tags.update(agents.list);
    ui.tick(elapsed); hud.tick(elapsed); mine.tick(elapsed); floorStats.tick(elapsed);
    sinceRefresh = 0;   // no need for 60 DOM writes a second
  }
  controls.update();
  renderer.render(scene, camera);
});
build();
