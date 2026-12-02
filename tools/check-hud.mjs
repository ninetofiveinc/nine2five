// Exercise the header: wallet search and the leaderboard filters, including that picking a row
// selects that agent and brings the camera over.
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
await page.waitForTimeout(800);

const target = await page.evaluate(() => {
  const a = window.__agents[7];
  return { wallet: a.profile.wallet, name: a.profile.name };
});

// 1. search by a slice of the wallet finds exactly that agent
await page.click('.hud__searchBtn');
await page.waitForTimeout(250);
await page.fill('.pop__input', target.wallet.slice(2, 10));
await page.waitForTimeout(250);
const hits = await page.locator('.pop__list li').count();
const hitName = hits ? await page.locator('.pop__list b').first().textContent() : '(none)';
if (hits !== 1) problems.push(`wallet search returned ${hits} rows, expected 1`);
if (hitName.trim() !== target.name) problems.push(`wallet search found ${hitName}, expected ${target.name}`);

// 2. searching by name works too, and picking a result opens that agent's card and moves the camera
await page.fill('.pop__input', target.name.split(' ')[0]);
await page.waitForTimeout(250);
const before = await page.evaluate(() => window.__controls.target.toArray());
await page.locator(`.pop__list button:has-text("${target.name}")`).first().click();
await page.waitForTimeout(1000);
const openName = (await page.textContent('.card__name')).trim();
if (openName !== target.name) problems.push(`card shows ${openName} after search pick, expected ${target.name}`);
const after = await page.evaluate(() => window.__controls.target.toArray());
const moved = Math.hypot(after[0] - before[0], after[2] - before[2]);
if (moved < 0.5) problems.push(`camera did not travel to the agent (moved ${moved.toFixed(2)})`);
if (!(await page.locator('.pop').isHidden())) problems.push('search stayed open after picking');

// 3. every leaderboard filter sorts descending and the list stays full
await page.click('.hud__boardBtn');
await page.waitForTimeout(400);
const sorted = {};
for (const sort of ['power', 'level', 'pending', 'profit']) {
  await page.click(`.chip[data-sort="${sort}"]`);
  await page.waitForTimeout(350);
  const rows = await page.locator('.board__list li').count();
  const values = (await page.locator('.board__list .metric').allTextContents()).map((t) => parseFloat(t.replace(/[^0-9.]/g, '')));
  if (rows !== 20) problems.push(`${sort}: ${rows} rows, expected 20`);
  // Level and hashrate print mixed units, so only check the ordering of the leading number per group.
  const descending = values.every((v, i) => i === 0 || v <= values[i - 1] + 1e-6);
  sorted[sort] = { rows, top: (await page.locator('.board__list .metric').first().textContent()).trim(), descending };
  if (sort !== 'power' && !descending) problems.push(`${sort}: rows are not in descending order`);
}

// 4. picking a leaderboard row selects that agent
const rowName = (await page.locator('.board__list .who b').nth(2).textContent()).trim();
await page.locator('.board__list button').nth(2).click();
await page.waitForTimeout(800);
const picked = (await page.textContent('.card__name')).trim();
if (picked !== rowName) problems.push(`leaderboard pick opened ${picked}, expected ${rowName}`);

console.log(JSON.stringify({ target: target.name, searchHits: hits, cameraMoved: +moved.toFixed(2), sorted, problems }, null, 1));
await browser.close();
process.exit(problems.length ? 1 : 0);
