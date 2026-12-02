// The "My agent" panel's shell: the full-body preview renders and the panel fits, at three sizes.
// The levers inside it are covered by check-profile.mjs.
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
const problems = [];
const results = {};

for (const [label, width, height] of [['desktop', 1440, 900], ['short', 1440, 700], ['phone', 390, 844]]) {
  const page = await browser.newPage({ viewport: { width, height }, hasTouch: width < 700 });
  page.on('pageerror', (e) => problems.push(`${label} pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') problems.push(`${label} console: ${m.text()}`); });
  await page.goto('http://localhost:5174/?office=0x0000000000000000000000000000000000000000&guest=1&people=20&t=20&dbg=1');
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 240000 });
  await page.waitForTimeout(700);
  await page.click('.hud__meBtn');
  await page.waitForTimeout(1400);

  const fit = await page.evaluate(() => {
    const canvas = document.querySelector('.me__canvas');
    const preview = canvas.parentElement.getBoundingClientRect();
    const box = document.querySelector('.sheet__box').getBoundingClientRect();
    return {
      boxFits: box.height <= innerHeight + 1,
      canvasMatches: Math.abs(canvas.width - preview.width) < 2 && Math.abs(canvas.height - preview.height) < 2,
    };
  });
  if (!fit.boxFits) problems.push(`${label}: panel taller than the viewport`);
  if (!fit.canvasMatches) problems.push(`${label}: preview canvas does not match its box (stretched render)`);

  // The preview must actually draw something, not sit empty.
  const shot = await page.locator('.sheet__preview').screenshot();
  const colours = new Set();
  for (let i = 0; i < shot.length - 3; i += 997) colours.add(`${shot[i]},${shot[i + 1]},${shot[i + 2]}`);
  if (colours.size < 8) problems.push(`${label}: preview looks blank (${colours.size} sampled colours)`);

  if (label === 'desktop') {
    // and the player is flagged in the leaderboard
    await page.keyboard.press('Escape');
    await page.click('.hud__boardBtn');
    await page.waitForTimeout(400);
    if (await page.locator('.board__list .is-me').count() !== 1) problems.push('player row not marked in leaderboard');
  }
  results[label] = { ...fit, sampledColours: colours.size };
  await page.close();
}

console.log(JSON.stringify({ ...results, problems }, null, 1));
await browser.close();
process.exit(problems.length ? 1 : 0);
