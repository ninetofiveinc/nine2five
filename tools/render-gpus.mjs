// Render the three graphics cards to transparent PNGs, for the statistics sheet.
//
// The same buildCard() the office mounts on a desk, photographed once rather than run live in a
// second WebGL context behind a modal - the sheet is a page of numbers, and three more canvases
// competing with the floor for the GPU is a lot to pay for an illustration.
//
//   npm run dev        (these load through the dev server, like render-cards.mjs)
//   node tools/render-gpus.mjs
import { chromium } from 'playwright';
import { mkdirSync, rmSync } from 'node:fs';
import { CARDS } from '../src/mining.js';

const ROOT = 'C:/Users/Galih Putra/marketmining';
const OUT = `${ROOT}/public/gpu`;
rmSync(OUT, { recursive: true, force: true });   // a renamed card should not leave its old file
mkdirSync(OUT, { recursive: true });

// Named from the card table, so the file the sheet asks for is the card that exists. Typing the
// ids here once produced public/gpu/arbiter16pro.png for a card called arbiter16.
const [width, height] = [900, 560];

const browser = await chromium.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
page.on('pageerror', (e) => console.log('pageerror:', e.message));

for (const [i, card] of CARDS.entries()) {
  await page.goto(`http://localhost:5174/render.html?gpu=${i}&turn=0.62&bg=0`);
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 60000 });
  await page.waitForTimeout(140);
  await page.screenshot({ path: `${OUT}/${card.id}.png`, omitBackground: true });
  console.log('rendered', card.id, '-', card.name);
}

await browser.close();
console.log(`\n${CARDS.length} cards at ${width}x${height} in ${OUT}`);
