// Photograph the real panels for the tutorial cut, instead of drawing mock-ups of them.
//
//   npm run dev              # the app has to be up; this shoots the running thing
//   node video/grab-ui.mjs
//
// Writes video/out/art/ui-<name>.png, one per step the tutorial teaches. Element screenshots, not
// crops of the window: Playwright gives back exactly the box the panel occupies, so the picture has
// no stray chrome around it and nothing has to be guessed at in CSS later.
//
// Shot at deviceScaleFactor 2 and then drawn at CSS size in the video, which is what keeps the small
// type in these panels readable at 1080p - a 1:1 grab of a 15px label turns to mush once it is
// sitting inside a rounded panel on a dark page.
//
// The gate needs a wallet, so it gets the same two-method stub check-create.mjs uses. Nothing here
// signs anything: the contract is not configured in dev, so every lever stays local.
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { OUT } from './timeline.mjs';

const dir = join(OUT, 'art');
mkdirSync(dir, { recursive: true });

const WALLET = '0x9250000000000000000000000000000000000925';
const fakeWallet = `window.ethereum = {
  request: async ({ method }) => {
    if (method === 'eth_requestAccounts' || method === 'eth_accounts') return ['${WALLET}'];
    if (method === 'eth_chainId') return '0x1237';            // 4663, Robinhood Chain
    return null;
  },
  on: () => {},
};`;

const browser = await chromium.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const context = await browser.newContext({
  viewport: { width: 1500, height: 1000 },
  deviceScaleFactor: 2,
});
context.setDefaultTimeout(240000);
await context.addInitScript(fakeWallet);

// Anything sticking out of the box being photographed is lost at the crop edge, and a panel that
// reads fine in the app arrives in the video with its last column guillotined. Measured rather than
// eyeballed, the same way probe.mjs measures the frames.
const shot = async (page, selector, name, pad = 0) => {
  // The panel sections carry no padding of their own - the sheet around them owns it - so their
  // longest row runs flush to the crop edge and arrives in the video looking guillotined. Padding
  // the element before the shot reveals the sheet's own paper behind it, which is the background
  // the panel sits on anyway, so the result still reads as one piece of the real app.
  if (pad) await page.locator(selector).evaluate((el, px) => { el.style.padding = px; }, pad);
  const over = await page.locator(selector).evaluate((box) => {
    const r = box.getBoundingClientRect();
    const bad = [];
    for (const el of box.querySelectorAll('*')) {
      const b = el.getBoundingClientRect();
      if (b.width && (b.right > r.right + 1 || b.left < r.left - 1)) {
        bad.push(`${el.className || el.tagName.toLowerCase()} by ${Math.round(Math.max(b.right - r.right, r.left - b.left))}px`);
      }
    }
    return bad.slice(0, 3);
  });
  await page.locator(selector).screenshot({ path: join(dir, `ui-${name}.png`) });
  if (pad) await page.locator(selector).evaluate((el) => { el.style.padding = ''; });
  console.log(`ui-${name}.png  <- ${selector}${over.length ? `   OVERFLOW ${over.join(' | ')}` : ''}`);
};

const PAD = '16px 22px';

// --- the gate ---------------------------------------------------------------
{
  const page = await context.newPage();
  page.on('pageerror', (e) => console.log('pageerror:', e.message));
  await page.goto('http://localhost:5174/?fresh=1&people=14&dbg=1');
  await page.waitForSelector('.gate:not([hidden])', { timeout: 60000 });
  await page.waitForTimeout(1200);
  await shot(page, '.gate__connectBox', 'connect');

  await page.click('.gate__connectBtn');
  await page.waitForSelector('.gate__cols:not([hidden])', { timeout: 60000 });
  // The character is a 3D turntable on a software rasteriser: it needs a moment to have a pose
  // worth photographing rather than a half-loaded skeleton.
  await page.waitForTimeout(3500);
  await page.locator('.gate__swatches .swatch').nth(3).click();
  await page.fill('.gate__nick', 'Galih');
  await page.waitForTimeout(2500);
  // Held at a three-quarter angle. Left to itself the preview keeps turning, and a tutorial frame
  // about choosing your character cannot be the back of its head.
  await page.evaluate(() => window.__faceGate(-0.42));
  await page.waitForTimeout(700);
  await shot(page, '.gate__cols', 'build');
  await page.close();
}

// --- the office and the panel ------------------------------------------------
{
  const page = await context.newPage();
  page.on('pageerror', (e) => console.log('pageerror:', e.message));
  // guest=1 walks straight in; t=20 fast-forwards the simulation so the figures and the chart have
  // something in them rather than reading zero across the board.
  page.goto('http://localhost:5174/?guest=1&people=20&t=20').catch(() => {});
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 300000 });
  await page.waitForTimeout(3000);
  // The actions cluster, not the whole bar. The bar is 1500x56: scaled to fit a panel in the video
  // its labels land around 7px and are unreadable, and the half of it being taught is this end.
  await shot(page, '.hud__actions', 'hud');

  await page.click('.hud__meBtn');
  await page.waitForTimeout(3000);

  const SECTIONS = {
    profit: '.me__profit',
    desk: '.me__upgrade',
    wear: '.me__refurb',
    earn: '.me__earn',
    holdings: '.me__holdings',
  };
  // Each lever's own <section>, reached from the one element inside it that is unmistakable. The
  // sections have no classes of their own, and counting nth-of-type would break the day somebody
  // adds a row to the panel.
  for (const [name, inside] of Object.entries(SECTIONS)) {
    await page.locator(inside).evaluate((el) => el.closest('section').scrollIntoView({ block: 'center' }));
    await page.waitForTimeout(600);
    await page.locator(inside).evaluate((el) => el.closest('section').setAttribute('data-shot', '1'));
    await shot(page, 'section[data-shot]', name, PAD);
    await page.locator(inside).evaluate((el) => el.closest('section').removeAttribute('data-shot'));
  }

  // The card section is shot showing the top card rather than the fitted one: the step being taught
  // is fitting a better one, and the button only reads as a price when it is describing an upgrade.
  await page.locator('.me__cardPicks .pick').nth(2).click();
  await page.waitForTimeout(2500);
  await page.locator('.me__cardFit').evaluate((el) => el.closest('section').scrollIntoView({ block: 'center' }));
  await page.waitForTimeout(2500);
  await page.locator('.me__cardFit').evaluate((el) => el.closest('section').setAttribute('data-shot', '1'));
  await shot(page, 'section[data-shot]', 'card', PAD);
  await page.close();
}

await browser.close();
console.log(`\n${dir}`);
