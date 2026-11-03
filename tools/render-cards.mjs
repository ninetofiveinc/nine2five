// Render every character in the app to a PNG.
// usage: node tools/render-cards.mjs [skinHex] [turnRadians] [WxH] [--cutout]
//   --cutout drops the white backdrop and writes a transparent portrait-shaped card, which is what
//   the landing page's character cards and floor agents use.
import { chromium } from 'playwright';
import { readdirSync, mkdirSync } from 'node:fs';

const ROOT = 'C:/Users/Galih Putra/marketmining';
const args = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const cutout = process.argv.includes('--cutout');
const [skin = 'ecc7a6', turn = '0.35', size = cutout ? '900x1200' : '1920x1080'] = args;
const [width, height] = size.split('x').map(Number);
const OUT = `${ROOT}/public/characters`;
mkdirSync(OUT, { recursive: true });

const models = ['chars', 'candidates'].flatMap((dir) =>
  readdirSync(`${ROOT}/public/${dir}`).filter((f) => f.endsWith('.gltf')).map((f) => `${dir}/${f.replace('.gltf', '')}`));

const browser = await chromium.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
page.on('pageerror', (e) => console.log('pageerror:', e.message));

for (const model of models) {
  const name = model.split('/')[1];
  await page.goto(`http://localhost:5174/render.html?model=${model}&skin=${skin}&turn=${turn}${cutout ? '&bg=0' : ''}`);
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 60000 });
  await page.waitForTimeout(120);
  await page.screenshot({ path: `${OUT}/${name}.png`, omitBackground: cutout });
  console.log('rendered', name);
}

await browser.close();
console.log(`\n${models.length} images at ${width}x${height} in ${OUT}`);
