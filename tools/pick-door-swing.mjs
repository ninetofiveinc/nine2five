// For each SO_Door leaf, try swinging +90 / -90 from its closed angle and report how much open
// floor each option lands on. Used once to choose the ROT_FIX angles baked into parse-demo.mjs.
import { readFileSync } from 'node:fs';

const ROOT = 'C:/Users/Galih Putra/marketmining';
const layout = JSON.parse(readFileSync(`${ROOT}/public/layout.json`, 'utf8'));
const nav = JSON.parse(readFileSync(`${ROOT}/public/nav.json`, 'utf8'));
const verts = readFileSync(`${ROOT}/public/models/SO_Door.obj`, 'utf8')
  .split(/\r?\n/).filter((l) => l.startsWith('v ')).map((l) => l.split(/\s+/).slice(1, 4).map(Number));

const yawOf = (q) => Math.atan2(2 * (q[3] * q[1] + q[0] * q[2]), 1 - 2 * (q[1] * q[1] + q[2] * q[2]));
const cellAt = (x, z) => {
  const i = Math.floor((x - nav.origin[0]) / nav.cell), j = Math.floor((z - nav.origin[1]) / nav.cell);
  return i < 0 || j < 0 || i >= nav.w || j >= nav.h ? '-' : nav.walk[j * nav.w + i];
};

layout.filter((i) => i.model === 'SO_Door').forEach((i, k) => {
  // Three-space hinge; the mesh pivot already sits on the hinge edge (local x0,z0).
  const hx = -i.pos[0], hz = i.pos[2];
  const closed = yawOf([i.rot[0], -i.rot[1], -i.rot[2], i.rot[3]]);
  const report = [];
  for (const deg of [90, -90]) {
    const a = closed + deg * Math.PI / 180;
    let free = 0, total = 0;
    for (const v of verts) {
      const x = hx + v[0] * Math.cos(a) + v[2] * Math.sin(a);
      const z = hz - v[0] * Math.sin(a) + v[2] * Math.cos(a);
      total++; if (cellAt(x, z) === '1') free++;
    }
    const tipX = hx + 2 * Math.cos(a), tipZ = hz - 2 * Math.sin(a);
    report.push(`${deg > 0 ? '+90' : '-90'}: openFloor ${String(Math.round(100 * free / total)).padStart(3)}%  tip(${tipX.toFixed(1)},${tipZ.toFixed(1)})=${cellAt(tipX, tipZ)}`);
  }
  console.log(`door${k + 1} hinge(${hx.toFixed(2)},${hz.toFixed(2)}) closedYaw ${(closed * 180 / Math.PI).toFixed(0).padStart(5)}   ${report.join('   ')}`);
});
