// Open the profile card by clicking an agent on screen, then screenshot it.
// usage: node tools/ui-shot.mjs <out.png> [width] [height]
import { chromium } from 'playwright';

const [out = 'shots/ui.png', w = '1440', h = '860', extra = ''] = process.argv.slice(2);
const browser = await chromium.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const page = await browser.newPage({ viewport: { width: +w, height: +h }, hasTouch: +w < 700 });
page.on('pageerror', (e) => console.log('pageerror:', e.message));
page.on('console', (m) => { if (m.type() === 'error') console.log('console:', m.text()); });
await page.goto(`http://localhost:5174/?guest=1&people=20&t=20&cx=-2&cz=-6&r=9&dbg=1&${extra}`);
await page.waitForFunction(() => window.__ready === true, null, { timeout: 90000 });
await page.waitForTimeout(600);

// Find where a seated agent lands on screen and click it.
const spot = await page.evaluate(() => {
  const cam = window.__camera;
  const at = (a) => {
    const v = a.root.position.clone(); v.y += 1.9; v.project(cam);
    return { x: (v.x * 0.5 + 0.5) * innerWidth, y: (-v.y * 0.5 + 0.5) * innerHeight, name: a.profile.name };
  };
  // Whoever sits closest to the middle of the screen is the safest thing to click.
  return window.__agents.filter((a) => a.state === 'sit').map(at)
    .sort((p, q) => Math.hypot(p.x - innerWidth / 2, p.y - innerHeight / 2) - Math.hypot(q.x - innerWidth / 2, q.y - innerHeight / 2))[0];
});
console.log('clicking', spot.name, 'at', Math.round(spot.x), Math.round(spot.y));
await page.mouse.click(spot.x, spot.y);
await page.waitForTimeout(900);
const open = await page.evaluate(() => !document.getElementById('card').hidden);
console.log('card open:', open);
await page.screenshot({ path: out });
await browser.close();
console.log('saved', out);
