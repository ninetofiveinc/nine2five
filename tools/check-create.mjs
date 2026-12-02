// Walk the way into the office the way a new player would: land on the floor, connect from the
// header, browse characters, pick a skin tone, type a nickname, take a desk, and confirm the agent
// that arrives is the one that was built.
//
// There is no gate any more. The office opens on the floor and the wallet lives in the header, so
// every check here starts from a visitor who is already looking at the room.
import { chromium } from 'playwright';

const browser = await chromium.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const problems = [];
const out = {};

// A wallet is still the only way to own a desk, so a headless browser needs one. The smallest
// thing that satisfies connect() is an object answering two methods - anything more would be
// testing a mock rather than the page.
const WALLET = '0x9250000000000000000000000000000000000925';
const fakeWallet = `window.ethereum = {
  request: async ({ method }) => {
    if (method === 'eth_requestAccounts' || method === 'eth_accounts') return ['${WALLET}'];
    if (method === 'eth_chainId') return '0x1863d';           // 99901, Elysium
    return null;
  },
  on: () => {},
};`;

// --- no wallet at all -------------------------------------------------------
// Its own context, deliberately without the stub: the one thing that must still work for a visitor
// with no wallet is seeing the office anyway, and being told why they cannot join it. They are
// told before clicking rather than after, because the popover lists the wallets it found and an
// empty list says so in place of a button.
{
  const bare = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  bare.setDefaultTimeout(150000);
  const p = await bare.newPage();
  await p.goto('http://localhost:5174/?office=0x0000000000000000000000000000000000000000&fresh=1&people=12&dbg=1');
  await p.waitForSelector('.hud', { timeout: 30000 });
  await p.waitForFunction(() => window.__ready === true, null, { timeout: 240000 });
  await p.waitForTimeout(400);
  if (await p.locator('.gate').isVisible()) problems.push('something stood between the visitor and the office');
  if (await p.locator('.hud__meBtn').isVisible()) problems.push('My agent offered to someone with no agent');
  await p.click('.hud__walletBtn');
  await p.waitForTimeout(400);
  if (await p.locator('.wpop__none').isHidden()) problems.push('no message when there is no wallet to connect');
  if (await p.locator('.wpop__btn').count()) problems.push('offered a wallet button with no wallet installed');
  if (await p.locator('.gate').isVisible()) problems.push('character sheet opened without a wallet');
  out.noWallet = (await p.textContent('.wpop__none')).trim();
  await bare.close();
}

// --- two wallets installed --------------------------------------------------
// The case this gate exists for. window.ethereum holds the *wrong* wallet, the way it does when a
// second extension loads after the first and overwrites the slot; both announce themselves over
// EIP-6963; the page must sign with the one that was clicked, not the one in the slot.
{
  const HIJACKER = '0xbad0000000000000000000000000000000000bad';
  const PICKED = '0x9250000000000000000000000000000000000925';
  const two = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  two.setDefaultTimeout(150000);
  await two.addInitScript(`
    const mk = (address) => ({
      request: async ({ method }) => {
        if (method === 'eth_requestAccounts' || method === 'eth_accounts') return [address];
        if (method === 'eth_chainId') return '0x1863d';
        return null;
      },
      on: () => {},
    });
    const squatter = mk('${HIJACKER}'), picked = mk('${PICKED}');
    window.ethereum = squatter;                       // the slot holds the wrong one, as in life
    const announce = () => {
      for (const [rdns, name, provider] of [
        ['app.squatter', 'Squatter Wallet', squatter],
        ['io.metamask', 'MetaMask', picked],
      ]) {
        window.dispatchEvent(new CustomEvent('eip6963:announceProvider', {
          detail: Object.freeze({ info: { uuid: rdns, name, icon: '', rdns }, provider }),
        }));
      }
    };
    window.addEventListener('eip6963:requestProvider', announce);
    announce();
  `);
  const p = await two.newPage();
  p.on('pageerror', (e) => problems.push(`two-wallet pageerror: ${e.message}`));
  await p.goto('http://localhost:5174/?office=0x0000000000000000000000000000000000000000&fresh=1&people=12&dbg=1');
  await p.waitForSelector('.hud', { timeout: 30000 });
  await p.waitForFunction(() => window.__ready === true, null, { timeout: 240000 });
  await p.click('.hud__walletBtn');
  await p.waitForTimeout(600);

  const names = await p.locator('.wpop__btn').allTextContents();
  out.walletsOffered = names.map((n) => n.trim());
  if (names.length !== 2) problems.push(`expected 2 wallet buttons, got ${names.length}`);

  await p.click('.wpop__btn[data-rdns="io.metamask"]');
  await p.waitForSelector('.gate:not([hidden])', { timeout: 15000 });
  const who = (await p.textContent('.gate__who')).trim();
  out.pickedWallet = who;
  // short() renders 0x9250â€¦0925; the squatter would render 0xbad0â€¦0bad.
  if (!who.includes('0x9250')) problems.push(`clicked MetaMask but connected as ${who}`);
  await two.close();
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
let page = await open(1440, 900, '?office=0x0000000000000000000000000000000000000000&fresh=1&people=12&dbg=1');
await page.waitForFunction(() => window.__ready === true, null, { timeout: 240000 });
await page.waitForTimeout(1200);

// The office is the first thing, and nothing is in front of it.
if (await page.locator('.hud').isHidden()) problems.push('the header was not there to connect from');
if (await page.locator('.gate').isVisible()) problems.push('something stood between the visitor and the office');
if (await page.evaluate(() => document.querySelectorAll('canvas').length === 0)) problems.push('no office canvas on arrival');

// The wallet is the only way to own a desk, and it lives in the header.
await page.click('.hud__walletBtn');
await page.waitForTimeout(500);
await page.click('.wpop__btn');
await page.waitForSelector('.gate:not([hidden])', { timeout: 15000 });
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
if (await page.locator('.gate').isHidden()) problems.push('the sheet closed despite an invalid nickname');

// pick a tone, name the agent, go in
await page.locator('.gate__swatches .swatch').nth(4).click();
await page.waitForTimeout(500);
out.tone = (await page.textContent('.gate__skinName')).trim();
await page.fill('.gate__nick', 'Galih');
await page.click('.gate__go');
await page.waitForTimeout(1800);

if (await page.locator('.gate').isVisible()) problems.push('the sheet stayed up after taking a desk');
if (await page.locator('.hud__meBtn').isHidden()) problems.push('My agent did not appear once a desk was taken');
const made = await page.evaluate(() => {
  const me = window.__agents[0];
  const wallet = JSON.parse(localStorage.getItem('nine2five.wallet'));
  return { nickname: me.nickname, skin: me.skin, wallet, saved: JSON.parse(localStorage.getItem(`nine2five.agent.${wallet.address.toLowerCase()}`)) };
});
if (made.nickname !== 'Galih') problems.push(`agent nickname is ${made.nickname}`);
if (made.saved?.nickname !== 'Galih') problems.push('character was not saved for next time');
if (made.saved?.skin !== made.skin) problems.push('saved skin does not match the agent in the office');
out.created = made.saved;

// the nickname reaches the panels. Taking a desk opens My agent by itself, so this is a reopen.
if (await page.locator('.sheet:not(.statsheet)').isHidden()) problems.push('My agent did not open on arrival at the desk');
const shown = (await page.textContent('.me__name')).trim();
if (shown !== 'Galih') problems.push(`My agent shows ${shown}`);
await page.close();

// --- returning visit --------------------------------------------------------
// Seated again from storage, with nothing to sign and nothing to answer.
page = await open(1440, 900, '?office=0x0000000000000000000000000000000000000000&people=12&dbg=1');
await page.waitForFunction(() => window.__ready === true, null, { timeout: 240000 });
await page.waitForTimeout(1500);
if (await page.locator('.gate').isVisible()) problems.push('the character sheet came back on a return visit');
const back = await page.evaluate(() => ({
  nick: window.__agents[0].nickname,
  wallet: document.querySelector('.hud__walletBtn span').textContent.trim(),
}));
if (back.nick !== 'Galih') problems.push(`returning agent is ${back.nick}`);
if (!back.wallet.includes('0x9250')) problems.push(`header shows "${back.wallet}" for a remembered wallet`);
out.returning = `${back.nick} · ${back.wallet}`;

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
await page.goto('http://localhost:5174/?office=0x0000000000000000000000000000000000000000&people=12&dbg=1');
await page.waitForFunction(() => window.__ready === true, null, { timeout: 240000 });
await page.waitForTimeout(800);
await page.click('.hud__walletBtn');                     // the preview only exists once connected
await page.waitForTimeout(500);
await page.click('.wpop__btn');
await page.waitForSelector('.gate:not([hidden])', { timeout: 15000 });
await page.waitForTimeout(1200);
const fits = await page.evaluate(() => {
  const inner = { height: document.querySelector('.gate__inner').offsetHeight };
  const canvas = document.querySelector('.gate__canvas');
  // Layout height, not on-screen height: the sheet grows out of its trigger, and mid-entrance its
  // on-screen box is a scaled-down one the canvas is right not to match.
  const stage = canvas.parentElement.clientHeight;
  return { inner: Math.round(inner.height), viewport: innerHeight, canvasMatches: Math.abs(canvas.height - stage) < 2 };
});
if (fits.inner > fits.viewport + 1) problems.push(`phone: gate is ${fits.inner}px tall in a ${fits.viewport}px viewport`);
if (!fits.canvasMatches) problems.push('phone: preview canvas does not match its box');
out.phone = fits;
await page.close();

console.log(JSON.stringify({ ...out, problems }, null, 1));
await browser.close();
process.exit(problems.length ? 1 : 0);
