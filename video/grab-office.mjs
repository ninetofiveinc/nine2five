// Photograph the real office for the fun cut, instead of drawing a fake one.
//
//   npm run dev                 # the app has to be up; this shoots the running thing
//   node video/grab-office.mjs
//
// Writes video/out/art/office<N>.png. Three shots a few seconds apart, because the agents walk
// between them and one of the three usually has somebody mid-floor rather than all of them sat
// down. Pick the best one in fun-script.json.
//
// Same flags as tools/shot.mjs: software GL, because there is no real GPU in a headless Chrome here.
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { OUT } from './timeline.mjs';

const dir = join(OUT, 'art');
mkdirSync(dir, { recursive: true });

const browser = await chromium.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
page.on('pageerror', (e) => console.log('pageerror:', e.message));

// guest=1 skips the wallet gate; the floor is public, so there is nothing to sign in for.
// The navigation promise is dropped rather than awaited, exactly as check-boot.mjs drops it: with
// this many model requests in flight neither `load` nor `domcontentloaded` resolves on a timescale
// worth waiting on. __ready is the app's own signal that the floor is built, and it is the only
// one that means anything here. Tens of megabytes through a software rasteriser, so: slow.
page.goto('http://localhost:5174/?guest=1').catch(() => {});
await page.waitForFunction(() => window.__ready === true, null, { timeout: 300000 });
await page.waitForTimeout(4000);   // let the agents leave their spawn and find chairs

for (let i = 0; i < 3; i++) {
  const path = join(dir, `office${i}.png`);
  await page.screenshot({ path });
  console.log(path);
  await page.waitForTimeout(4500);
}

await browser.close();
