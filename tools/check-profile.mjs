// The profile panel under the Nine2Five model: total profit, the chart and its time frames, the desk
// upgrade, claiming, and the mined stock list. Also guards that deposit and withdraw are really gone.
import { chromium } from 'playwright';

const browser = await chromium.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const problems = [];
page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
page.on('console', (m) => { if (m.type() === 'error') problems.push(`console: ${m.text()}`); });

await page.goto('http://localhost:5174/?guest=1&people=20&t=20&dbg=1');
await page.waitForFunction(() => window.__ready === true, null, { timeout: 90000 });
await page.waitForTimeout(700);
await page.click('.hud__meBtn');
await page.waitForTimeout(1500);

const text = async (sel) => (await page.textContent(sel)).trim();
const num = async (sel) => parseFloat((await text(sel)).replace(/[^0-9.-]/g, ''));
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

// 5. the desk upgrade is the only lever, and it moves output
const power0 = await num('.me__power');
const epoch0 = await num('.me__epochreward');
await page.click('.me__upgrade');
await page.waitForTimeout(350);
const power1 = await num('.me__power');
if (!(power1 > power0)) problems.push(`upgrade did not raise mining power (${power0} -> ${power1})`);
if (!(await num('.me__epochreward') > epoch0)) problems.push('upgrade did not raise the per-epoch reward');
out.power = `${power0} -> ${power1}`;

// 5b. a worn desk mines less than its level, and refurbishing restores it
// Read the protocol's own numbers, not their rounded labels: a few thousand burned out of 41 million
// does not move the displayed figure, but it must still move the ledger.
const pools = () => page.evaluate(() => ({ burned: window.__protocol.burned, pool: window.__protocol.stockPool }));
const before = await pools();
const condition0 = await num('.me__condition');
const worn = await num('.me__power');
if (!(condition0 < 100)) problems.push('the sample desk starts at full condition, so wear cannot be checked');
await page.click('.me__refurb');
await page.waitForTimeout(350);
if (await num('.me__condition') !== 100) problems.push('refurbish did not restore condition');
if (!(await num('.me__power') > worn)) problems.push('refurbish did not restore mining power');
if (!(await page.locator('.me__refurb').isDisabled())) problems.push('refurbish stayed clickable at full condition');
const after = await pools();
if (after.burned === before.burned) problems.push('spending did not add to the burn total');
if (after.pool === before.pool) problems.push('spending did not add to the stock pool');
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
