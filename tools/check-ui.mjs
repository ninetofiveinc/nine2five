// Drive the profile card the way a person would: click an agent, read the panel, press the buttons,
// switch tabs. Fails loudly if a number does not move the way the mechanic says it should.
import { chromium } from 'playwright';

const browser = await chromium.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const problems = [];
page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
page.on('console', (m) => { if (m.type() === 'error') problems.push(`console: ${m.text()}`); });

await page.goto('http://localhost:5174/?guest=1&people=20&t=20&cx=-2&cz=-6&r=9&dbg=1');
await page.waitForFunction(() => window.__ready === true, null, { timeout: 90000 });
await page.waitForTimeout(500);

const text = (sel) => page.textContent(sel).then((t) => t.trim());
const num = async (sel) => parseFloat((await text(sel)).replace(/[^0-9.-]/g, ''));

const spot = await page.evaluate(() => {
  const cam = window.__camera;
  const at = (a) => { const v = a.root.position.clone(); v.y += 1.9; v.project(cam); return { x: (v.x * 0.5 + 0.5) * innerWidth, y: (-v.y * 0.5 + 0.5) * innerHeight }; };
  return window.__agents.filter((a) => a.state === 'sit').map(at)
    .sort((p, q) => Math.hypot(p.x - innerWidth / 2, p.y - innerHeight / 2) - Math.hypot(q.x - innerWidth / 2, q.y - innerHeight / 2))[0];
});

// 1. clicking an agent opens the card
await page.mouse.click(spot.x, spot.y);
await page.waitForTimeout(600);
if (await page.locator('#card').isHidden()) problems.push('card did not open on agent click');

const name = await text('.card__name');
const photo = await page.getAttribute('.card__photo', 'src');
if (!photo?.startsWith('data:image/png')) problems.push('portrait did not render');

// 2. unclaimed rewards tick up on their own
const owed1 = await num('.card__pending');
await page.waitForTimeout(1200);
const owed2 = await num('.card__pending');
if (!(owed2 > owed1)) problems.push(`unclaimed did not grow (${owed1} -> ${owed2})`);

// 3. upgrading raises the level, its boost and the mining power
const level1 = await num('.card__level');
const boost1 = await num('.card__boost');
const power1 = await num('.card__power');
await page.click('.card__upgrade');
await page.waitForTimeout(300);
const [level2, boost2, power2] = [await num('.card__level'), await num('.card__boost'), await num('.card__power')];
if (level2 !== level1 + 1) problems.push(`level did not advance (${level1} -> ${level2})`);
if (!(boost2 > boost1)) problems.push(`boost did not rise (${boost1} -> ${boost2})`);
if (!(power2 > power1)) problems.push(`mining power did not rise (${power1} -> ${power2})`);

// 4. claiming settles the balance
await page.click('.card__claim');
await page.waitForTimeout(300);
const owed3 = await num('.card__pending');
if (!(owed3 < 1)) problems.push(`claim did not reset unclaimed (${owed3})`);

// 5. the assets tab lists mined stock
await page.click('.tab-btn[data-pane="assets"]');
await page.waitForTimeout(400);
const rows = await page.locator('.holdings li').count();
const portfolio = await num('.card__portfolio');
if (rows < 3) problems.push(`expected at least 3 holdings, got ${rows}`);
if (!(portfolio > 0)) problems.push(`portfolio value is ${portfolio}`);

// 6. clicking empty floor closes the card
await page.click('.tab-btn[data-pane="mining"]');
await page.mouse.click(1410, 880);   // bottom-right void: clear of the menu bar and of the card
await page.waitForTimeout(400);
if (await page.locator('#card').isVisible()) problems.push('card did not close when clicking away');

console.log(JSON.stringify({
  agent: name, holdings: rows, portfolio,
  level: `${level1} -> ${level2}`, power: `${power1} -> ${power2}`,
  unclaimed: `${owed1.toFixed(2)} -> ${owed2.toFixed(2)} -> ${owed3.toFixed(2)} after claim`,
  problems,
}, null, 1));
await browser.close();
process.exit(problems.length ? 1 : 0);
