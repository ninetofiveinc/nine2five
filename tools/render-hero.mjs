// Shoot the office as a still for the landing page's hero on a phone.
//
// On a desktop the hero's backdrop is the office itself, running, in a frame. A phone never got it:
// the frame is the whole app - tens of megabytes of models and a second WebGL context - so it was
// switched off below 860px, and a visitor on a phone saw paper where the product should have been.
// This is the same floor in the same framing, photographed once, so a phone gets the picture for
// the price of one JPEG.
//
//   npm run dev   (in another terminal)
//   node tools/render-hero.mjs
import { chromium } from 'playwright';

const OUT = 'public/hero-office.jpg';
// Portrait, a phone's shape, at a density that stays sharp on a 3x screen once the page's own
// cover-scaling has had its say.
const VIEW = { width: 430, height: 932 };
const SCALE = 2.5;
// The desktop frame is centred on the desk block at r=6. A phone is a third as wide, so it is backed
// off until the block, its neighbours and the people in them all fit across.
const QUERY = 'bare=1&people=18&pool=6&cx=-1&cz=-3&r=19&t=14';

const browser = await chromium.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const page = await browser.newPage({ viewport: VIEW, deviceScaleFactor: SCALE });
page.on('pageerror', (e) => console.log('pageerror:', e.message));
await page.goto(`http://localhost:5174/?${QUERY}`);
await page.waitForFunction(() => window.__ready === true, null, { timeout: 240000 });
// Let the agents take their chairs and the shadows settle before the shutter.
await page.waitForTimeout(2500);
await page.screenshot({ path: OUT, type: 'jpeg', quality: 80 });
await browser.close();
console.log('saved', OUT);
