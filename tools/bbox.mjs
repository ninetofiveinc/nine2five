// Print world-space footprints (Three coords) so rooms can be measured before moving them.
import { readFileSync } from 'node:fs';

const ROOT = 'C:/Users/Galih Putra/marketmining';
const layout = JSON.parse(readFileSync(`${ROOT}/public/layout.json`, 'utf8'));
const ALIAS = { Floor_Carpet_Grey: 'Floor_Carpet_Grey51', SO_Wall_Elevator: 'SO_Wall_Elevator2', SO_Bookbox_03: 'SO_Bookbox_02' };
const cache = new Map();
const verts = (m) => {
  m = ALIAS[m] ?? m;
  if (!cache.has(m)) {
    let t = '';
    try { t = readFileSync(`${ROOT}/public/models/${m}.obj`, 'utf8'); } catch { /* fbx-only model */ }
    cache.set(m, t.split(/\r?\n/).filter((l) => l.startsWith('v ')).map((l) => l.split(/\s+/).slice(1, 4).map(Number)));
  }
  return cache.get(m);
};
const rot = ([x, y, z, w], [vx, vy, vz]) => {
  const ix = w * vx + y * vz - z * vy, iy = w * vy + z * vx - x * vz, iz = w * vz + x * vy - y * vx, iw = -x * vx - y * vy - z * vz;
  return [ix * w + iw * -x + iy * -z - iz * -y, iy * w + iw * -y + iz * -x - ix * -z, iz * w + iw * -z + ix * -y - iy * -x];
};

export function worldBox(item) {
  const q = [item.rot[0], -item.rot[1], -item.rot[2], item.rot[3]], p = [-item.pos[0], item.pos[1], item.pos[2]];
  const pts = verts(item.model).map((v) => rot(q, v.map((c, i) => c * item.scale[i])).map((c, i) => c + p[i]));
  if (!pts.length) return null;
  return pts.reduce((b, [x, y, z]) => [Math.min(b[0], x), Math.min(b[1], y), Math.min(b[2], z), Math.max(b[3], x), Math.max(b[4], y), Math.max(b[5], z)], [1e9, 1e9, 1e9, -1e9, -1e9, -1e9]);
}

const merge = (boxes) => boxes.reduce((a, b) => a.map((v, i) => (i < 3 ? Math.min(v, b[i]) : Math.max(v, b[i]))));
const fmt = (b) => `x[${b[0].toFixed(2)}, ${b[3].toFixed(2)}] y[${b[1].toFixed(2)}, ${b[4].toFixed(2)}] z[${b[2].toFixed(2)}, ${b[5].toFixed(2)}]`;

if (process.argv[1]?.endsWith('bbox.mjs')) {
  const detached = layout.filter((i) => { const x = -i.pos[0], z = i.pos[2]; return x > -24 && x < -11 && z > -20 && z < -8; });
  const rest = layout.filter((i) => !detached.includes(i));
  console.log(`detached room: ${detached.length} objects  ${fmt(merge(detached.map(worldBox).filter(Boolean)))}`);
  console.log(`main block:    ${rest.length} objects  ${fmt(merge(rest.map(worldBox).filter(Boolean)))}`);

  const tables = layout.filter((i) => /TablePreset|SO_Table/.test(i.model));
  for (const t of tables) console.log(`table ${t.model}  ${fmt(worldBox(t))}`);

  // Where does floor exist? Print the footprint of every floor tile so gaps are visible.
  const floors = layout.filter((i) => /^(SO_Floor|Floor_Carpet)/.test(i.model)).map(worldBox).filter(Boolean);
  const xs = [...new Set(floors.map((b) => `${b[0].toFixed(0)}..${b[3].toFixed(0)}`))].sort();
  console.log(`floor tiles: ${floors.length}, x spans ${xs.join(' ')}`);
  console.log(`floor extent ${fmt(merge(floors))}`);
}
