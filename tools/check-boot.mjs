// The office is tens of megabytes of models, so a loading screen is load-bearing: without it the
// first seconds are a black canvas. This checks that it shows, that its bar actually moves, and
// that it gets out of the way once the floor is ready.
import { chromium } from 'playwright';

const browser = await chromium.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const problems = [];
page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));

page.goto('http://localhost:5174/?guest=1').catch(() => {});
await page.waitForSelector('#boot', { state: 'visible', timeout: 20000 })
  .catch(() => problems.push('loading screen never appeared'));

const bar = () => page.evaluate(() => parseFloat(document.getElementById('bootBar').style.width) || 0);
const first = await bar();
await page.waitForTimeout(1200);
const second = await bar();
if (!(second > first)) problems.push(`progress bar did not move (${first}% -> ${second}%)`);

const shot = process.argv[2];
if (shot) await page.screenshot({ path: shot });

await page.waitForFunction(() => window.__ready === true, null, { timeout: 90000 });
await page.waitForTimeout(900);   // the fade out
if (!await page.evaluate(() => document.getElementById('boot').hidden)) {
  problems.push('loading screen still in the DOM after the floor was ready');
}

console.log(JSON.stringify({ bar: `${first}% -> ${second}%`, problems }, null, 1));
await browser.close();
process.exit(problems.length ? 1 : 0);
