// Build a walkability grid + seat list from layout.json and OBJ geometry.
// Output public/nav.json: { origin:[x,z], cell, w, h, walk: "0/1 string row-major", seats:[{pos:[x,y,z], yaw}] }
// Coordinates are in Three.js space (Unity layout mirrored on X).
import { readFileSync, writeFileSync } from 'node:fs';

const ROOT = 'C:/Users/Galih Putra/marketmining';
const layout = JSON.parse(readFileSync(`${ROOT}/public/layout.json`, 'utf8'));
const ALIAS = { Floor_Carpet_Grey: 'Floor_Carpet_Grey51', SO_Wall_Elevator: 'SO_Wall_Elevator2', SO_Bookbox_03: 'SO_Bookbox_02' };
const CELL = 0.5;

const meshCache = new Map();
// Returns { verts:[[x,y,z]], tris:[[i,j,k]] } from an OBJ (polygons fan-triangulated)
function mesh(model) {
  model = ALIAS[model] ?? model;
  if (!meshCache.has(model)) {
    let txt = '';
    try { txt = readFileSync(`${ROOT}/public/models/${model}.obj`, 'utf8'); } catch { /* missing model: no footprint */ }
    const verts = [], tris = [];
    for (const l of txt.split(/\r?\n/)) {
      if (l.startsWith('v ')) verts.push(l.split(/\s+/).slice(1, 4).map(Number));
      else if (l.startsWith('f ')) {
        const idx = l.split(/\s+/).slice(1).map((t) => +t.split('/')[0] - 1);
        for (let k = 1; k + 1 < idx.length; k++) tris.push([idx[0], idx[k], idx[k + 1]]);
      }
    }
    meshCache.set(model, { verts, tris });
  }
  return meshCache.get(model);
}

// Unity -> Three: mirror X. Same convention as src/main.js toThree().
const toThreeQuat = ([x, y, z, w]) => [x, -y, -z, w];
const toThreePos = ([x, y, z]) => [-x, y, z];
const rotate = ([qx, qy, qz, qw], [vx, vy, vz]) => {
  const ix = qw * vx + qy * vz - qz * vy, iy = qw * vy + qz * vx - qx * vz, iz = qw * vz + qx * vy - qy * vx, iw = -qx * vx - qy * vy - qz * vz;
  return [ix * qw + iw * -qx + iy * -qz - iz * -qy, iy * qw + iw * -qy + iz * -qx - ix * -qz, iz * qw + iw * -qz + ix * -qy - iy * -qx];
};
const yawOf = ([x, y, z, w]) => Math.atan2(2 * (w * y + x * z), 1 - 2 * (y * y + z * z));

const isFloor = (m) => /^(SO_Floor|Floor_Carpet)/.test(m);

// Door leaves are NOT ignored: now that they stand open, agents should walk around them, not through.
const ignore = (m) => /Ceiling|Light|Rug|ExitSign|Lightswitch|PowerOutlet|Clock|Painting|Photo|Pinboard|AwardFrame|Calendar|Whiteboard|WindowBlinds|Drain|Mirror|HandDryer|PaperTowel|SoapDispenser/.test(m);

// Height of a chair's seat pan: the upward-facing surface with the most area in the sitting band.
// Chairs differ (stool, task chair, armchair), and characters must be placed per chair, not by a constant.
function seatTop(pts, tris) {
  const area = new Map();
  for (const [a, b, c] of tris) {
    const p0 = pts[a], p1 = pts[b], p2 = pts[c];
    const u = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]], v = [p2[0] - p0[0], p2[1] - p0[1], p2[2] - p0[2]];
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const len = Math.hypot(...n);
    if (!len || Math.abs(n[1] / len) < 0.8) continue;
    const y = (p0[1] + p1[1] + p2[1]) / 3;
    if (y < 0.3 || y > 1.6) continue;
    const k = (Math.round(y * 20) / 20).toFixed(2);
    area.set(k, (area.get(k) ?? 0) + len / 2);
  }
  // A backrest top can match the seat pan in area, so among the big surfaces take the lowest one.
  const max = Math.max(0, ...area.values());
  if (!max) return 0.95;
  return Math.min(...[...area].filter(([, a]) => a >= 0.6 * max).map(([k]) => +k));
}

// Up-facing triangles in a height band, with their area and centre: how sittable surfaces are found.
function upFaces(pts, tris, yLo, yHi) {
  const out = [];
  for (const [a, b, c] of tris) {
    const p0 = pts[a], p1 = pts[b], p2 = pts[c];
    const u = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]], v = [p2[0] - p0[0], p2[1] - p0[1], p2[2] - p0[2]];
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const len = Math.hypot(...n);
    if (!len || n[1] / len < 0.8) continue;
    const y = (p0[1] + p1[1] + p2[1]) / 3;
    if (y < yLo || y > yHi) continue;
    out.push({ x: (p0[0] + p1[0] + p2[0]) / 3, z: (p0[2] + p1[2] + p2[2]) / 3, y, area: len / 2 });
  }
  return out;
}

const weighted = (list, k) => list.reduce((s, f) => s + f[k] * f.area, 0) / list.reduce((s, f) => s + f.area, 0);

// A sofa seats more than one person and its own orientation is unknown, so both come from the shape:
// the cushion is the big low pad, the backrest is what sits above it, and you face away from the back.
function couchSeats(pts, tris) {
  const pads = upFaces(pts, tris, 0.3, 1.1);
  if (!pads.length) return [];
  const level = seatTop(pts, tris);
  const cushion = pads.filter((f) => Math.abs(f.y - level) < 0.08);
  if (!cushion.length) return [];

  const back = pts.filter(([, y]) => y > level + 0.3);
  if (!back.length) return [];
  const bx = back.reduce((s, v) => s + v[0], 0) / back.length;
  const bz = back.reduce((s, v) => s + v[2], 0) / back.length;
  const cx = weighted(cushion, 'x'), cz = weighted(cushion, 'z');
  const dx = cx - bx, dz = cz - bz;
  if (Math.hypot(dx, dz) < 1e-3) return [];
  const yaw = Math.atan2(dx, dz);                    // facing away from the backrest

  // Spread seats along the cushion's long axis, which is at right angles to the facing.
  const ax = Math.cos(yaw), az = -Math.sin(yaw);
  const along = cushion.map((f) => (f.x - cx) * ax + (f.z - cz) * az);
  const span = Math.max(...along) - Math.min(...along);
  const count = Math.min(3, Math.max(1, Math.round(span / 1.3)));
  return Array.from({ length: count }, (_, i) => {
    const t = count === 1 ? 0 : (i / (count - 1) - 0.5) * span * 0.62;
    return { pos: [cx + ax * t, 0, cz + az * t], yaw, y: level, model: 'sofa' };
  });
}

// Toilets are modelled inside the stall rather than as their own objects, so each cubicle's seat is
// the small pad at sitting height; clustering the pads along x separates the cubicles.
function toiletSeats(pts, tris, yaw) {
  const pads = upFaces(pts, tris, 0.7, 1.1).sort((a, b) => a.x - b.x);
  const groups = [];
  for (const f of pads) {
    const last = groups.at(-1);
    if (last && f.x - last.at(-1).x < 0.8) last.push(f); else groups.push([f]);
  }
  return groups.filter((g) => g.length > 3).map((g) => ({
    pos: [weighted(g, 'x'), 0, weighted(g, 'z')],
    yaw,                                             // sit facing the cubicle door
    y: weighted(g, 'y'),
    model: 'toilet',
  }));
}

// Synty models the stall doors shut inside the same mesh, which seals every cubicle. The office shows
// them swung open, so their triangles are left out of the walkable grid.
const skipTri = (model, local) => model === 'SO_ToiletStall_02' && local.every(([, , z]) => z > 1.6);

const BODY_LO = 0.3, BODY_HI = 2.5; // height band a walking body occupies
const box = (ps) => ps.reduce((b, [x, y, z]) => [Math.min(b[0], x), Math.min(b[1], z), Math.max(b[2], x), Math.max(b[3], z), Math.min(b[4], y), Math.max(b[5], y)], [1e9, 1e9, -1e9, -1e9, 1e9, -1e9]);

const floorBoxes = [], blockBoxes = [], seats = [];
for (const it of layout) {
  const q = toThreeQuat(it.rot), p = toThreePos(it.pos);
  const { verts, tris } = mesh(it.model);
  if (!verts.length) continue;
  const pts = verts.map((v) => rotate(q, v.map((c, i) => c * it.scale[i])).map((c, i) => c + p[i]));
  if (isFloor(it.model)) { floorBoxes.push(box(pts)); continue; }
  if (/^SO_Chair/.test(it.model)) seats.push({ pos: p, yaw: yawOf(q), y: seatTop(pts, tris), model: it.model });
  else if (/^SO_Couch/.test(it.model)) seats.push(...couchSeats(pts, tris));
  else if (it.model === 'SO_ToiletStall_02') seats.push(...toiletSeats(pts, tris, yawOf(q)));
  if (ignore(it.model)) continue;
  const whole = box(pts);
  if (whole[4] > 1.2) continue; // desk-top clutter, does not block walking
  if (whole[5] < 0.6) continue; // flat things on the floor
  // Per-triangle footprints keep doorways open: the lintel above a door sits outside the body band.
  for (const [a, b, c] of tris) {
    if (skipTri(it.model, [verts[a], verts[b], verts[c]])) continue;
    const t = [pts[a], pts[b], pts[c]];
    const tb = box(t);
    if (tb[5] < BODY_LO || tb[4] > BODY_HI) continue;
    blockBoxes.push(tb);
  }
}

const all = floorBoxes;
const minX = Math.min(...all.map((b) => b[0])), minZ = Math.min(...all.map((b) => b[1]));
const maxX = Math.max(...all.map((b) => b[2])), maxZ = Math.max(...all.map((b) => b[3]));
const w = Math.ceil((maxX - minX) / CELL), h = Math.ceil((maxZ - minZ) / CELL);
const inBox = (b, x, z, pad = 0) => x >= b[0] - pad && x <= b[2] + pad && z >= b[1] - pad && z <= b[3] + pad;
let walk = '';
let free = 0; // eslint-disable-line prefer-const
for (let j = 0; j < h; j++) {
  for (let i = 0; i < w; i++) {
    const x = minX + (i + 0.5) * CELL, z = minZ + (j + 0.5) * CELL;
    const onFloor = floorBoxes.some((b) => inBox(b, x, z));
    const blocked = onFloor && blockBoxes.some((b) => inBox(b, x, z, 0.25)); // 0.25 = half body width clearance
    const ok = onFloor && !blocked;
    if (ok) free++;
    walk += ok ? '1' : '0';
  }
}
// Drop pockets too small to wander in (toilet stalls, gaps behind furniture). A walker spawning in one
// would have nowhere to path to and would idle forever, so they must not count as walkable at all.
const MIN_REGION = 30;
const region = new Int32Array(walk.length).fill(-1);
const sizes = [];
for (let s = 0; s < walk.length; s++) {
  if (walk[s] !== '1' || region[s] !== -1) continue;
  const id = sizes.length; let size = 0; const q = [s]; region[s] = id;
  while (q.length) {
    const c = q.pop(); size++;
    const x = c % w;
    for (const n of [c - w, c + w, x > 0 ? c - 1 : -1, x < w - 1 ? c + 1 : -1]) {
      if (n < 0 || n >= walk.length || region[n] !== -1 || walk[n] !== '1') continue;
      region[n] = id; q.push(n);
    }
  }
  sizes.push(size);
}
walk = [...walk].map((c, i) => (c === '1' && sizes[region[i]] < MIN_REGION ? '0' : c)).join('');
const kept = sizes.filter((s) => s >= MIN_REGION);
const keptCells = kept.reduce((a, b) => a + b, 0);

writeFileSync(`${ROOT}/public/nav.json`, JSON.stringify({ origin: [minX, minZ], cell: CELL, w, h, walk, seats }));
console.log(`grid ${w}x${h}, free cells ${free} -> ${keptCells}, seats ${seats.length}, blockers ${blockBoxes.length}`);
console.log(`rooms kept ${kept.length} (sizes ${kept.sort((a, b) => b - a).join(', ')}), pockets dropped ${sizes.length - kept.length}`);
// Print an ASCII preview for a quick sanity check
for (let j = 0; j < h; j += 2) console.log(walk.slice(j * w, (j + 1) * w).replace(/1/g, '.').replace(/0/g, '#'));
