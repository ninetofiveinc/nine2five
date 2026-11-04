import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as skeletonClone } from 'three/addons/utils/SkeletonUtils.js';
import { setSkin, toneForSeed } from './skin.js';

// Two casts to choose between with ?chars=. Both are Quaternius rigs with the same bone names, so the
// seated pose works either way; only the height differs, hence a scale per set.
export const CHAR_SETS = {
  chibi: {
    dir: 'chars',
    scale: 1.0,   // rig is 3.29 tall, which puts Synty desks at waist height
    names: ['Casual_Male', 'Casual_Female', 'Casual2_Male', 'Casual2_Female', 'Casual3_Male', 'Casual3_Female',
      'Casual_Bald', 'Doctor_Male_Young', 'Doctor_Female_Young', 'Kimono_Male', 'Kimono_Female', 'BlueSoldier_Male'],
  },
  people: {
    dir: 'candidates',
    scale: 1.81,  // rig is only 1.82 tall, so match the chibi cast's 3.29
    names: ['M_Suit', 'W_Suit', 'W_Formal', 'M_Casual_2', 'W_Casual', 'M_Casual_Hoodie'],
  },
};

let SCALE = 1.0;
const SPEED = 2.6;       // world units per second
const FEET_Y = 0.02;
const HIP_RISE = 0.15;   // hip joint sits a thigh's thickness above the cushion, not buried in it
const THIGH_TILT = 12;   // degrees the thighs slope down from horizontal
const SHIN_TILT = 18;    // degrees the shins swing back, tucking the feet under the seat
const SIT_SECONDS = [25, 90];
const IDLE_SECONDS = [2, 9];
const SEAT_CHANCE = 0.7; // how often someone heading somewhere heads for a free chair
const STEP_SECONDS = 0.5; // easing on and off a chair, so nobody teleports into their seat

// Small seeded PRNG (mulberry32) so a given seed always behaves the same way
function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

class Nav {
  constructor(data) {
    Object.assign(this, data);
    this.free = [];
    for (let i = 0; i < this.walk.length; i++) if (this.walk[i] === '1') this.free.push(i);
  }
  toWorld(idx) { return new THREE.Vector3(this.origin[0] + ((idx % this.w) + 0.5) * this.cell, FEET_Y, this.origin[1] + (Math.floor(idx / this.w) + 0.5) * this.cell); }
  nearestFree(x, z) {
    let best = -1, bd = Infinity;
    for (const idx of this.free) {
      const p = this.toWorld(idx);
      const d = (p.x - x) ** 2 + (p.z - z) ** 2;
      if (d < bd) { bd = d; best = idx; }
    }
    return best;
  }
  // BFS on the 4-neighbour grid; returns cell indices to walk through, or null if unreachable
  path(from, to) {
    if (from < 0 || to < 0) return null;
    if (from === to) return [];
    const prev = new Int32Array(this.walk.length).fill(-1);
    const q = [from]; prev[from] = from;
    for (let head = 0; head < q.length; head++) {
      const c = q[head];
      if (c === to) break;
      const x = c % this.w;
      for (const n of [c - this.w, c + this.w, x > 0 ? c - 1 : -1, x < this.w - 1 ? c + 1 : -1]) {
        if (n < 0 || n >= this.walk.length || prev[n] !== -1 || this.walk[n] !== '1') continue;
        prev[n] = c; q.push(n);
      }
    }
    if (prev[to] === -1) return null;
    const out = [];
    for (let c = to; c !== from; c = prev[c]) out.push(c);
    return out.reverse();
  }
}

// The pack's "SitDown" clip is a cross-legged floor sit, useless on an office chair, so the seated pose
// is built here: thigh forward, shin down and back, foot parked at the end of the shin. The rig drives
// feet by IK (FootL/FootR hang off the root bone, not the shin), so the feet must be moved explicitly.
const BONE_AXIS = new THREE.Vector3(0, 1, 0); // every bone points along its own +Y toward its child
const _q = new THREE.Quaternion(), _v = new THREE.Vector3(), _knee = new THREE.Vector3();

function aimBone(bone, worldDir) {
  bone.parent.getWorldQuaternion(_q).invert();
  _v.copy(worldDir).applyQuaternion(_q).normalize();
  bone.quaternion.setFromUnitVectors(BONE_AXIS, _v);
}

// Thigh and shin lengths read off the bind pose, in model units.
function legLengths(root) {
  let skel = null;
  root.traverse((o) => { if (o.isSkinnedMesh && !skel) skel = o.skeleton; });
  const at = (name) => {
    const i = skel.bones.findIndex((b) => b.name === name);
    return new THREE.Vector3().setFromMatrixPosition(new THREE.Matrix4().copy(skel.boneInverses[i]).invert());
  };
  return { thigh: at('UpperLegL').distanceTo(at('LowerLegL')), shin: at('LowerLegL').distanceTo(at('FootL')) };
}

// One office worker. Sits at a desk for a while, gets up, wanders, takes whatever chair is free next.
class Person {
  constructor(gltf, scene, seed, world, skin) {
    this.rand = rng(seed);
    this.seed = seed;
    this.world = world;
    this.scene = scene;
    this.adopt(gltf, skin ?? toneForSeed(seed));

    this.seat = null;    // seat index while seated
    this.target = null;  // seat index being walked to
    this.path = [];
    this.cell = -1;
    this.state = 'idle';
    this.timer = 0;
  }

  // Everything that depends on which character model this agent wears.
  adopt(gltf, skin) {
    this.root = skeletonClone(gltf.scene);
    this.root.scale.setScalar(SCALE);
    this.root.traverse((m) => { if (m.isMesh) m.castShadow = true; });
    // Own copy of the skin material, then a tone of its own: without this every clone of the same
    // model would share one material and recolouring one would repaint the whole office.
    this.skin = skin;
    setSkin(this.root, this.skin);
    this.scene.add(this.root);
    this.mixer = new THREE.AnimationMixer(this.root);
    this.clips = Object.fromEntries(gltf.animations.map((c) => [c.name, c]));
    this.current = null;
    this.currentName = null;

    this.bones = {};
    this.root.traverse((o) => { if (o.isBone) this.bones[o.name] = o; });
    this.rootBone = this.bones.Root ?? this.bones.Bone; // the two casts name their root bone differently
    this.footRest = { L: this.bones.FootL.position.clone(), R: this.bones.FootR.position.clone() };
    this.shin = legLengths(this.root).shin * SCALE;

    this.play('Idle', 0);
    this.mixer.update(0.001);
    this.setSeatAngles(0);
    this.poseSeated();
    this.root.updateMatrixWorld(true);
    // Hip height above the rig origin is fixed by the pose, so a chair's root height is known up front.
    this.hipOffset = this.bones.Hips.getWorldPosition(_v).y - this.root.position.y;
    this.standPose();
  }

  // Swap the character model at runtime, e.g. after editing your own agent. The new body has different
  // proportions, so the agent stands up and starts again rather than keeping a pose built for the old one.
  useModel(gltf, skin) {
    const cell = this.cell;
    if (this.seat !== null) { this.world.taken.delete(this.seat); this.seat = null; }
    this.target = null;
    this.path = [];
    this.scene.remove(this.root);
    this.adopt(gltf, skin);
    this.cell = cell >= 0 ? cell : this.world.nav.free[0];
    this.root.position.copy(this.world.nav.toWorld(this.cell));
    this.state = 'idle';
    this.timer = 0.5;
  }

  play(name, fade = 0.25) {
    const clip = this.clips[name];
    if (!clip || this.currentName === name) return;
    const action = this.mixer.clipAction(clip);
    action.reset().fadeIn(fade).play();
    if (this.current) this.current.fadeOut(fade);
    this.current = action; this.currentName = name;
  }

  pick(range) { return range[0] + this.rand() * (range[1] - range[0]); }

  // --- seated pose ---------------------------------------------------------
  setSeatAngles(yaw) {
    const turn = (v) => v.applyAxisAngle(BONE_AXIS, yaw).normalize();
    const t = THREE.MathUtils.degToRad(THIGH_TILT), s = THREE.MathUtils.degToRad(SHIN_TILT);
    this.thighDir = turn(new THREE.Vector3(0, -Math.sin(t), Math.cos(t)));
    this.shinDir = turn(new THREE.Vector3(0, -Math.cos(s), -Math.sin(s)));
  }

  poseSeated() {
    this.root.updateMatrixWorld(true);
    for (const s of ['L', 'R']) aimBone(this.bones[`UpperLeg${s}`], this.thighDir);
    this.root.updateMatrixWorld(true);
    for (const s of ['L', 'R']) aimBone(this.bones[`LowerLeg${s}`], this.shinDir);
    this.root.updateMatrixWorld(true);
    for (const s of ['L', 'R']) {
      this.bones[`LowerLeg${s}`].getWorldPosition(_knee).addScaledVector(this.shinDir, this.shin);
      this.bones[`Foot${s}`].position.copy(this.rootBone.worldToLocal(_knee));
      this.bones[`Foot${s}`].quaternion.identity();
    }
  }

  // Hand the legs back to the animation clips.
  standPose() {
    this.bones.FootL.position.copy(this.footRest.L);
    this.bones.FootR.position.copy(this.footRest.R);
  }

  seatedRootY(seat) { return (seat.y ?? 0.95) + HIP_RISE - this.hipOffset; }

  // --- movement ------------------------------------------------------------
  glide(to, then) {
    this.glideFrom = this.root.position.clone();
    this.glideTo = to;
    this.glideT = 0;
    this.glideThen = then;
    this.state = 'glide';
  }

  takeSeat(idx) {
    const seat = this.world.seats[idx];
    this.target = null;
    this.seat = idx;
    this.root.rotation.y = seat.yaw;
    this.setSeatAngles(seat.yaw);
    this.play('Idle');
    this.glide(new THREE.Vector3(seat.pos[0], this.seatedRootY(seat), seat.pos[2]), () => {
      this.state = 'sit';
      this.timer = this.pick(SIT_SECONDS);
    });
  }

  leaveSeat() {
    const idx = this.seat;
    this.play('Walk');
    this.glide(this.world.nav.toWorld(this.cell), () => {
      this.world.taken.delete(idx);
      this.seat = null;
      this.standPose();
      this.pickDestination();
    });
  }

  pickDestination() {
    const nav = this.world.nav;
    if (this.cell < 0) this.cell = nav.nearestFree(this.root.position.x, this.root.position.z);
    if (this.rand() < SEAT_CHANCE) {
      const free = this.world.seats.map((_, i) => i).filter((i) => !this.world.taken.has(i) && this.world.approach[i] >= 0);
      for (let tries = 0; tries < 4 && free.length; tries++) {
        const idx = free[Math.floor(this.rand() * free.length)];
        const p = nav.path(this.cell, this.world.approach[idx]);
        if (!p) continue;
        this.world.taken.add(idx);
        this.target = idx;
        // Already standing at the chair: sit now, or the empty path would strand the claim forever.
        if (!p.length) { this.takeSeat(idx); return; }
        this.path = p; this.play('Walk'); this.state = 'walk'; return;
      }
    }
    for (let tries = 0; tries < 8; tries++) {
      const p = nav.path(this.cell, nav.free[Math.floor(this.rand() * nav.free.length)]);
      if (p && p.length > 4) { this.target = null; this.path = p; this.play('Walk'); this.state = 'walk'; return; }
    }
    this.state = 'idle'; this.timer = this.pick(IDLE_SECONDS);
  }

  faceToward(target) {
    const dx = target.x - this.root.position.x, dz = target.z - this.root.position.z;
    if (dx * dx + dz * dz > 1e-6) this.root.rotation.y = Math.atan2(dx, dz);
  }

  update(dt) {
    this.mixer.update(dt);
    switch (this.state) {
      case 'sit':
        this.poseSeated();
        if ((this.timer -= dt) <= 0) this.leaveSeat();
        break;
      case 'glide': {
        this.glideT = Math.min(1, this.glideT + dt / STEP_SECONDS);
        const e = this.glideT * this.glideT * (3 - 2 * this.glideT); // smoothstep
        this.root.position.lerpVectors(this.glideFrom, this.glideTo, e);
        if (this.seat !== null) this.poseSeated();
        if (this.glideT >= 1) this.glideThen();
        break;
      }
      case 'walk': {
        if (!this.path.length) {
          if (this.target !== null) this.takeSeat(this.target);
          else { this.state = 'idle'; this.timer = this.pick(IDLE_SECONDS); }
          break;
        }
        const next = this.world.nav.toWorld(this.path[0]);
        const step = SPEED * dt;
        const d = next.clone().sub(this.root.position);
        this.faceToward(next);
        if (d.length() <= step) {
          this.root.position.copy(next);
          this.cell = this.path.shift();
          if (!this.path.length) {
            if (this.target !== null) this.takeSeat(this.target);
            else { this.play('Idle'); this.state = 'idle'; this.timer = this.pick(IDLE_SECONDS); }
          }
        } else this.root.position.add(d.normalize().multiplyScalar(step));
        break;
      }
      default:
        this.play('Idle');
        if ((this.timer -= dt) <= 0) this.pickDestination();
    }
  }
}

// pool caps how many of the cast's models are fetched at all. Each rig is about 2 MB, so the landing
// page's hero draws its crowd from a handful rather than pulling the whole wardrobe down.
export async function initAgents(scene, { people = 20, seed = 1, chars = 'chibi', player = null, pool = 0 } = {}) {
  const cast = CHAR_SETS[chars] ?? CHAR_SETS.chibi;
  SCALE = cast.scale;
  const nav = new Nav(await (await fetch('/nav.json')).json());
  const loader = new GLTFLoader();
  const models = new Map();
  const load = async (name) => {
    if (!models.has(name)) models.set(name, loader.loadAsync(`/${cast.dir}/${name}.gltf`));
    return models.get(name);
  };
  const gltfs = await Promise.all((pool ? cast.names.slice(0, pool) : cast.names).map(load));
  const world = {
    nav,
    seats: nav.seats,
    taken: new Set(),
    // Where someone stands to get in or out of each chair: chairs themselves block the grid.
    approach: nav.seats.map((s) => nav.nearestFree(s.pos[0], s.pos[2])),
  };

  // The person you created takes the first desk; everyone else is drawn from the cast.
  const yours = player ? await load(cast.names.includes(player.model) ? player.model : cast.names[0]) : null;

  const pick = rng(seed);
  const agents = [];
  const seatOrder = nav.seats.map((_, i) => i).sort(() => pick() - 0.5);
  for (let i = 0; i < people; i++) {
    const drawn = gltfs[Math.floor(pick() * gltfs.length)];   // always drawn, so the sequence is stable
    const isYou = yours && i === 0;
    const p = new Person(isYou ? yours : drawn, scene, seed * 977 + i * 31, world, isYou ? player.skin : undefined);
    if (isYou) p.nickname = player.nickname;
    // Start most of the office seated, the rest already on their feet.
    const idx = seatOrder[i];
    if (idx !== undefined && world.approach[idx] >= 0 && pick() < 0.75) {
      const seat = nav.seats[idx];
      world.taken.add(idx);
      p.seat = idx;
      p.cell = world.approach[idx];
      p.root.rotation.y = seat.yaw;
      p.root.position.set(seat.pos[0], p.seatedRootY(seat), seat.pos[2]);
      p.setSeatAngles(seat.yaw);
      p.state = 'sit';
      p.timer = p.pick(SIT_SECONDS);
    } else {
      p.cell = nav.free[Math.floor(pick() * nav.free.length)];
      p.root.position.copy(nav.toWorld(p.cell));
      p.timer = p.pick(IDLE_SECONDS);
    }
    agents.push(p);
  }

  window.__agents = agents; // debug: inspect state from headless tests
  return { update: (dt) => agents.forEach((a) => a.update(dt)), list: agents, count: agents.length, load };
}
