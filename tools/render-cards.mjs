// Render every character in the app to a 1920x1080 PNG on plain white.
// usage: node tools/render-cards.mjs [skinHex] [turnRadians]
import { chromium } from 'playwright';
import { readdirSync, mkdirSync } from 'node:fs';

const ROOT = 'C:/Users/Galih Putra/marketmining';
const [skin = 'ecc7a6', turn = '0.35'] = process.argv.slice(2);
const OUT = `${ROOT}/characters`;
mkdirSync(OUT, { recursive: true });

const models = ['chars', 'candidates'].flatMap((dir) =>
  readdirSync(`${ROOT}/public/${dir}`).filter((f) => f.endsWith('.gltf')).map((f) => `${dir}/${f.replace('.gltf', '')}`));

const browser = await chromium.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
page.on('pageerror', (e) => console.log('pageerror:', e.message));

for (const model of models) {
  const name = model.split('/')[1];
  await page.goto(`http://localhost:5174/render.html?model=${model}&skin=${skin}&turn=${turn}`);
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 60000 });
  await page.waitForTimeout(120);
  await page.screenshot({ path: `${OUT}/${name}.png` });
  console.log('rendered', name);
}

await browser.close();
console.log(`\n${models.length} images in ${OUT}`);
