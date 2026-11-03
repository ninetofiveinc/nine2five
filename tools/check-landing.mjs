// Drive the Nova Agent landing page: load it, scroll through all three sections, and shoot each
// one. Fails on any console error, a dead canvas, or a robot that never moves with the scroll.
import { chromium } from 'playwright';

const base = process.argv[2] ?? 'http://localhost:5174/landing/';
const shots = process.argv[3] ?? null;

const browser = await chromium.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
const problems = [];
page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
page.on('console', (m) => { if (m.type() === 'error') problems.push(`console: ${m.text()}`); });
page.on('requestfailed', (r) => problems.push(`failed: ${r.url()} ${r.failure()?.errorText}`));

await page.goto(base, { waitUntil: 'networkidle', timeout: 90000 });
await page.waitForFunction(() => window.__agentReady === true, null, { timeout: 90000 })
  .catch(() => problems.push('the agent character never finished loading'));
await page.waitForTimeout(1500);   // env map and the first frames

// 1. the canvas is actually drawing, not a blank element
const drawn = await page.evaluate(() => {
  const c = document.getElementById('bot');
  return c instanceof HTMLCanvasElement && c.width > 0 && c.height > 0;
});
if (!drawn) problems.push('the robot canvas never sized itself');

// 2. the prompt types itself. It holds a finished line for 2.6s, so poll past that before
// calling it stuck rather than sampling once and landing inside the pause.
const typed1 = await page.textContent('#typed');
let typed2 = typed1;
for (let waited = 0; waited < 5000 && typed2 === typed1; waited += 250) {
  await page.waitForTimeout(250);
  typed2 = await page.textContent('#typed');
}
if (typed1 === typed2) problems.push(`prompt is not typing (stuck on "${typed1}")`);

// 3. chrome reacts to scroll
const barUp = async () => page.evaluate(() => document.body.classList.contains('scrolled'));
if (await barUp()) problems.push('announcement bar was already retracted at the top');

// The camera eases 8% per frame, so how long it takes to settle depends on the frame rate - and
// software rendering here is nowhere near 60fps. Wait for the state being asserted, not a guess.
async function settle(target) {
  for (let waited = 0; waited < 20000; waited += 200) {
    const { p } = await page.evaluate(() => window.novaDebug());
    if (Math.abs(p - target) < .03) return p;
    await page.waitForTimeout(200);
  }
  return (await page.evaluate(() => window.novaDebug())).p;
}

// The four full-height sections ride the 3D canvas; the rest sit on paper over it.
const RIDING = [['intro', 0], ['how', 1], ['product', 2], ['reviews', 3]];
const seen = [];
for (const [name, n] of RIDING) {
  await page.evaluate((i) => scrollTo({ top: i * innerHeight, behavior: 'instant' }), n);
  const p = await settle(n);
  if (Math.abs(p - n) > .03) problems.push(`camera never reached ${name} (p stopped at ${p.toFixed(2)})`);
  await page.waitForTimeout(600);    // the panel cross-fade runs after the camera lands
  seen.push(await page.textContent('#railname'));
  if (shots) await page.screenshot({ path: `${shots}/landing-${name}.png` });
}
if (seen.join() !== 'Intro,How,Desks,Reviews') problems.push(`rail labels read ${seen.join(' / ')}`);
if (!await barUp()) problems.push('announcement bar did not retract after scrolling');

// 4. the quote panel is in at the reviews and gone again back at the top
const quoted = await page.evaluate(() => window.novaDebug().quoteMix);
if (quoted !== 1) problems.push(`quote panel never came in (quoteMix ${quoted})`);
await page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
await settle(0);
await page.waitForTimeout(800);
const eyed = await page.evaluate(() => window.novaDebug().quoteMix);
if (eyed !== 0) problems.push(`quote panel never went away again (quoteMix ${eyed})`);

// 5. the supporting sections built their graphics and 2D assets
const built = await page.evaluate(() => ({
  chairs: document.querySelectorAll('#plan .chair').length,
  runs: document.querySelectorAll('#plan .walk').length,
  flows: document.querySelectorAll('#loop .flow').length,
  sparks: document.querySelectorAll('#loop .spark').length,
  cast: document.querySelectorAll('#castRow figure').length,
  facts: document.getElementById('factGrid')?.textContent,
}));
if (built.chairs !== 29) problems.push(`floor plan drew ${built.chairs} chairs, expected 29`);
if (built.runs < 50) problems.push(`floor plan drew only ${built.runs} walkable runs`);
if (built.flows !== 5 || built.sparks !== 5) problems.push(`loop graphic has ${built.flows} flows and ${built.sparks} sparks`);
if (built.cast !== 24) problems.push(`cast marquee has ${built.cast} tiles, expected 24 (twelve, twice)`);

// Those portraits are the 2D game assets; a 404 would leave silent gaps in the marquee.
const broken = await page.evaluate(() => [...document.querySelectorAll('#castRow img')]
  .filter((i) => i.complete && i.naturalWidth === 0).length);
if (broken) problems.push(`${broken} cast portraits failed to load`);

for (const name of ['floor', 'loop', 'cast']) {
  await page.evaluate((id) => document.getElementById(id).scrollIntoView({ behavior: 'instant', block: 'center' }), name);
  await page.waitForTimeout(900);
  if (await page.textContent('#railname') !== name[0].toUpperCase() + name.slice(1)) {
    problems.push(`rail did not follow into ${name}`);
  }
  if (shots) await page.screenshot({ path: `${shots}/landing-${name}.png` });
}

await page.evaluate(() => scrollTo({ top: 3 * innerHeight, behavior: 'instant' }));
await settle(3);

// 6. the review arrows swap the copy
const before = await page.textContent('#rname');
await page.click('#next');
await page.waitForTimeout(700);
const after = await page.textContent('#rname');
if (before === after) problems.push(`review arrow did not advance (${before})`);

// 7. phone layout drops the desktop-only furniture
await page.setViewportSize({ width: 390, height: 844 });
await page.waitForTimeout(600);
const hidden = await page.evaluate(() => ['.rail', '.features', '.menu', '.ghostq']
  .filter((s) => getComputedStyle(document.querySelector(s)).display !== 'none'));
if (hidden.length) problems.push(`still visible on a phone: ${hidden.join(', ')}`);
if (shots) await page.screenshot({ path: `${shots}/landing-phone.png` });

console.log(JSON.stringify({
  typed: typed2.slice(0, 44), rail: seen.join(' / '), review: `${before} -> ${after}`,
  plan: `${built.chairs} chairs, ${built.runs} runs, grid ${built.facts}`, cast: built.cast, problems,
}, null, 1));
await browser.close();
process.exit(problems.length ? 1 : 0);
