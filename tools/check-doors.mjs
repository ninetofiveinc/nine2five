// Report which SO_Door leaves stand on walkable nav cells (i.e. an agent would walk through them).
import { readFileSync } from 'node:fs';

const ROOT = 'C:/Users/Galih Putra/marketmining';
const layout = JSON.parse(readFileSync(`${ROOT}/public/layout.json`, 'utf8'));
const nav = JSON.parse(readFileSync(`${ROOT}/public/nav.json`, 'utf8'));
const verts = readFileSync(`${ROOT}/public/models/SO_Door.obj`, 'utf8')
  .split(/\r?\n/).filter((l) => l.startsWith('v ')).map((l) => l.split(/\s+/).slice(1, 4).map(Number));

const rot = ([x, y, z, w], [vx, vy, vz]) => {
  const ix = w * vx + y * vz - z * vy, iy = w * vy + z * vx - x * vz, iz = w * vz + x * vy - y * vx, iw = -x * vx - y * vy - z * vz;
  return [ix * w + iw * -x + iy * -z - iz * -y, iy * w + iw * -y + iz * -x - ix * -z, iz * w + iw * -z + ix * -y - iy * -x];
};
const yaw = (q) => Math.atan2(2 * (q[3] * q[1] + q[0] * q[2]), 1 - 2 * (q[1] * q[1] + q[2] * q[2])) * 180 / Math.PI;

layout.filter((i) => i.model === 'SO_Door').forEach((i, k) => {
  const q = [i.rot[0], -i.rot[1], -i.rot[2], i.rot[3]], p = [-i.pos[0], i.pos[1], i.pos[2]];
  const pts = verts.map((v) => rot(q, v).map((c, j) => c + p[j]));
  const bb = pts.reduce((b, [x, , z]) => [Math.min(b[0], x), Math.min(b[1], z), Math.max(b[2], x), Math.max(b[3], z)], [1e9, 1e9, -1e9, -1e9]);
  let free = 0, tot = 0;
  for (let j = 0; j < nav.h; j++) for (let ii = 0; ii < nav.w; ii++) {
    const x = nav.origin[0] + (ii + 0.5) * nav.cell, z = nav.origin[1] + (j + 0.5) * nav.cell;
    if (x >= bb[0] && x <= bb[2] && z >= bb[1] && z <= bb[3]) { tot++; if (nav.walk[j * nav.w + ii] === '1') free++; }
  }
  console.log(`door${k + 1} hinge(${(-i.pos[0]).toFixed(2)},${i.pos[2].toFixed(2)}) yaw ${yaw(i.rot).toFixed(0).padStart(5)} bb x[${bb[0].toFixed(2)},${bb[2].toFixed(2)}] z[${bb[1].toFixed(2)},${bb[3].toFixed(2)}] cells ${tot} walkableUnder ${free}`);
});
