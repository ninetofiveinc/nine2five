// List the disconnected walkable regions in nav.json, largest first, with their world extents.
import { readFileSync } from 'node:fs';

const nav = JSON.parse(readFileSync('C:/Users/Galih Putra/marketmining/public/nav.json', 'utf8'));
const { walk, w, h, cell, origin } = nav;
const seen = new Uint8Array(walk.length);
const regions = [];
for (let s = 0; s < walk.length; s++) {
  if (walk[s] !== '1' || seen[s]) continue;
  const cells = []; const q = [s]; seen[s] = 1;
  while (q.length) {
    const c = q.pop(); cells.push(c);
    const x = c % w;
    for (const n of [c - w, c + w, x > 0 ? c - 1 : -1, x < w - 1 ? c + 1 : -1]) {
      if (n < 0 || n >= walk.length || seen[n] || walk[n] !== '1') continue;
      seen[n] = 1; q.push(n);
    }
  }
  const xs = cells.map((c) => origin[0] + ((c % w) + 0.5) * cell), zs = cells.map((c) => origin[1] + (Math.floor(c / w) + 0.5) * cell);
  regions.push({ n: cells.length, x: [Math.min(...xs), Math.max(...xs)], z: [Math.min(...zs), Math.max(...zs)] });
}
regions.sort((a, b) => b.n - a.n);
for (const r of regions.slice(0, 10)) {
  console.log(`${String(r.n).padStart(5)} cells  x[${r.x[0].toFixed(1)},${r.x[1].toFixed(1)}] z[${r.z[0].toFixed(1)},${r.z[1].toFixed(1)}]`);
}
console.log(`total regions ${regions.length}`);
