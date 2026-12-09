import * as THREE from 'three';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { initAgents, CHAR_SETS } from './agents.js';
import { createCreator, loadCharacter } from './create.js';
import { remembered, short } from './wallet.js';
import { advance, protocol, freshDesk, houseNames, paidFrom, HOUSE_ROSTER, HOUSE_WALLETS } from './mining.js';
import { configured, forgetDrops, held, readAgent, readDrops, readEmployee, readFloor, readPool, readProtocol, readWeek, tokens } from './chain.js';
import { SKIN_TONES } from './skin.js';
import { createUI } from './ui.js';
import { createShare } from './share.js';
import { createHUD } from './hud.js';
import { createMyAgent } from './myagent.js';
import { createTags } from './tags.js';
import { createMusic } from './music.js';
import { createStats } from './stats.js';
import { setSfx } from './sfx.js';

const params = new URLSearchParams(location.search);

// With the office deployed nothing starts from the sample state. Every protocol figure begins at
// nothing and is filled in from the chain, so an RPC that is down leaves zeros on screen rather
// than the sample floor's invented burn count and pool. The sink volume stays at nothing: the
// contract keeps one burn total and no split by sink.
if (configured()) {
  Object.assign(protocol, {
    live: true, epoch: 0, stockPool: 0, burned: 0, stockPaid: 0, seatsTaken: 0,
    spent: { upgrade: 0, card: 0, refurbish: 0 },
  });
}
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

// --- day and night ----------------------------------------------------------
// The office keeps the visitor's own hours: daylight from six to six, and after that the sun is a
// cool moon through the windows while a lamp comes on in every room, because an office at night
// is not a dark office - it is a lit one in a dark city. The toggle in the header overrides the
// clock; ?night=1 and ?day=1 pin it for screenshots.
//
// Everything eases from day to night over a couple of seconds rather than cutting, because a whole
// screen changing brightness in one frame is the jolt reduced-motion settings exist to prevent.
const DAY = { sky: new THREE.Color(0xfff0dc), ground: new THREE.Color(0x3b2a1c), hemi: 1.6, sun: new THREE.Color(0xffd6a2), sunI: 2.2 };
const NIGHT = { sky: new THREE.Color(0x7d92c8), ground: new THREE.Color(0x10141f), hemi: .62, sun: new THREE.Color(0x9fb3ff), sunI: .55 };
const hemi = scene.children.find((o) => o.isHemisphereLight);
const lamps = [];               // warm light in every room, off by day
let sign = null;                // the brand on the wall's material, lit from behind at night
let nightTarget = params.has('night') ? 1 : params.has('day') ? 0 : clockSaysNight() ? 1 : 0;
let nightMix = nightTarget;     // starts where it should be: nobody wants to watch the sun set on load
let nightPinned = params.has('night') || params.has('day');
function clockSaysNight() { const h = new Date().getHours(); return h < 6 || h >= 18; }

function paintTime(k) {
  hemi.color.copy(DAY.sky).lerp(NIGHT.sky, k);
  hemi.groundColor.copy(DAY.ground).lerp(NIGHT.ground, k);
  hemi.intensity = DAY.hemi + (NIGHT.hemi - DAY.hemi) * k;
  sun.color.copy(DAY.sun).lerp(NIGHT.sun, k);
  sun.intensity = DAY.sunI + (NIGHT.sunI - DAY.sunI) * k;
  for (const l of lamps) l.intensity = l.userData.full * k;
  if (sign) sign.emissiveIntensity = 1.15 * k;
}
function setNight(on, { pinned = true } = {}) {
  nightTarget = on ? 1 : 0;
  if (pinned) nightPinned = true;
  document.documentElement.classList.toggle('night', on);
  hud?.setNight(on);
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) { nightMix = nightTarget; paintTime(nightMix); }
}
document.documentElement.classList.toggle('night', nightTarget === 1);
paintTime(nightMix);
// Follow the clock across six o'clock without a reload - unless someone has chosen for themselves.
setInterval(() => { if (!nightPinned && clockSaysNight() !== (nightTarget === 1)) setNight(clockSaysNight(), { pinned: false }); }, 60_000);

// The layout has no notion of a room, so rooms are found the way a person would see them: lay the
// floor on a half-metre grid, stamp every wall and door on it as a barrier, and flood each enclosed
// patch of floor. Door frames span their opening, so a doorway separates two rooms rather than
// joining them.
const CELL = .5;
function findRooms(floors, walls) {
  const area = new THREE.Box3();
  floors.forEach((f) => area.expandByObject(f));
  const w = Math.ceil((area.max.x - area.min.x) / CELL), h = Math.ceil((area.max.z - area.min.z) / CELL);
  const grid = new Uint8Array(w * h);           // 0 nothing, 1 floor, 2 wall
  const stamp = (obj, v) => {
    const b = new THREE.Box3().setFromObject(obj);
    const x0 = Math.max(0, Math.floor((b.min.x - area.min.x) / CELL)), x1 = Math.min(w - 1, Math.floor((b.max.x - area.min.x) / CELL));
    const z0 = Math.max(0, Math.floor((b.min.z - area.min.z) / CELL)), z1 = Math.min(h - 1, Math.floor((b.max.z - area.min.z) / CELL));
    for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) if (v === 2 || !grid[z * w + x]) grid[z * w + x] = v;
  };
  floors.forEach((f) => stamp(f, 1));
  walls.forEach((o) => stamp(o, 2));
  const rooms = [];
  for (let s = 0; s < grid.length; s++) {
    if (grid[s] !== 1) continue;
    const cells = [];
    const label = 3 + rooms.length;
    const queue = [s]; grid[s] = label;
    while (queue.length) {
      const c = queue.pop(); cells.push(c);
      const x = c % w;
      for (const n of [c - w, c + w, x > 0 ? c - 1 : -1, x < w - 1 ? c + 1 : -1]) {
        if (n >= 0 && n < grid.length && grid[n] === 1) { grid[n] = label; queue.push(n); }
      }
    }
    rooms.push(cells.map((c) => [area.min.x + (c % w + .5) * CELL, area.min.z + (Math.floor(c / w) + .5) * CELL]));
  }
  if (params.has('dbg')) window.__grid = { w, h, rows: Array.from({ length: h }, (_, z) => Array.from(grid.slice(z * w, z * w + w), (v) => (v < 3 ? ' .#'[v] : String.fromCharCode(62 + v))).join('')) };
  return rooms.filter((r) => r.length * CELL * CELL >= 3);   // slivers between walls are not rooms
}

// A light in every room, and one per seven-metre bay of the big open ones, so no corner is left dark
// at night. Point lights, no shadows: a shadow map each would cost more than the whole office.
const BAY = 7;
const MAX_LAMPS = 20;
const middle = (cells) => cells.reduce((s, c) => [s[0] + c[0] / cells.length, s[1] + c[1] / cells.length], [0, 0]);
function hangLamps(rooms) {
  const spots = rooms.flatMap((cells) => {
    const xs = cells.map((c) => c[0]), zs = cells.map((c) => c[1]);
    const x0 = Math.min(...xs), z0 = Math.min(...zs);
    const wide = Math.max(...xs) - x0 + CELL, deep = Math.max(...zs) - z0 + CELL;
    const nx = Math.max(1, Math.round(wide / BAY)), nz = Math.max(1, Math.round(deep / BAY));
    const bays = new Map();
    for (const c of cells) {
      const k = Math.min(nx - 1, Math.floor((c[0] - x0) / wide * nx)) + nx * Math.min(nz - 1, Math.floor((c[1] - z0) / deep * nz));
      if (!bays.has(k)) bays.set(k, []);
      bays.get(k).push(c);
    }
    // Lit on its own floor, so the lamp of a bay that is half wall sits over the half that is room.
    const full = (wide / nx) * (deep / nz) / (CELL * CELL);
    const lit = [...bays.values()].filter((b) => b.length >= full * .25);
    const reach = Math.max(7, Math.hypot(wide / nx, deep / nz) * 1.1);
    return (lit.length ? lit : [cells]).map((b) => ({ at: middle(b), reach }));
  }).slice(0, MAX_LAMPS);
  for (const { at, reach } of spots) {
    // Low and with a steep falloff, so each room reads as a pool of light rather than a lifted floor.
    const lamp = new THREE.PointLight(0xffb36b, 0, reach, 1.8);
    lamp.position.set(at[0], 2.7, at[1]);
    lamp.userData.full = 20;
    scene.add(lamp);
    lamps.push(lamp);
  }
  if (params.has('dbg')) window.__rooms = { rooms: rooms.length, lamps: spots.map((s) => s.at.map((v) => +v.toFixed(1))) };
  paintTime(nightMix);
}

// --- the name on the wall -----------------------------------------------------
// The mark and the wordmark, as a decal on the back wall of the corner office - the room with the
// red rug, whose far wall the camera looks straight at and nothing stands in front of. (The storage
// room's back wall was tried first: its shelving covered half the name.) Drawn on a canvas so it is
// the brand's own type, not a picture of it. At night it is backlit: a second, white copy is the
// emissive map, so the letters glow warm while the wall around them stays dark.
// Unity coordinates, before the mirror into Three space.
const SIGN_WALL = [[23, 10], [23, 15]];
async function hangSign(walls) {
  if (!walls.length) return;
  const box = new THREE.Box3();
  walls.forEach((w) => box.expandByObject(w));
  await document.fonts?.load('600 200px "Chakra Petch"').catch(() => {});
  const mark = await new Promise((res) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => res(null); i.src = '/mark.png'; });

  const H = 256;
  const draw = (ink) => {
    const c = document.createElement('canvas');
    const g = c.getContext('2d');
    g.font = `600 ${H * .62}px "Chakra Petch", sans-serif`;
    const markW = mark ? mark.width * (H * .74) / mark.height : 0;
    const textW = g.measureText('NINE2FIVE').width;
    c.width = Math.ceil(markW + (mark ? H * .22 : 0) + textW + 16);
    c.height = H;
    g.font = `600 ${H * .62}px "Chakra Petch", sans-serif`;
    g.textBaseline = 'middle';
    if (mark) {
      g.drawImage(mark, 8, H * .13, markW, H * .74);
      if (ink) { g.globalCompositeOperation = 'source-atop'; g.fillStyle = ink; g.fillRect(0, 0, markW + 8, H); g.globalCompositeOperation = 'source-over'; }
    }
    g.fillStyle = ink ?? '#1d1710';
    g.fillText('NINE2FIVE', 8 + markW + (mark ? H * .22 : 0), H * .54);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = renderer.capabilities.getMaxAnisotropy();
    return t;
  };
  const day = draw(null);
  const glow = draw('#ffffff');
  const aspect = day.image.width / day.image.height;
  // Which way the wall runs decides which face the camera sees: a wall long in z is seen from +x, a
  // wall long in x from +z (the camera stands off at +x, +z). The plane faces +z as built, and a
  // quarter turn about y faces it +x with its text still reading left to right on screen.
  const alongZ = (box.max.z - box.min.z) > (box.max.x - box.min.x);
  const length = alongZ ? box.max.z - box.min.z : box.max.x - box.min.x;
  const width = Math.min(length * .7, (box.max.y - box.min.y) * .55 * aspect);
  const height = width / aspect;
  sign = new THREE.MeshLambertMaterial({
    map: day, transparent: true, alphaTest: .04, depthWrite: false,
    emissive: 0xffa24d, emissiveMap: glow, emissiveIntensity: 0,
  });
  const decal = new THREE.Mesh(new THREE.PlaneGeometry(width, height), sign);
  // On the face toward the camera, a hair off it so the wall never shows through, and above the
  // furniture line so a cabinet against the wall never cuts the name in half.
  const y = box.min.y + (box.max.y - box.min.y) * .66;
  if (alongZ) {
    decal.rotation.y = Math.PI / 2;
    decal.position.set(box.max.x + .02, y, (box.min.z + box.max.z) / 2);
  } else {
    decal.position.set((box.min.x + box.max.x) / 2, y, box.max.z + .02);
  }
  decal.renderOrder = 2;
  scene.add(decal);
  if (params.has('dbg')) window.__sign = { box: [box.min.toArray(), box.max.toArray()], at: decal.position.toArray(), width, height };
  paintTime(nightMix);
}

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
  const backWall = [];
  const floors = [], walls = [];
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
    if (/Floor/.test(it.model)) floors.push(obj);
    else if (/^SO_(Wall|Door$)/.test(it.model)) walls.push(obj);
    if (it.model === 'SO_Wall' && SIGN_WALL.some(([x, z]) => Math.abs(it.pos[0] - x) < .05 && Math.abs(it.pos[2] - z) < .05)) backWall.push(obj);
  }));
  frame(bounds);
  hangSign(backWall);
  scene.updateMatrixWorld(true);
  hangLamps(findRooms(floors, walls));
  progress(layout.length, layout.length, 'Hiring the agents');
  // Nobody is "you" yet. The office opens on the floor, and a visitor who has not connected is
  // looking at it rather than working in it; a desk becomes theirs the moment they do.
  // The deployed office opens with its house agents, one per wallet it holds, named from their
  // own seed. The sample floor keeps the roster the checks were written against.
  agents = await initAgents(scene, {
    people: configured() ? HOUSE_WALLETS.length : +(params.get('people') ?? 15), chars: castName,
    pool: +(params.get('pool') ?? 0),
    seed: configured() ? HOUSE_ROSTER : 1,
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
  // A shared link lands on the agent it was shared from.
  const shared = agents.list.find((a) => String(a.seed) === params.get('agent'));
  if (shared) { select(shared); focusOn(shared); }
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
  // On mainnet a desk is a fact on the chain rather than a choice made in this browser: a wallet
  // with no desk there has none here, and the desk it does have is the one the contract describes.
  const desk = configured() ? await deskOf(session?.address) : null;
  if (configured() && !desk) return;
  me.useModel(await agents.load(character.model), character.skin);
  me.nickname = character.nickname;
  me.address = session?.address ?? null;
  if (desk) Object.assign(me.profile, desk);
  player = me;
  byRoot.clear();
  agents.list.forEach((a) => byRoot.set(a.root, a));
  refreshPanels();
  syncHolders();     // a desk taken a moment ago is not in the last read of the floor
}
/// A wallet's desk as the contract has it, in the shape a profile takes - or null if it holds none,
/// which is also the answer when the chain cannot be reached: nobody is seated on a guess.
async function deskOf(address) {
  if (!address) return null;
  try {
    const [a, balance] = await Promise.all([readAgent(address), held(address)]);
    if (!a.level) return null;
    // house: false is the point. The chair was a house agent's a moment ago, and a profile still
    // marked that way is paid nothing - which is what every real holder was shown.
    return { level: a.level, gpu: a.card, condition: Number(a.condition) / 1e18, held: tokens(balance), wallet: address, house: false };
  } catch { return null; }
}
let agents = null;
let player = null;
const tags = createTags();

// --- the desks holders have taken -----------------------------------------------
// Read off the office contract, with what the pool has paid each one. refreshPanels() seats them.
let holders = [];
let employee = null;      // the employee of the week, as the publisher last named one
// ponytail: one floor() call, then a handful of reads per desk, every two minutes. Fine for the
// tens of desks there are; at a full floor of 200 this wants one multicall built by hand, or an
// indexer, rather than a loop of readDrops.
async function syncHolders() {
  if (!configured()) return;
  try {
    const floor = (await readFloor()).filter((d) => d.level > 0);
    forgetDrops();
    employee = await readEmployee().catch(() => null);
    hud.setWeek(await readWeek().catch(() => null), employee);
    holders = await Promise.all(floor.map(async (d) => {
      const [rows, balance] = await Promise.all([
        readDrops(d.account, { settled: true }).catch(() => []),
        held(d.account).catch(() => 0n),
      ]);
      return { ...d, held: tokens(balance), paid: paidFrom(rows) };
    }));
    if (agents) refreshPanels();
  } catch { /* an RPC hiccup leaves the floor as it was last drawn */ }
}

/// Put a holder's agent in the body and skin tone they chose, which the contract stores as indexes
/// into the cast and the tones. Done once per chair: the model is a download.
async function dress(agent, holder) {
  if (agent.holder === holder.account) return;
  agent.holder = holder.account;
  const cast = CHAR_SETS[castName] ?? CHAR_SETS.chibi;
  const tone = SKIN_TONES.filter((t) => t.hex !== null)[holder.skin];
  try { agent.useModel(await agents.load(cast.names[holder.character] ?? cast.names[0]), tone?.hex); } catch { /* keeps the body it had */ }
}

// A character is chosen from the header once a wallet is connected, and remembered for next time.
const castName = params.get('chars') ?? 'chibi';
const creator = createCreator(CHAR_SETS[castName] ?? CHAR_SETS.chibi);
// ?fresh=1 ignores the character saved here, so the sheet is built from scratch. ?guest=1 seats a
// generated agent as "you" with no wallet at all, which is how the headless tools reach the panels
// that need an owner. ?bare=1 hides every panel for the landing page's hero.
if (params.has('bare')) document.body.classList.add('bare');
// A guest is a sample-floor idea. With the office deployed nobody is handed a desk by a URL: the
// landing's hero and the headless checks both pin themselves to the sample floor with ?office=.
const guest = (params.has('guest') || params.has('bare')) && !configured();

function refreshPanels() {
  ui.setAgents(agents.list);
  // On mainnet the floor is the house agents and whoever has connected. Every house agent sits at
  // a fresh desk under its own wallet - including the chair a holder has just left, which goes back
  // to being the office's. Nothing has been earned until the pool pays it, so no career is shown
  // for anybody.
  // Every desk a holder has taken is drawn too, in the chairs after the first, as the contract
  // describes it and with what the pool has paid it. The first chair is the visitor's own once they
  // connect; a holder who is the visitor is drawn there and not twice.
  if (configured()) {
    const names = houseNames(agents.list.map((a) => a.seed));
    const mine = player?.address?.toLowerCase();
    const others = holders.filter((h) => h.account.toLowerCase() !== mine);
    const paidOf = (h) => ({
      paid: h?.paid ?? null, claimed: h?.paid ? h.paid.earned - h.paid.owed : 0,
      star: h && employee?.account === h.account.toLowerCase() ? employee : null,
    });
    agents.list.forEach((a, i) => {
      if (a === player) {
        Object.assign(a.profile, { shifts: 0, sinceClaim: 0 }, paidOf(holders.find((h) => h.account.toLowerCase() === mine)));
        return;
      }
      const h = others[i - 1];
      if (h) {
        a.nickname = h.nickname || short(h.account);
        Object.assign(a.profile, {
          name: a.nickname, wallet: h.account, level: h.level, gpu: h.card, condition: Number(h.condition) / 1e18,
          held: h.held, shifts: 0, sinceClaim: 0, house: false,
        }, paidOf(h));
        dress(a, h);
        return;
      }
      a.nickname = null;
      Object.assign(a.profile, freshDesk(names[i], i));
    });
  }
  hud.setAgents(agents.list, player);
  mine.setAgents(agents.list, player);
  floorStats.setAgents(agents.list, player);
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
const share = createShare();
// Your own agent goes out under the name you gave it and the address you connected; anyone else's
// under the generated ones, which are all a visitor following the link will see.
const sharePnl = (agent, from) => share.open(agent, {
  roster: agents.list, elapsed, from,
  name: agent.nickname, wallet: agent === player ? agent.address ?? undefined : undefined,
});
const ui = createUI({ onShare: sharePnl });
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

// Where an agent stands on the screen right now, for a card to grow out of and shrink back into.
const _p = new THREE.Vector3();
function onScreen(agent) {
  _p.copy(agent.root.position);
  _p.y += 1.6;   // chest height rather than the feet
  _p.project(camera);
  return { x: (_p.x + 1) / 2 * innerWidth, y: (1 - _p.y) / 2 * innerHeight };
}

// The address bar follows the open card, so copying it is the same as sharing that agent.
function linkTo(agent) {
  const url = new URL(location.href);
  if (agent) url.searchParams.set('agent', agent.seed); else url.searchParams.delete('agent');
  history.replaceState(null, '', url);
}

function select(agent, from = null) {
  marker.visible = true;
  linkTo(agent);
  ui.select(agent, {
    from: from ?? onScreen(agent),
    where: onScreen,
    onClose: () => { marker.visible = false; linkTo(null); },
  });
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
  select(agent, { x: e.clientX, y: e.clientY });
});

const mine = createMyAgent({
  onShare: sharePnl,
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
  onPick: (agent, row) => { if (!agent) return; select(agent, row); focusOn(agent); },
  onMe: (btn) => mine.open(btn),
  onSound: () => music.toggle(),
  onStats: (btn) => { mine.close(); floorStats.toggle(btn); },
  onTime: (night) => setNight(night),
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
    const [p, pool] = await Promise.all([readProtocol(), readPool()]);
    protocol.epoch = Number(p.epoch);
    protocol.burned = tokens(p.burned);
    protocol.seatsTaken = Number(p.seatsTaken);
    protocol.startTime = Number(p.startTime);
    // What the floor shares is what the pool actually holds, both buckets, and it is shared by the
    // desks the contract has seated. Every earnings figure on the page follows from these.
    protocol.pool = pool;
    protocol.listed = pool.listed;
    protocol.stockPool = pool.buckets.reduce((sum, b) => sum + b.usd, 0);
    protocol.seatedPower = Number(p.totalPower);
    // The wallet is what pays for a lever, so what it holds is kept current rather than remembered.
    if (player?.address) player.profile.held = tokens(await held(player.address));
  } catch { /* an RPC hiccup should leave the last known figures on screen */ }
}
// The holders are priced with the pool's own figures, so they are read after it.
syncProtocol().then(syncHolders);
setInterval(syncProtocol, 30_000);
setInterval(syncHolders, 120_000);

const clock = new THREE.Clock();
let elapsed = 0;
let sinceRefresh = 0;
renderer.setAnimationLoop(() => {
  const dt = Math.min(clock.getDelta(), 0.1);
  elapsed += dt;
  // Dusk and dawn take a couple of seconds, per second rather than per frame.
  if (Math.abs(nightTarget - nightMix) > .001) {
    nightMix += (nightTarget - nightMix) * (1 - Math.exp(-dt * 1.8));
    if (Math.abs(nightTarget - nightMix) <= .001) nightMix = nightTarget;
    paintTime(nightMix);
  }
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
