// Ad-hoc probe: load the office and print whatever selectors are asked for.
// usage: node tools/probe.mjs "sel=.hud__miners" "sel=.me__condition" [--me] [--url "?guest=1&..."]
import { chromium } from 'playwright';

const args = process.argv.slice(2);
const sels = args.filter((a) => a.startsWith('sel=')).map((a) => a.slice(4));
const url = (args.find((a) => a.startsWith('--url=')) ?? '--url=?guest=1&people=20&t=20&dbg=1').slice(6);
const openMe = args.includes('--me');

const browser = await chromium.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
page.on('pageerror', (e) => console.log('PAGEERROR:', e.message, e.stack?.split('\n')[1] ?? ''));
page.on('console', (m) => { if (m.type() === 'error') console.log('CONSOLE:', m.text()); });

await page.goto(`http://localhost:5174/${url}`);
try {
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 45000 });
} catch {
  console.log('never became ready');
}
await page.waitForTimeout(800);
if (openMe) { await page.click('.hud__meBtn'); await page.waitForTimeout(1600); }

console.log('page state:', JSON.stringify(await page.evaluate(() => ({
  ready: window.__ready === true,
  bodyClass: document.body.className,
  hud: !!document.querySelector('.hud'),
  card: !!document.querySelector('#card'),
  sheet: !!document.querySelector('.sheet'),
  gate: !!document.querySelector('.gate'),
  agents: window.__agents?.length ?? 0,
  href: location.href,
  title: document.title,
  body: document.body.innerHTML.slice(0, 220),
}))));

for (const sel of sels) {
  const found = await page.locator(sel).count();
  console.log(sel, '=>', found ? (await page.textContent(sel)).trim() : '(missing)');
}
await browser.close();
