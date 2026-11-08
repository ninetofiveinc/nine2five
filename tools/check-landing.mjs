// Drive the Nova Agent landing page: load it, scroll through all three sections, and shoot each
// one. Fails on any console error, a dead canvas, or a robot that never moves with the scroll.
import { chromium } from 'playwright';

const base = process.argv[2] ?? 'http://localhost:5174/landing/';
const shots = process.argv[3] ?? null;

const browser = await chromium.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const problems = [];
const watch = (p) => {
  p.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
  p.on('console', (m) => { if (m.type() === 'error') problems.push(`console: ${m.text()}`); });
  p.on('requestfailed', (r) => problems.push(`failed: ${r.url()} ${r.failure()?.errorText}`));
};
let page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
watch(page);

// 'load' rather than networkidle: the hero's office frame starts fetching the whole floor on the
// page's load event, so the network is never idle for a while after it.
await page.goto(base, { waitUntil: 'load', timeout: 90000 });
await page.waitForFunction(() => window.__agentReady === true, null, { timeout: 90000 })
  .catch(() => problems.push('the agent character never finished loading'));
await page.waitForTimeout(1500);   // env map and the first frames

// 0. the hero's backdrop: the app itself, framed on the desk block. It loads on the page's own load
// event and only shows once the office is built, so this waits for the state rather than the frame.
const lit = await page.waitForFunction(() => window.novaDebug?.().officeLit > .95, null, { timeout: 240000 })
  .then(() => true).catch(() => false);
if (!lit) problems.push(`the office never came up behind the hero (${JSON.stringify(await page.evaluate(() => window.novaDebug?.()))})`);
const walking = await page.evaluate(() => {
  const w = document.getElementById('officeframe').contentWindow;
  const shown = [...w.document.querySelectorAll('body > *:not(canvas)')]
    .filter((n) => w.getComputedStyle(n).display !== 'none').map((n) => n.className || n.tagName);
  return { agents: w.__agents?.length ?? 0, canvas: !!w.document.querySelector('canvas'), shown };
});
if (walking.agents < 10) problems.push(`the office frame has ${walking.agents} agents in it`);
if (!walking.canvas) problems.push('the office frame never made a canvas');
if (walking.shown.length) problems.push(`app chrome is showing through the hero: ${walking.shown.join(', ')}`);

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
  walkers: document.querySelectorAll('#planStage .walker').length,
  solids: document.querySelectorAll('#cycle .iso').length,
  moving: document.querySelectorAll('#cycle animateTransform, #cycle animate').length,
  icons: [...document.querySelectorAll('.loopicon')].map((n) => n.querySelectorAll('svg .iso').length),
  ledger: document.querySelectorAll('#loop .ledger dl > div').length,
  tones: document.querySelectorAll('#tones li i').length,
  atlas: document.querySelectorAll('#atlasfig .iso').length,
  foot: document.querySelectorAll('.foot li').length,
  cast: document.querySelectorAll('#deck .hcard').length,
  facts: document.getElementById('factGrid')?.textContent,
}));
if (built.walkers !== 10) problems.push(`floor has ${built.walkers} agents on it, expected 10`);
// The figures are drawn solid by solid from the projection, so a broken builder shows up as a
// collapsed count rather than an error.
if (built.solids < 20) problems.push(`the loop figure built ${built.solids} solids`);
if (built.moving < 10) problems.push(`the loop figure has ${built.moving} animations on it`);
if (built.icons.length !== 3 || built.icons.some((n) => n < 2)) problems.push(`step icons built ${built.icons.join('/')} solids`);
if (built.ledger !== 7) problems.push(`the loop ledger has ${built.ledger} rows, expected 7`);
if (built.cast !== 12) problems.push(`cast deck has ${built.cast} cards, expected 12`);
if (built.tones !== 6) problems.push(`the skin strip has ${built.tones} swatches, expected 6`);
if (built.atlas < 10) problems.push(`the atlas figure built ${built.atlas} solids`);
if (built.foot < 15) problems.push(`the footer has ${built.foot} rows in it`);

// Every image here is a 2D game asset or the logo; a 404 would leave silent gaps rather than an
// error. The brand marks are in the list because the standalone build inlines them as base64 and
// the served page does not - two paths, and only one of them is exercised per run.
const broken = await page.evaluate(() =>
  [...document.querySelectorAll('#deck img, #planStage img, .atlas img, .brand img, .foot__mark img')]
    .filter((i) => i.complete && i.naturalWidth === 0).length);
if (broken) problems.push(`${broken} images failed to load`);
const marks = await page.evaluate(() => document.querySelectorAll('.brand img, .foot__mark img').length);
if (marks !== 2) problems.push(`found ${marks} brand marks, expected 2`);

for (const name of ['floor', 'loop', 'cast']) {
  await page.evaluate((id) => document.getElementById(id).scrollIntoView({ behavior: 'instant', block: 'center' }), name);
  // Poll for the label rather than waiting a fixed moment for it: the rail is driven by an
  // observer, and under software rendering its callback can land several frames late.
  const want = name[0].toUpperCase() + name.slice(1);
  let got = null;
  for (let waited = 0; waited < 8000 && got !== want; waited += 250) {
    await page.waitForTimeout(250);
    got = await page.textContent('#railname');
  }
  if (got !== want) problems.push(`rail did not follow into ${name} (reads ${got})`);

  // The agents have to actually cross the floor, not just be placed on it. Sampled over a long
  // window: they pause at a desk for several seconds, and software rendering here runs at single
  // figure frame rates, so a short sample catches everyone mid-rest.
  if (name === 'floor') {
    const where = () => page.evaluate(() => [...document.querySelectorAll('.walker')].map((w) => w.style.left + w.style.top));
    const start = await where();
    const stirred = new Set();
    for (let waited = 0; waited < 14000 && stirred.size < 5; waited += 1000) {
      await page.waitForTimeout(1000);
      (await where()).forEach((v, i) => { if (v !== start[i]) stirred.add(i); });
    }
    const floor = await page.evaluate(() => window.floorDebug());
    if (stirred.size < 5) {
      problems.push(`only ${stirred.size} of ${start.length} agents crossed the floor (${JSON.stringify(floor)})`);
    }
    if (floor.unreachable) problems.push(`${floor.unreachable} routes came back unreachable`);
  }
  if (shots) await page.screenshot({ path: `${shots}/landing-${name}.png` });
}

await page.evaluate(() => scrollTo({ top: 3 * innerHeight, behavior: 'instant' }));
await settle(3);

// 6. the review arrows swap the copy
const before = await page.textContent('#rname');
await page.click('#next');
// The name swaps behind a fade, so poll for it rather than sampling once: on a slow frame the
// swap lands late and a single sample catches the name it is leaving.
let after = before;
for (let waited = 0; waited < 6000 && after === before; waited += 200) {
  await page.waitForTimeout(200);
  after = await page.textContent('#rname');
}
if (before === after) problems.push(`review arrow did not advance (${before})`);

// 7. phone layout drops the desktop-only furniture
await page.setViewportSize({ width: 390, height: 844 });
await page.waitForTimeout(600);
const hidden = await page.evaluate(() => ['.rail', '.features', '.menu', '.ghostq', '#office']
  .filter((s) => getComputedStyle(document.querySelector(s)).display !== 'none'));
if (hidden.length) problems.push(`still visible on a phone: ${hidden.join(', ')}`);
if (shots) await page.screenshot({ path: `${shots}/landing-phone.png` });

// 8. reduced motion: the figures are built with no SMIL in them at all, which has to leave the
// solids standing rather than a blank frame. A fresh tab rather than a reload of this one: the page
// that has just been driven through every section is still running the robot's WebGL context and
// the hero's office frame, and navigating it again can take minutes to reach 'load'.
await page.close();
page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
watch(page);
await page.emulateMedia({ reducedMotion: 'reduce' });
await page.goto(base, { waitUntil: 'load', timeout: 90000 });
await page.waitForTimeout(1500);
const still = await page.evaluate(() => ({
  solids: document.querySelectorAll('#cycle .iso').length,
  anims: document.querySelectorAll('#cycle animate, #cycle animateTransform, .loopicon animate').length,
  icons: document.querySelectorAll('.loopicon svg .iso').length,
}));
if (still.solids < 20 || still.icons < 8) problems.push(`reduced motion lost the figures (${JSON.stringify(still)})`);
if (still.anims) problems.push(`reduced motion still emitted ${still.anims} animations`);

console.log(JSON.stringify({
  typed: typed2.slice(0, 44), rail: seen.join(' / '), review: `${before} -> ${after}`,
  floor: `${built.walkers} agents, grid ${built.facts}`, cast: built.cast,
  figures: `${built.solids} solids, ${built.moving} animations, icons ${built.icons.join('/')}`, problems,
}, null, 1));
await browser.close();
process.exit(problems.length ? 1 : 0);
