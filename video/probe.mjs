// Look at single frames without rendering the whole minute.
//
//   node video/probe.mjs              # one frame in the middle of every scene
//   node video/probe.mjs 2.1 18.4     # or exactly these seconds
//
// Writes video/out/probe/t<seconds>.png. Same page, same timeline, same injected faces as the real
// encode, so what this shows is what gets written.
import { chromium } from 'playwright';
import { mkdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { buildTimeline, ROOT, OUT, VO_LEAD, CHROME } from './timeline.mjs';

const { timeline } = buildTimeline();

// Mid-scene by default: the moment a scene is fully built but has not started leaving.
const times = process.argv.slice(2).map(Number).filter((n) => !Number.isNaN(n));
const want = times.length ? times : [
  timeline.intro.end * 0.62,
  ...timeline.lines.map((l) => l.vo + (l.voEnd - l.vo) * 0.82),
  timeline.outro.start + VO_LEAD + 0.9,
];

const dir = join(OUT, 'probe');
rmSync(dir, { recursive: true, force: true });
mkdirSync(dir, { recursive: true });

const faces = readFileSync(join(ROOT, 'landing/nine2five.html'), 'utf8').match(/@font-face\s*\{[^}]*\}/g);
if (!faces?.length) throw new Error('No @font-face rules in landing/nine2five.html - run npm run landing');

const browser = await chromium.launch(CHROME);
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
await page.goto(pathToFileURL(join(ROOT, 'video/scene.html')).href);
await page.addStyleTag({ content: faces.join('\n') });
await page.evaluate((t) => { window.TIMELINE = t; }, timeline);
await page.evaluate(() => document.fonts.ready);

// A frame that overflows 1920x1080 would be cropped in the encode without ever looking wrong here,
// so the page is measured as well as photographed.
for (const t of want) {
  await page.evaluate((x) => window.renderFrame(x), t);
  const over = await page.evaluate(() => {
    const bad = [];
    for (const el of document.querySelectorAll('#wrap *:not([data-bleed])')) {
      const r = el.getBoundingClientRect();
      if (r.width && (r.left < -2 || r.right > 1922 || r.top < -2 || r.bottom > 1082)) {
        bad.push(`${el.tagName.toLowerCase()}.${el.className || '-'} ${Math.round(r.left)},${Math.round(r.top)} ${Math.round(r.width)}x${Math.round(r.height)}`);
      }
    }
    return bad.slice(0, 4);
  });
  await page.screenshot({ path: join(dir, `t${t.toFixed(2)}.png`) });
  console.log(`t${t.toFixed(2)}  ${over.length ? `OVERFLOW ${over.join(' | ')}` : 'ok'}`);
}

await browser.close();
console.log(`\n${dir}`);
