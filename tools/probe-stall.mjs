// Why is the inside of a toilet cubicle unwalkable? Print the blocker triangles covering a point.
import { readFileSync } from 'node:fs';

const ROOT = 'C:/Users/Galih Putra/marketmining';
const layout = JSON.parse(readFileSync(`${ROOT}/public/layout.json`, 'utf8'));
const item = layout.find((i) => i.model === 'SO_ToiletStall_02');

const txt = readFileSync(`${ROOT}/public/models/SO_ToiletStall_02.obj`, 'utf8');
const verts = [], tris = [];
for (const l of txt.split(/\r?\n/)) {
  if (l.startsWith('v ')) verts.push(l.split(/\s+/).slice(1, 4).map(Number));
  else if (l.startsWith('f ')) {
    const idx = l.split(/\s+/).slice(1).map((t) => +t.split('/')[0] - 1);
    for (let k = 1; k + 1 < idx.length; k++) tris.push([idx[0], idx[k], idx[k + 1]]);
  }
}

const rot = ([x, y, z, w], [vx, vy, vz]) => {
  const ix = w * vx + y * vz - z * vy, iy = w * vy + z * vx - x * vz, iz = w * vz + x * vy - y * vx, iw = -x * vx - y * vy - z * vz;
  return [ix * w + iw * -x + iy * -z - iz * -y, iy * w + iw * -y + iz * -x - ix * -z, iz * w + iw * -z + ix * -y - iy * -x];
};
const q = [item.rot[0], -item.rot[1], -item.rot[2], item.rot[3]], p = [-item.pos[0], item.pos[1], item.pos[2]];
const pts = verts.map((v) => rot(q, v.map((c, i) => c * item.scale[i])).map((c, i) => c + p[i]));

const BODY_LO = 0.3, BODY_HI = 2.5;
const probe = [-16.6, -3.6];   // middle of the first cubicle, in front of where a toilet would be
const hits = [];
let blockers = 0;
for (const [a, b, c] of tris) {
  const t = [pts[a], pts[b], pts[c]];
  const bb = t.reduce((o, [x, y, z]) => [Math.min(o[0], x), Math.min(o[1], z), Math.max(o[2], x), Math.max(o[3], z), Math.min(o[4], y), Math.max(o[5], y)], [1e9, 1e9, -1e9, -1e9, 1e9, -1e9]);
  if (bb[5] < BODY_LO || bb[4] > BODY_HI) continue;
  blockers++;
  const pad = 0.25;
  if (probe[0] >= bb[0] - pad && probe[0] <= bb[2] + pad && probe[1] >= bb[1] - pad && probe[1] <= bb[3] + pad) {
    hits.push({ x: [+bb[0].toFixed(2), +bb[2].toFixed(2)], z: [+bb[1].toFixed(2), +bb[3].toFixed(2)], y: [+bb[4].toFixed(2), +bb[5].toFixed(2)], area: +((bb[2] - bb[0]) * (bb[3] - bb[1])).toFixed(2) });
  }
}
hits.sort((a, b) => b.area - a.area);
console.log(`triangles ${tris.length}, in the body band ${blockers}, covering ${probe}: ${hits.length}`);
console.log(hits.slice(0, 8));
