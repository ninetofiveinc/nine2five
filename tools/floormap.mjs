// ASCII map of where floor exists, so an empty spot next to a room is easy to pick by eye.
import { readFileSync } from 'node:fs';
import { worldBox } from './bbox.mjs';

const layout = JSON.parse(readFileSync('C:/Users/Galih Putra/marketmining/public/layout.json', 'utf8'));
const floors = layout.filter((i) => /^(SO_Floor|Floor_Carpet)/.test(i.model)).map((i) => ({ b: worldBox(i), m: i.model }));
const seats = layout.filter((i) => /^SO_Chair/.test(i.model)).map((i) => [-i.pos[0], i.pos[2]]);

const X0 = -26, X1 = 28, Z0 = -22, Z1 = 17, S = 1.25;
const cols = Math.round((X1 - X0) / S), rows = Math.round((Z1 - Z0) / S);
let head = '      ';
for (let c = 0; c < cols; c++) { const x = Math.round(X0 + c * S); head += c % 4 === 0 ? String(x).padStart(2).slice(-2, -1) : ' '; }
console.log(head);
for (let r = 0; r < rows; r++) {
  const z = Z0 + r * S + S / 2;
  let line = String(Math.round(z)).padStart(5) + ' ';
  for (let c = 0; c < cols; c++) {
    const x = X0 + c * S + S / 2;
    const chair = seats.some(([sx, sz]) => Math.abs(sx - x) < 0.8 && Math.abs(sz - z) < 0.8);
    const hit = floors.find((f) => x >= f.b[0] && x <= f.b[3] && z >= f.b[2] && z <= f.b[5]);
    line += chair ? 'C' : hit ? (/Carpet/.test(hit.m) ? ':' : '.') : ' ';
  }
  console.log(line);
}
