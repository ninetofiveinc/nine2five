// Render the office itself, straight down, as the backdrop for the landing page's floor section.
//
// The app already has a plan view behind ?top=1, and ?cx/?cz/?r pin the orthographic camera
// exactly, so the world-to-pixel mapping is known rather than measured. That mapping is written
// out beside the image so the landing page can drop walking agents onto it at the right spot.
//
//   node tools/render-plan.mjs
import { writeFileSync } from 'node:fs';
import { chromium } from 'playwright';

const nav = await (await fetch('http://localhost:5174/nav.json')).json();
const { origin, cell, w, h } = nav;

// Frame the walkable grid at its own aspect so nothing is letterboxed, with a margin: walls, the
// corner office and the carpets all sit slightly outside the cells agents can stand on.
const MARGIN = 1.09;
const extentX = w * cell * MARGIN;
const extentZ = h * cell * MARGIN;
const view = {
  cx: origin[0] + (w * cell) / 2,
  cz: origin[1] + (h * cell) / 2,
  r: extentZ / 2,                 // the orthographic half-height, in world units
  width: 1820,
  height: Math.round(1820 / (extentX / extentZ)),
};

const browser = await chromium.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const page = await browser.newPage({ viewport: { width: view.width, height: view.height }, deviceScaleFactor: 1 });
const url = `http://localhost:5174/?guest=1&dbg=1&people=0&top=1&cx=${view.cx}&cz=${view.cz}&r=${view.r}`;
await page.goto(url, { timeout: 120000 });
await page.waitForFunction(() => window.__ready === true, null, { timeout: 180000 });
await page.waitForTimeout(1200);

// The office only: no HUD, no panels, and no backdrop, so the paper shows through on the page.
// The page's own dark body has to go too, or Playwright composites the transparent canvas over it.
await page.evaluate(() => {
  document.body.classList.add('onboarding');
  document.getElementById('boot')?.remove();
  window.__scene.background = null;
  document.documentElement.style.background = 'transparent';
  document.body.style.background = 'transparent';
});
await page.waitForTimeout(400);
await page.locator('canvas').first().screenshot({ path: 'public/office-plan.png', omitBackground: true });

writeFileSync('public/office-plan.json', `${JSON.stringify(view, null, 1)}\n`);
console.log('public/office-plan.png', `${view.width}x${view.height}`);
console.log('view', JSON.stringify(view));
await browser.close();
