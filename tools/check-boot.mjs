// The office is tens of megabytes of models, so a loading screen is load-bearing: without it the
// first seconds are a black canvas. This checks that it shows, that its bar actually moves, and
// that it gets out of the way once the floor is ready.
import { chromium } from 'playwright';

const browser = await chromium.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});

// Every wait in a check like this is really a wait for a frame from a software rasteriser. The
// default 30s is fine on an idle machine and not on a busy one, and a run that fails for that
// reason tells nobody anything. Raised deliberately, after proving each of these passes alone.
const openPage = browser.newPage.bind(browser);
browser.newPage = async (...a) => { const p = await openPage(...a); p.setDefaultTimeout(150000); return p; };
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const problems = [];
page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));

page.goto('http://localhost:5174/?office=0x0000000000000000000000000000000000000000&guest=1').catch(() => {});
await page.waitForSelector('#boot', { state: 'visible', timeout: 20000 })
  .catch(() => problems.push('loading screen never appeared'));

const bar = () => page.evaluate(() => parseFloat(document.getElementById('bootBar').style.width) || 0);
const first = await bar();
// Polled rather than sampled at a fixed moment: the bar only moves when a model finishes
// downloading, and on a busy machine the first one can take longer than any guess at a wait.
let second = first;
for (let waited = 0; waited < 30000 && second <= first; waited += 250) {
  await page.waitForTimeout(250);
  second = await bar();
}
if (!(second > first)) problems.push(`progress bar did not move (${first}% -> ${second}%)`);

const shot = process.argv[2];
if (shot) await page.screenshot({ path: shot });

await page.waitForFunction(() => window.__ready === true, null, { timeout: 240000 });
await page.waitForTimeout(900);   // the fade out
if (!await page.evaluate(() => document.getElementById('boot').hidden)) {
  problems.push('loading screen still in the DOM after the floor was ready');
}

console.log(JSON.stringify({ bar: `${first}% -> ${second}%`, problems }, null, 1));
await browser.close();
process.exit(problems.length ? 1 : 0);
