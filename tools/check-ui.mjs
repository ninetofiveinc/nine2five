// Drive the profile card the way a person would: click an agent, read the panel, press the buttons,
// switch tabs. Fails loudly if a number does not move the way the mechanic says it should.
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

await page.goto('http://localhost:5174/?office=0x0000000000000000000000000000000000000000&guest=1&people=20&t=20&cx=-2&cz=-6&r=9&dbg=1');
await page.waitForFunction(() => window.__ready === true, null, { timeout: 240000 });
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
// Two elements once shared a class here and the network share was written into the button's label.
if ((await text('.card__pnl'))?.trim() !== 'Share PnL') problems.push(`the share button reads "${await text('.card__pnl')}"`);
if (!/%/.test(await text('.card__share') ?? '')) problems.push('the network share figure is blank');

// 2. unclaimed rewards tick up on their own. Polled, not sampled at a fixed moment: the figure only
// moves when the render loop runs, and on a loaded machine that can stall for seconds at a time.
const owed1 = await num('.card__pending');
let owed2 = owed1;
for (let waited = 0; waited < 30000 && owed2 <= owed1; waited += 250) {
  await page.waitForTimeout(250);
  owed2 = await num('.card__pending');
}
if (!(owed2 > owed1)) problems.push(`unclaimed did not grow (${owed1} -> ${owed2})`);

// 3. upgrading raises the level and nothing else. A level buys the assets this desk may be paid
// in, never how fast it mines - that is the card's job, and the two must stay separate or the
// upgrade becomes a treadmill again. See contracts/NOTES-desk-tiers.md.
const level1 = await num('.card__level');
const boost1 = await num('.card__boost');
const power1 = await num('.card__power');
await page.click('.card__upgrade');
await page.waitForTimeout(300);
const [level2, boost2, power2] = [await num('.card__level'), await num('.card__boost'), await num('.card__power')];
if (level2 !== level1 + 1) problems.push(`level did not advance (${level1} -> ${level2})`);
if (boost2 !== boost1) problems.push(`a level changed the rated speed (${boost1} -> ${boost2})`);
// Approximate, because power is rated power times condition and condition falls the whole time the
// click takes. What must not happen is a step: a level is worth hundreds, not a tenth of a percent.
if (Math.abs(power2 - power1) / power1 > 0.01) problems.push(`a level moved mining power (${power1} -> ${power2})`);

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
// Two is the whole catalogue on Elysium - USDC at tier 1, HYPE at tier 2 - so a level-4 desk lists
// two and cannot list more until tiers 3 to 5 are filled through setAsset. This was 3, written when
// the floor still paid tokenised equities, and could not pass after the catalogue was cut.
if (rows < 2) problems.push(`expected at least 2 holdings, got ${rows}`);
if (!(portfolio > 0)) problems.push(`portfolio value is ${portfolio}`);

// 6. clicking empty floor closes the card
await page.click('.tab-btn[data-pane="mining"]');
await page.mouse.click(1410, 880);   // bottom-right void: clear of the menu bar and of the card
// It shrinks back into the agent before it is gone. Polled rather than waited for: under software
// rendering the animation can sit on its first frame for a third of a second before it moves.
let shut = false;
for (let waited = 0; waited < 4000 && !shut; waited += 200) {
  await page.waitForTimeout(200);
  shut = await page.locator('#card').isHidden();
}
if (!shut) problems.push('card did not close when clicking away');

console.log(JSON.stringify({
  agent: name, holdings: rows, portfolio,
  level: `${level1} -> ${level2}`, power: `${power1} -> ${power2} (must not move)`,
  unclaimed: `${owed1.toFixed(2)} -> ${owed2.toFixed(2)} -> ${owed3.toFixed(2)} after claim`,
  problems,
}, null, 1));
await browser.close();
process.exit(problems.length ? 1 : 0);
