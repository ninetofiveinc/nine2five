// Parse Synty's Demo.unity (YAML) into a flat layout.json for Three.js.
// Output: [{ model, pos:[x,y,z], rot:[x,y,z,w], scale:[x,y,z] }] in Unity (left-handed) space.
import { readFileSync, writeFileSync } from 'node:fs';

const SRC = 'C:/Users/Galih Putra/marketmining/assets-src';
const yaml = readFileSync(`${SRC}/Demo.unity.yaml`, 'utf8');
const guidToName = Object.fromEntries(
  readFileSync(`${SRC}/office-unity-guidmap.tsv`, 'utf8')
    .split(/\r?\n/).filter(Boolean)
    .map((l) => l.split('\t'))
    .filter(([, p]) => /\.(prefab|fbx)$/.test(p))
    .map(([g, p]) => [g, p.split('/').pop().replace(/\.(prefab|fbx)$/, '')]),
);

const blocks = yaml.split(/^--- /m).slice(1);
const transforms = {}; // fileID -> {pos, rot, scale, parent}
const strippedToInstance = {}; // stripped transform fileID -> owning PrefabInstance fileID
const instances = [];

for (const b of blocks) {
  const head = b.match(/^!u!(\d+) &(\d+)( stripped)?/);
  if (!head) continue;
  const [, type, id, stripped] = head;
  if (type === '4' && stripped) {
    strippedToInstance[id] = b.match(/m_PrefabInstance: \{fileID: (\d+)\}/)[1];
  }
  if (type === '4' && !stripped) {
    const v = (k) => b.match(new RegExp(`${k}: \\{x: ([^,]+), y: ([^,]+), z: ([^,}]+)(?:, w: ([^}]+))?\\}`));
    const p = v('m_LocalPosition'), r = v('m_LocalRotation'), s = v('m_LocalScale');
    transforms[id] = {
      pos: [+p[1], +p[2], +p[3]],
      rot: [+r[1], +r[2], +r[3], +r[4]],
      scale: [+s[1], +s[2], +s[3]],
      parent: b.match(/m_Father: \{fileID: (\d+)\}/)[1],
    };
  }
  if (type === '1001') {
    const guid = b.match(/m_SourcePrefab: \{fileID: \d+, guid: ([0-9a-f]+)/)?.[1];
    const model = guidToName[guid];
    if (!model) continue;
    // Multi-object prefabs (e.g. toilet stalls with door children) carry modifications for several
    // transforms. Only the instance root gets an m_RootOrder entry, so read pos/rot/scale from that target only.
    const rootT = b.match(/target: \{fileID: (\d+), guid: [0-9a-f]+, type: \d\}\n\s+propertyPath: m_RootOrder/)?.[1];
    const mod = (k, d) => {
      const re = rootT
        ? new RegExp(`target: \\{fileID: ${rootT}, guid: [0-9a-f]+, type: \\d\\}\\n\\s+propertyPath: ${k}\\n\\s+value: ([-.0-9e]+)`)
        : new RegExp(`propertyPath: ${k}\\n\\s+value: ([-.0-9e]+)`);
      const m = b.match(re); return m ? +m[1] : d;
    };
    instances.push({
      id,
      model,
      parent: b.match(/m_TransformParent: \{fileID: (\d+)\}/)[1],
      pos: [mod('m_LocalPosition.x', 0), mod('m_LocalPosition.y', 0), mod('m_LocalPosition.z', 0)],
      rot: [mod('m_LocalRotation.x', 0), mod('m_LocalRotation.y', 0), mod('m_LocalRotation.z', 0), mod('m_LocalRotation.w', 1)],
      scale: [mod('m_LocalScale.x', 1), mod('m_LocalScale.y', 1), mod('m_LocalScale.z', 1)],
    });
  }
}

// Quaternion helpers (x,y,z,w)
const qmul = (a, b) => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
];
const qrot = (q, v) => {
  const [x, y, z, w] = q, [vx, vy, vz] = v;
  const ix = w * vx + y * vz - z * vy, iy = w * vy + z * vx - x * vz, iz = w * vz + x * vy - y * vx, iw = -x * vx - y * vy - z * vz;
  return [ix * w + iw * -x + iy * -z - iz * -y, iy * w + iw * -y + iz * -x - ix * -z, iz * w + iw * -z + ix * -y - iy * -x];
};

const instanceById = Object.fromEntries(instances.map((i) => [i.id, i]));
// Resolve a parent fileID to a transform: either a plain Transform or a nested PrefabInstance root
const parentOf = (pid) => transforms[pid] ?? instanceById[strippedToInstance[pid]];

// Compose child local transform with ancestor chain -> world (Unity space)
function toWorld(local, parentId) {
  let { pos, rot, scale } = local;
  let pid = parentId;
  let missing = false;
  while (pid && pid !== '0') {
    const t = parentOf(pid);
    if (!t) { missing = true; break; }
    pos = qrot(t.rot, pos.map((c, i) => c * t.scale[i])).map((c, i) => c + t.pos[i]);
    rot = qmul(t.rot, rot);
    scale = scale.map((c, i) => c * t.scale[i]);
    pid = t.parent;
  }
  return { pos, rot, scale, missing };
}

// Synty's demo drops the toilet stall 1.23 units off the bathroom grid, so it pokes through the left
// wall. Snap it: middle divider lands on the tile line, back edge flush with the rear wall.
const POS_FIX = { SO_ToiletStall_02: [13.0, 0, -3.02] };

// Five door leaves sit closed inside their frames, so agents walked straight through them. Swing each
// one open into the side with real floor behind it (measured by tools/pick-door-swing.mjs).
// Key: "unityX,unityZ" of the leaf; value: wanted yaw in Three space, degrees.
// '8.05,3.5' is the bathroom door: Synty left it swung across its own frame, which sealed the room.
const DOOR_SWING = { '-8.49,-5.08': -90, '21.15,-9.95': 90, '-5.5,5.09': -90, '-22.07,-3.49': -180, '4.5,5.09': -90, '8.05,3.5': 0 };
const yawToUnityQuat = (deg) => { const h = -deg * Math.PI / 360; return [0, Math.sin(h), 0, Math.cos(h)]; };

// Synty ships this office as a separate island floating off the north-west corner. Give it a quarter
// turn so its doorway faces east, dock it against the meeting room's west wall and drop its raised
// slab to floor level, so the only way in is through the meeting room.
const MOVE = {
  box: { x: [-24, -11], z: [-20, -8] },  // which objects belong to that island, in Three space
  pivot: [-17.64, -14.84],               // island centre before the move
  to: [-18, 10],                         // island centre after the move
  turn: Math.PI / 2,                     // radians about Y
  dy: -0.36,                             // its floor sat one step above the main slab
};
// Walls that would end up doubled once the island is docked: the meeting room's west wall (replaced by
// the island's own doorway wall) and the island wall that lands on the bathroom's south wall.
// Walls that would end up doubled once the island is docked: the meeting room's west wall (replaced by
// the island's own doorway wall) and the island wall that lands on the bathroom's south wall.
const DROP = new Set(['SO_Wall@13,0,15', 'SO_Wall@13,0,10', 'SO_Wall@12.64,0.36,-14.84']);
const key = (m, p) => `${m}@${p.map((n) => +n.toFixed(2)).join(',')}`;

const inBox = (w, box) => { const x = -w.pos[0], z = w.pos[2]; return x > box.x[0] && x < box.x[1] && z > box.z[0] && z < box.z[1]; };

// Rotate about a pivot and re-seat at a new centre, all in Three space, then hand back Unity values.
function transform(w, spec) {
  const c = Math.cos(spec.turn), s = Math.sin(spec.turn);
  const dx = -w.pos[0] - spec.pivot[0], dz = w.pos[2] - spec.pivot[1];
  const nx = spec.to[0] + dx * c + dz * s;
  const nz = spec.to[1] - dx * s + dz * c;
  const spin = [0, Math.sin(spec.turn / 2), 0, Math.cos(spec.turn / 2)];
  const q = qmul(spin, [w.rot[0], -w.rot[1], -w.rot[2], w.rot[3]]);
  return { pos: [-nx, w.pos[1] + (spec.dy ?? 0), nz], rot: [q[0], -q[1], -q[2], q[3]], scale: w.scale };
}

let missingParents = 0;
let dropped = 0;
const layout = instances.map((i) => {
  const { missing, ...w } = toWorld(i, i.parent);
  if (missing) missingParents++;
  if (POS_FIX[i.model]) w.pos = POS_FIX[i.model];
  if (i.model === 'SO_Door') {
    const deg = DOOR_SWING[`${+w.pos[0].toFixed(2)},${+w.pos[2].toFixed(2)}`];
    if (deg !== undefined) w.rot = yawToUnityQuat(deg);
  }
  if (DROP.has(key(i.model, w.pos))) { dropped++; return null; }
  return { model: i.model, ...(inBox(w, MOVE.box) ? transform(w, MOVE) : w) };
}).filter(Boolean);
writeFileSync(`${SRC}/../public/layout.json`, JSON.stringify(layout));
console.log(`instances=${layout.length} transforms=${Object.keys(transforms).length} missingParents=${missingParents} droppedWalls=${dropped}`);
console.log('models used:', new Set(layout.map((l) => l.model)).size);
