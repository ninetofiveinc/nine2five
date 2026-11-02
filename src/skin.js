// Skin colour. Both character sets paint skin with one untextured material named "Skin", covering the
// head, neck, hands and lower legs, so recolouring is a single value change.
//
// Clones made by SkeletonUtils share their materials, so every agent takes its own copy of that
// material first. After that the world model and the profile preview share one material each, and a
// colour change shows up in both at once.
import * as THREE from 'three';

// A cream-to-brown range. The first entry keeps whatever the model shipped with.
export const SKIN_TONES = [
  { name: 'Cream', hex: 0xf6e3ca },
  { name: 'Light', hex: 0xecc7a6 },
  { name: 'Tan', hex: 0xd7a172 },
  { name: 'Bronze', hex: 0xb87c4c },
  { name: 'Brown', hex: 0x8d5a33 },
  { name: 'Deep brown', hex: 0x5f3a20 },
  { name: 'Default', hex: null },
];

// Spread the range across the office so the crowd is not one flat colour. Seeded, so it never shuffles.
export const toneForSeed = (seed) => {
  const tones = SKIN_TONES.filter((t) => t.hex !== null);
  let a = (seed * 0x9e3779b1) >>> 0;
  a ^= a >>> 15; a = Math.imul(a, 0x2c1b3c6d); a ^= a >>> 12;
  return tones[(a >>> 0) % tones.length].hex;
};

// "Face" is the eye marking on the chibi cast, shipped near-white so it reads against their almost
// black default skin. On a light skin tone white eyes disappear, so the eyes flip by contrast.
const TINTED = ['Skin', 'Face'];
const EYE_DARK = 0x33261d;
const luminance = (hex) => (0.2126 * ((hex >> 16) & 255) + 0.7152 * ((hex >> 8) & 255) + 0.0722 * (hex & 255)) / 255;

const originals = new WeakMap();   // owned material -> its colour as the artist shipped it
const owned = new WeakSet();
const _c = new THREE.Color();

const eachTinted = (root, fn) => root.traverse((o) => {
  if (!o.isMesh || !o.material) return;
  const list = Array.isArray(o.material) ? o.material : [o.material];
  list.forEach((m, i) => { if (TINTED.includes(m?.name)) fn(m, i, o); });
});

// Give this character its own copies of the tinted materials. Safe to call more than once.
export function ownSkin(root) {
  eachTinted(root, (m, i, mesh) => {
    if (owned.has(m)) return;
    const copy = m.clone();
    owned.add(copy);
    originals.set(copy, m.color.clone());
    if (Array.isArray(mesh.material)) mesh.material[i] = copy; else mesh.material = copy;
  });
}

// hex === null restores whatever the model shipped with.
export function setSkin(root, hex) {
  ownSkin(root);
  const plain = hex === null || hex === undefined;
  const darkEyes = !plain && luminance(hex) > 0.45;
  eachTinted(root, (m) => {
    const base = originals.get(m) ?? m.color;
    if (m.name === 'Skin') m.color.copy(plain ? base : _c.setHex(hex));
    else m.color.copy(plain ? base : (darkEyes ? _c.setHex(EYE_DARK) : base));
  });
}
