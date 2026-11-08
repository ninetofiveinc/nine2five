// Walk the character creator the way a new player would: browse characters, pick a skin tone, type a
// nickname, enter the office, and confirm the agent that arrives is the one that was built.
import { chromium } from 'playwright';

const browser = await chromium.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const problems = [];
const out = {};

// There is no guest route any more: a wallet is the only way past the gate, so a headless browser
// needs one. The smallest thing that satisfies connect() is an object answering two methods -
// anything more would be testing a mock rather than the page.
const WALLET = '0x9250000000000000000000000000000000000925';
const fakeWallet = `window.ethereum = {
  request: async ({ method }) => {
    if (method === 'eth_requestAccounts' || method === 'eth_accounts') return ['${WALLET}'];
    if (method === 'eth_chainId') return '0x1237';            // 4663, Robinhood Chain
    return null;
  },
  on: () => {},
};`;

// --- no wallet at all -------------------------------------------------------
// Its own context, deliberately without the stub: the one thing that must still work for a visitor
// with no wallet is being told so, rather than a button that does nothing.
{
  const bare = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  bare.setDefaultTimeout(150000);
  const p = await bare.newPage();
  await p.goto('http://localhost:5174/?fresh=1&people=12&dbg=1');
  await p.waitForSelector('.gate:not([hidden])', { timeout: 30000 });
  await p.click('.gate__connectBtn');
  await p.waitForTimeout(500);
  if (await p.locator('.gate__err').isHidden()) problems.push('no message when there is no wallet to connect');
  if (await p.locator('.gate__cols').isVisible()) problems.push('character step opened without a wallet');
  out.noWallet = (await p.textContent('.gate__err')).trim();
  await bare.close();
}

// One context throughout: a new page per context would start with empty storage, and the point of the
// second visit is that the character saved on the first one is still there.
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
await context.addInitScript(fakeWallet);

// Real pointer clicks are kept here on purpose - this check is about whether a person can reach
// these controls, so hit-testing is half the point. But a click waits for a stable frame, and the
// gate is rendering a 3D preview on a software rasteriser: on a loaded machine the default 30s is
// not enough and the run fails for no reason anyone can act on.
context.setDefaultTimeout(150000);

const open = async (width, height, query) => {
  const page = await context.newPage();
  await page.setViewportSize({ width, height });
  page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') problems.push(`console: ${m.text()}`); });
  await page.goto(`http://localhost:5174/${query}`);
  return page;
};

// --- first visit ------------------------------------------------------------
let page = await open(1440, 900, '?fresh=1&people=12&dbg=1');
await page.waitForSelector('.gate:not([hidden])', { timeout: 30000 });
await page.waitForTimeout(1200);

if (await page.locator('.hud').isVisible()) problems.push('office chrome showed before the character was made');

// Step one is the wallet, and it is the only way in.
if (await page.locator('.gate__connect').isHidden()) problems.push('connect step did not show first');
if (await page.locator('.gate__cols').isVisible()) problems.push('character step showed before connecting');
await page.click('.gate__connectBtn');
await page.waitForSelector('.gate__cols:not([hidden])', { timeout: 15000 });
out.connected = (await page.textContent('.gate__who')).trim();
await page.waitForTimeout(900);
const first = await page.textContent('.gate__charName');
await page.click('.gate__next');
await page.waitForTimeout(600);
const second = await page.textContent('.gate__charName');
if (first === second) problems.push(`next arrow did not change the character (${first})`);
out.browse = `${first.trim()} -> ${second.trim()}`;
out.counter = (await page.textContent('.gate__count')).trim();

// an empty nickname must be refused
await page.click('.gate__go');
await page.waitForTimeout(300);
if (await page.locator('.gate__nickErr').isHidden()) problems.push('empty nickname was accepted');
if (await page.locator('.gate').isHidden()) problems.push('gate closed despite an invalid nickname');

// pick a tone, name the agent, go in
await page.locator('.gate__swatches .swatch').nth(4).click();
await page.waitForTimeout(500);
out.tone = (await page.textContent('.gate__skinName')).trim();
await page.fill('.gate__nick', 'Galih');
await page.click('.gate__go');
await page.waitForFunction(() => window.__ready === true, null, { timeout: 240000 });
await page.waitForTimeout(800);

if (await page.locator('.gate').isVisible()) problems.push('gate stayed up after entering');
const made = await page.evaluate(() => {
  const me = window.__agents[0];
  const wallet = JSON.parse(localStorage.getItem('nine2five.wallet'));
  return { nickname: me.nickname, skin: me.skin, wallet, saved: JSON.parse(localStorage.getItem(`nine2five.agent.${wallet.address.toLowerCase()}`)) };
});
if (made.nickname !== 'Galih') problems.push(`agent nickname is ${made.nickname}`);
if (made.saved?.nickname !== 'Galih') problems.push('character was not saved for next time');
if (made.saved?.skin !== made.skin) problems.push('saved skin does not match the agent in the office');
out.created = made.saved;

// the nickname reaches the panels
await page.click('.hud__meBtn');
await page.waitForTimeout(1200);
const shown = (await page.textContent('.me__name')).trim();
if (shown !== 'Galih') problems.push(`My agent shows ${shown}`);
await page.close();

// --- returning visit --------------------------------------------------------
page = await open(1440, 900, '?people=12&dbg=1');
await page.waitForFunction(() => window.__ready === true, null, { timeout: 240000 });
await page.waitForTimeout(500);
if (await page.locator('.gate').isVisible()) problems.push('gate shown again on a return visit');
const back = await page.evaluate(() => window.__agents[0].nickname);
if (back !== 'Galih') problems.push(`returning agent is ${back}`);
out.returning = back;

// --- editing ----------------------------------------------------------------
await page.click('.hud__meBtn');
await page.waitForTimeout(1000);
await page.click('.me__edit');
await page.waitForSelector('.gate:not([hidden])', { timeout: 15000 });
await page.waitForTimeout(800);
if (await page.locator('.gate__cancel').isHidden()) problems.push('edit mode has no cancel');
await page.click('.gate__next');
await page.waitForTimeout(600);
await page.fill('.gate__nick', 'Galih P');
await page.click('.gate__go');
await page.waitForTimeout(1600);
const edited = await page.evaluate(() => ({ nick: window.__agents[0].nickname, name: document.querySelector('.me__name')?.textContent?.trim() }));
if (edited.nick !== 'Galih P') problems.push(`edit did not apply (${edited.nick})`);
if (edited.name !== 'Galih P') problems.push(`panel still shows ${edited.name}`);
out.edited = edited.nick;
await page.close();

// --- phone ------------------------------------------------------------------
// Its own context, because this is a brand new visitor: the one above already has an agent saved.
const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
phone.setDefaultTimeout(150000);   // a second context does not inherit the first one's timeout
await phone.addInitScript(fakeWallet);
page = await phone.newPage();
page.on('pageerror', (e) => problems.push(`phone pageerror: ${e.message}`));
await page.goto('http://localhost:5174/?people=12&dbg=1');
await page.waitForSelector('.gate:not([hidden])', { timeout: 30000 });
await page.waitForTimeout(800);
await page.click('.gate__connectBtn');                     // the preview only exists past the connect step
await page.waitForSelector('.gate__cols:not([hidden])', { timeout: 15000 });
await page.waitForTimeout(1200);
const fits = await page.evaluate(() => {
  const inner = document.querySelector('.gate__inner').getBoundingClientRect();
  const canvas = document.querySelector('.gate__canvas');
  const stage = canvas.parentElement.getBoundingClientRect();
  return { inner: Math.round(inner.height), viewport: innerHeight, canvasMatches: Math.abs(canvas.height - stage.height) < 2 };
});
if (fits.inner > fits.viewport + 1) problems.push(`phone: gate is ${fits.inner}px tall in a ${fits.viewport}px viewport`);
if (!fits.canvasMatches) problems.push('phone: preview canvas does not match its box');
out.phone = fits;
await page.close();

console.log(JSON.stringify({ ...out, problems }, null, 1));
await browser.close();
process.exit(problems.length ? 1 : 0);
