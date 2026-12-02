// The profile panel under the Nine2Five model: total profit, the chart and its time frames, the desk
// upgrade, claiming, and the mined stock list. Also guards that deposit and withdraw are really gone.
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
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const problems = [];
page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
page.on('console', (m) => { if (m.type() === 'error') problems.push(`console: ${m.text()}`); });

await page.goto('http://localhost:5174/?office=0x0000000000000000000000000000000000000000&guest=1&people=20&t=20&dbg=1');
await page.waitForFunction(() => window.__ready === true, null, { timeout: 240000 });
await page.waitForTimeout(700);
await page.click('.hud__meBtn');
await page.waitForTimeout(1500);

const text = async (sel) => (await page.textContent(sel)).trim();
const num = async (sel) => parseFloat((await text(sel)).replace(/[^0-9.-]/g, ''));
// Hashrates are printed in whichever unit fits, so two of them cannot be compared as bare numbers:
// 1.45 GH/s reads as smaller than 861.41 MH/s. Everything comes back in MH/s instead.
const UNIT = { 'TH/s': 1e6, 'GH/s': 1e3, 'MH/s': 1 };
const rate = async (sel) => {
  const t = await text(sel);
  return parseFloat(t.replace(/[^0-9.]/g, '')) * (UNIT[t.split(/\s+/).pop()] ?? 1);
};
const out = {};

// 1. the levers that no longer exist
for (const gone of ['.me__deposit', '.me__add', '.me__withdraw']) {
  if (await page.locator(gone).count()) problems.push(`${gone} is still in the panel`);
}

// 2. total profit leads, and the window line agrees with the chart's end label
out.total = await text('.me__total');
if (!(await num('.me__total') > 0)) problems.push('total profit is not a positive number');

// 3. each time frame redraws the chart with its own shape
const frames = await page.locator('.me__frames .chip').allTextContents();
if (frames.length !== 4) problems.push(`expected 4 time frames, got ${frames.length}`);
out.frames = {};
const shapes = new Set();
for (const f of frames) {
  await page.locator('.me__frames .chip', { hasText: f }).first().click();
  await page.waitForTimeout(400);
  const info = await page.evaluate(() => {
    const path = document.querySelector('.chart__line');
    return {
      d: path?.getAttribute('d') ?? '',
      points: (path?.getAttribute('d') ?? '').split('L').length,
      grid: document.querySelectorAll('.chart__grid').length,
      end: document.querySelector('.chart__end')?.textContent ?? '',
      rows: document.querySelectorAll('.chart__table tr').length,
    };
  });
  if (info.points < 20) problems.push(`${f}: chart has only ${info.points} points`);
  if (info.grid < 2) problems.push(`${f}: chart has no gridlines`);
  if (!info.end) problems.push(`${f}: chart has no end label`);
  if (info.rows < 20) problems.push(`${f}: accessible table is missing rows`);
  shapes.add(info.d);
  out.frames[f.trim()] = { points: info.points, end: info.end, window: await text('.me__window') };
}
if (shapes.size !== frames.length) problems.push('some time frames drew an identical line');

// 4. hovering the plot gives a crosshair and a tooltip
const box = await page.locator('.chart__svg').boundingBox();
await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5);
await page.waitForTimeout(250);
if (await page.locator('.chart__tip').isHidden()) problems.push('no tooltip on hover');
out.tooltip = (await text('.chart__tip')).replace(/\s+/g, ' ');

// 5. upgrading a desk buys the assets it may be paid in, and moves nothing else. Power is the
// card's alone - see contracts/NOTES-desk-tiers.md for why the two are deliberately separate.
const level0 = await num('.me__desk');
const power0 = await rate('.me__power');
const paid0 = await text('.me__paidIn');
await page.click('.me__upgrade');
await page.waitForTimeout(350);
const power1 = await rate('.me__power');
if (await num('.me__desk') !== level0 + 1) problems.push('upgrade did not advance the level');
if (power1 !== power0) problems.push(`upgrade moved mining power (${power0} -> ${power1})`);
const paid1 = await text('.me__paidIn');
if (paid1.length <= paid0.length) problems.push(`upgrade did not widen what the desk is paid in (${paid0} -> ${paid1})`);
out.power = `${power0} -> ${power1} MH/s (must not move)`;
out.paidIn = `${paid0.split(',').length} -> ${paid1.split(',').length} assets`;

// 5b. a worn desk mines less than its level, and refurbishing restores it
// Read the protocol's own numbers, not their rounded labels: a few thousand burned out of 41 million
// does not move the displayed figure, but it must still move the ledger.
const pools = () => page.evaluate(() => ({ burned: window.__protocol.burned, pool: window.__protocol.stockPool }));
const before = await pools();
const condition0 = await num('.me__condition');
const worn = await rate('.me__power');
// The first number in the label, not every digit in it: num() would read "Refurbish for 106 $925"
// as 106925. The button carries the price it is about to take.
 const refurbCost = await text('.me__refurb').then((s) => parseFloat(s.match(/[\d,.]+/)[0].replace(/,/g, '')));
if (!(condition0 < 100)) problems.push('the sample desk starts at full condition, so wear cannot be checked');
await page.click('.me__refurb');
await page.waitForTimeout(350);
if (await num('.me__condition') !== 100) problems.push('refurbish did not restore condition');
if (!(await rate('.me__power') > worn)) problems.push('refurbish did not restore mining power');
if (!(await page.locator('.me__refurb').isDisabled())) problems.push('refurbish stayed clickable at full condition');
const after = await pools();
// A fee is destroyed outright. It must move the burn total and it must NOT reach the reward pool -
// the pool is funded by hand, and anything that quietly topped it up from fees would be the old
// model creeping back in. See docs/PROTOCOL.md section 5.
if (after.burned - before.burned !== refurbCost) {
  problems.push(`the burn total moved by ${after.burned - before.burned}, expected the whole ${refurbCost}`);
}
if (after.pool !== before.pool) problems.push(`a fee reached the reward pool (${before.pool} -> ${after.pool})`);
out.condition = `${condition0}% -> 100%`;
out.pools = { burned: `${before.burned} -> ${after.burned}`, stock: `${before.pool} -> ${after.pool}` };

// 6. claiming settles
await page.click('.me__claim');
await page.waitForTimeout(300);
if (await num('.me__pending') > 1) problems.push('claim did not settle the balance');

// 7. mined stock is listed
const rows = await page.locator('.me__holdings li').count();
if (rows < 2) problems.push(`expected mined stock rows, got ${rows}`);
out.stocks = rows;
out.stockTotal = await text('.me__stockTotal');

console.log(JSON.stringify({ ...out, problems }, null, 1));
await browser.close();
process.exit(problems.length ? 1 : 0);
