// The graphics card on the desk, built from boxes rather than loaded. Three cards is not enough
// geometry to justify three downloads, and each card has to move differently anyway - that motion is
// the spec sheet you read without reading, so it is driven here per card rather than baked in a clip.
//
// Orientation is the product shot: the card lies flat in XZ with its fans facing up, which is the
// view a turntable reads best.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const LEN = 2.9;
const DEPTH = 1.25;
const BLADES = 13;

const lighten = (hex, t) => new THREE.Color(hex).lerp(new THREE.Color(0xffffff), t);

// One fan: a bezel ring, swept blades, and a hub with a cap. The blade group spins and nothing
// inside it moves, so a three-fan card costs three rotations a frame and no other work.
function buildFan(radius, mats, own) {
  const g = new THREE.Group();
  const keep = (geo) => { own.push(geo); return geo; };

  const ring = new THREE.Mesh(keep(new THREE.TorusGeometry(radius, 0.034, 8, 30)), mats.rim);
  ring.rotation.x = Math.PI / 2;
  g.add(ring);

  // The well the blades sit in, so the fan reads as sunk into the shroud rather than stuck on it.
  const well = new THREE.Mesh(keep(new THREE.CylinderGeometry(radius - 0.02, radius - 0.02, 0.02, 26)), mats.dark);
  well.position.y = -0.012;
  g.add(well);

  const spinner = new THREE.Group();
  const blade = keep(new THREE.BoxGeometry(radius * 0.72, 0.013, radius * 0.3));
  for (let i = 0; i < BLADES; i++) {
    const m = new THREE.Mesh(blade, mats.blade);
    m.position.x = radius * 0.47;
    m.rotation.z = 0.36;        // pitch, so a blade reads as pushing air
    m.rotation.y = 0.22;        // and sweep, so the set reads as curved rather than spoked
    const arm = new THREE.Group();
    arm.rotation.y = (i / BLADES) * Math.PI * 2;
    arm.add(m);
    spinner.add(arm);
  }
  const hub = new THREE.Mesh(keep(new THREE.CylinderGeometry(radius * 0.3, radius * 0.3, 0.055, 20)), mats.dark);
  hub.position.y = 0.014;
  spinner.add(hub);
  const cap = new THREE.Mesh(keep(new THREE.CylinderGeometry(radius * 0.21, radius * 0.21, 0.022, 20)), mats.rim);
  cap.position.y = 0.045;
  spinner.add(cap);

  g.add(spinner);
  return { group: g, spinner };
}

/// Build one card from its entry in CARDS. Returns the group to mount and the per-frame update that
/// gives the card its character; `dispose` releases the geometry when the card is swapped out.
export function buildCard(spec) {
  const group = new THREE.Group();
  const own = [];       // every geometry this card made, for dispose()

  const mats = {
    shroud: new THREE.MeshStandardMaterial({ color: spec.shroud, metalness: spec.metalness, roughness: spec.roughness }),
    rim: new THREE.MeshStandardMaterial({ color: 0xc9ced6, metalness: 0.86, roughness: 0.26 }),
    blade: new THREE.MeshStandardMaterial({ color: lighten(spec.shroud, 0.3), metalness: 0.42, roughness: 0.52 }),
    dark: new THREE.MeshStandardMaterial({ color: 0x15181d, metalness: 0.2, roughness: 0.78 }),
    board: new THREE.MeshStandardMaterial({ color: 0x16251d, metalness: 0.1, roughness: 0.92 }),
    gold: new THREE.MeshStandardMaterial({ color: 0xe0a33c, metalness: 0.95, roughness: 0.3 }),
  };

  const add = (geo, mat, x = 0, y = 0, z = 0) => {
    own.push(geo);
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    group.add(m);
    return m;
  };
  const box = (w, h, d, mat, x, y, z) => add(new THREE.BoxGeometry(w, h, d), mat, x, y, z);
  const round = (w, h, d, r, mat, y) => add(new RoundedBoxGeometry(w, h, d, 3, r), mat, 0, y, 0);

  // The board, and the edge connector hanging off the bottom of it with its keying notch.
  box(LEN - 0.12, 0.05, DEPTH - 0.06, mats.board, 0, -0.05, 0);
  box(0.26, 0.115, 0.17, mats.gold, -0.72, -0.13, 0.12);
  box(1.05, 0.115, 0.17, mats.gold, 0.02, -0.13, 0.12);

  // The shroud: one rounded dark body, with a raised light outline laid on its top face. The
  // outline is four bars rather than a smaller box, because a box on top would bury the face it is
  // supposed to frame - it is the lip standing proud that makes the middle read as recessed.
  round(LEN, 0.30, DEPTH, 0.085, mats.shroud, 0.15);
  const LIP = 0.313;
  box(LEN - 0.16, 0.038, 0.07, mats.rim, 0, LIP, DEPTH / 2 - 0.075);
  box(LEN - 0.16, 0.038, 0.07, mats.rim, 0, LIP, -(DEPTH / 2 - 0.075));
  box(0.07, 0.038, DEPTH - 0.16, mats.rim, LEN / 2 - 0.075, LIP, 0);
  box(0.07, 0.038, DEPTH - 0.16, mats.rim, -(LEN / 2 - 0.075), LIP, 0);

  // Vent grille on the far end, where the air actually leaves.
  for (let i = 0; i < 4; i++) box(0.05, 0.14, 0.17, mats.dark, LEN / 2 - 0.03, 0.16, -0.33 + i * 0.22);

  // The bracket, slotted, standing proud of the board the way it stands proud of a case.
  box(0.05, 0.62, DEPTH - 0.02, mats.rim, -LEN / 2 - 0.03, 0.06, 0);
  for (let i = 0; i < 4; i++) box(0.07, 0.055, 0.36, mats.dark, -LEN / 2 - 0.03, -0.12 + i * 0.12, 0.18);

  // Fans spread across whatever the top plate leaves them. One fan gets a bigger one: there is depth
  // to spend and nothing to share it with.
  const radius = Math.min((DEPTH - 0.30) / 2, (LEN - 0.38) / (2 * spec.fans));
  const span = spec.fans > 1 ? LEN - 0.40 - radius * 2 : 0;
  const fans = [];
  for (let i = 0; i < spec.fans; i++) {
    const { group: f, spinner } = buildFan(radius, mats, own);
    f.position.set(spec.fans > 1 ? -span / 2 + (i / (spec.fans - 1)) * span : 0, 0.312, 0);
    group.add(f);
    fans.push(spinner);
  }

  // The lit strip along the front edge. Basic rather than standard material: it has to look like it
  // emits without a bloom pass behind it, and the panel it sits in has no post-processing.
  let strip = null;
  let spark = null;
  if (spec.led !== null) {
    strip = box(LEN - 0.5, 0.045, 0.05, new THREE.MeshBasicMaterial({ color: spec.led, transparent: true, opacity: 0.8 }),
      0, 0.19, DEPTH / 2 + 0.012);
    if (spec.motion === 'surge') {
      spark = box(0.36, 0.062, 0.07, new THREE.MeshBasicMaterial({ color: 0xffffff }), 0, 0.19, DEPTH / 2 + 0.012);
    }
  }

  let t = 0;
  let spin = 0;
  return {
    group,
    // dt in seconds. Each card's motion is its own: a tired bearing, a fan that never changes its
    // mind, and one that cannot hold a steady speed because of what it draws.
    update(dt) {
      t += dt;
      let rate = spec.fanSpeed;

      if (spec.motion === 'stutter') {
        // The bearing catches every few seconds and then takes a moment to find its speed again.
        const phase = t % 3.4;
        rate *= phase < 0.26 ? 0.1 : Math.min(1, (phase - 0.26) / 0.85);
      }
      if (spec.motion === 'surge') {
        rate *= 0.76 + 0.36 * (1 - Math.cos(t * 1.45)) / 2;
        // Only this card draws enough to shake the thing it is bolted to.
        group.position.y = Math.sin(t * 44) * 0.004;
      }

      spin += rate * dt;
      for (const f of fans) f.rotation.y = spin;

      if (strip && spec.motion === 'steady') strip.material.opacity = 0.56 + 0.34 * (1 - Math.cos(t * 1.9)) / 2;
      if (spark) spark.position.x = ((t * 1.25) % 1) * (LEN - 0.56) - (LEN - 0.56) / 2;
    },
    dispose() {
      for (const geo of own) geo.dispose();
      for (const mat of [...Object.values(mats), strip?.material, spark?.material]) mat?.dispose();
    },
  };
}
