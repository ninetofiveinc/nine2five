// Lift the Nine2Five logo off the flat sheet it was delivered on and cut it into the assets the
// app and the landing page each need.
//
// The source is a JPEG on cream, so the background is keyed out by distance from the corner colour
// and the edge pixels are un-premultiplied back off it - without that every antialiased edge keeps
// a cream halo and the mark reads as a sticker wherever it is placed. The two inks are then snapped
// to flat values: a JPEG's "flat" black is thousands of nearly-equal bytes that PNG cannot compress,
// and leaving it alone made a 248 kB file out of a two-colour shape. Every edge still looks smooth,
// because all the antialiasing now lives in the alpha channel.
//
// Run: node tools/make-mark.mjs <source.jpg>
import { chromium } from 'playwright';
import { readFile, writeFile } from 'node:fs/promises';

const src = process.argv[2];
if (!src) throw new Error('usage: node tools/make-mark.mjs <source.jpg>');

// what                  ink         widest side   where it is used
const WANT = [
  ['public/mark.png', [26, 26, 26], 420, 'glyph'], // app header, gate, favicon
  ['public/logo.png', [26, 26, 26], 420, 'lockup'], // app boot screen
  ['landing/mark.png', [26, 26, 26], 108, 'glyph'], // landing nav, on paper
  ['landing/mark-light.png', [236, 228, 214], 108, 'glyph'], // landing footer, on the dark band
];

const data = await readFile(src);
const href = `data:image/jpeg;base64,${data.toString('base64')}`;

const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
const page = await browser.newPage();
await page.setContent('<body style="margin:0">');

const cut = await page.evaluate(async ({ href, want }) => {
  const img = new Image();
  img.src = href;
  await img.decode();

  const read = document.createElement('canvas');
  read.width = img.width;
  read.height = img.height;
  const rc = read.getContext('2d', { willReadFrequently: true });
  rc.drawImage(img, 0, 0);
  const src = rc.getImageData(0, 0, read.width, read.height);

  // The corner is background by definition, and the whole sheet is one flat colour.
  const bg = [src.data[0], src.data[1], src.data[2]];
  const FULL = 60; // distance at which a pixel counts as entirely foreground
  const W = read.width;
  const H = read.height;

  // One pass for the shape: alpha, which ink each pixel belongs to, and where the ink sits.
  const alpha = new Float32Array(W * H);
  const isOrange = new Uint8Array(W * H);
  const rowHas = new Array(H).fill(false);
  let minX = W;
  let maxX = 0;
  for (let p = 0; p < W * H; p++) {
    const i = p * 4;
    const a = Math.min(1, Math.hypot(src.data[i] - bg[0], src.data[i + 1] - bg[1], src.data[i + 2] - bg[2]) / FULL);
    alpha[p] = a;
    if (a > 0.004) {
      // Un-premultiply before classifying, or thin edges read as washed-out orange.
      const r = (src.data[i] - bg[0] * (1 - a)) / a;
      const b = (src.data[i + 2] - bg[2] * (1 - a)) / a;
      isOrange[p] = r > 120 && r - b > 60 ? 1 : 0;
    }
    if (a > 0.5) {
      const x = p % W;
      rowHas[(p / W) | 0] = true;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
    }
  }

  // The glyph and the wordmark are separated by rows with no ink in them at all.
  const bands = [];
  let start = -1;
  for (let y = 0; y <= H; y++) {
    if (rowHas[y] && start < 0) start = y;
    if ((!rowHas[y] || y === H) && start >= 0) {
      if (y - start > H * 0.02) bands.push([start, y]);
      start = -1;
    }
  }
  const colsOf = (y0, y1) => {
    let lo = W;
    let hi = 0;
    for (let y = y0; y < y1; y++) {
      for (let x = 0; x < W; x++) {
        if (alpha[y * W + x] > 0.5) {
          if (x < lo) lo = x;
          if (x > hi) hi = x;
        }
      }
    }
    return [lo, hi];
  };

  const PAD = 6;
  const [gy0, gy1] = bands[0];
  const [gx0, gx1] = colsOf(gy0, gy1);
  const BOX = {
    glyph: [gx0 - PAD, gy0 - PAD, gx1 - gx0 + PAD * 2, gy1 - gy0 + PAD * 2],
    lockup: [minX - PAD, gy0 - PAD, maxX - minX + PAD * 2, bands[bands.length - 1][1] - gy0 + PAD * 2],
  };

  // Paint the shape in one ink, crop it, and scale it down to what a screen can actually use.
  const ORANGE = [255, 90, 43];
  const paint = ([x0, y0, w, h], ink, max) => {
    const flat = document.createElement('canvas');
    flat.width = w;
    flat.height = h;
    const fc = flat.getContext('2d');
    const out = fc.createImageData(w, h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const p = (y0 + y) * W + (x0 + x);
        const o = (y * w + x) * 4;
        const col = isOrange[p] ? ORANGE : ink;
        [out.data[o], out.data[o + 1], out.data[o + 2]] = col;
        out.data[o + 3] = Math.round(alpha[p] * 255);
      }
    }
    fc.putImageData(out, 0, 0);

    const k = Math.min(1, max / Math.max(w, h));
    const o = document.createElement('canvas');
    o.width = Math.round(w * k);
    o.height = Math.round(h * k);
    const g = o.getContext('2d');
    g.imageSmoothingQuality = 'high';
    g.drawImage(flat, 0, 0, o.width, o.height);
    return { url: o.toDataURL('image/png'), size: [o.width, o.height] };
  };

  return want.map(([name, ink, max, box]) => ({ name, ...paint(BOX[box], ink, max) }));
}, { href, want: WANT });

await browser.close();

const lines = [];
for (const { name, url, size } of cut) {
  const buf = Buffer.from(url.split(',')[1], 'base64');
  await writeFile(name, buf);
  lines.push(`${name}  ${size.join('x')}  ${(buf.length / 1024).toFixed(1)} kB`);
}
console.log(lines.join('\n'));
