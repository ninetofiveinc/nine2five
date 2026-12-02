// Drive the graphics-card picker: open My agent, read each card's sheet, prove the preview is both
// drawing and moving, then fit the top card and check the desk's numbers follow.
//
// Motion is checked by shooting the stage twice and comparing the bytes rather than by reading the
// scene: the card animates from a callback inside the panel, and the compositor is the only place
// both "it drew" and "it changed" are observable from outside.
import { chromium } from 'playwright';

const base = process.argv[2] ?? 'http://localhost:5174/';
const shots = process.argv[3] ?? null;

const browser = await chromium.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const problems = [];
const page = await browser.newPage({ viewport: { width: 1440, height: 980 }, deviceScaleFactor: 1 });
// The office renders on a software rasteriser, so every wait here is really a wait for a frame.
// The default 30s is fine on an idle machine and not fine on a busy one, and a run that fails for
// that reason tells nobody anything.
page.setDefaultTimeout(150000);
page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
page.on('console', (m) => { if (m.type() === 'error') problems.push(`console: ${m.text()}`); });

// Clicks are dispatched on the element rather than driven through the pointer: under software
// rendering the office starves the main thread, and Playwright's hit-testing stalls for minutes
// waiting for a frame. This check is about logic, not hit targets.
const tap = (sel) => page.$eval(sel, (el) => el.click());

await page.goto(`${base}?office=0x0000000000000000000000000000000000000000&guest=1`, { waitUntil: 'load', timeout: 90000 });
await page.waitForFunction(() => window.__ready === true, null, { timeout: 180000 })
  .catch(() => problems.push('the office never finished loading'));
await page.waitForTimeout(1200);

// The profit tag over each head is a sprite parented to the agent's own root, so it is counted on
// the roster rather than in the DOM.
const floor = await page.evaluate(() => {
  const list = window.__agents ?? [];
  return { agents: list.length, tagged: list.filter((a) => a.root.children.some((c) => c.isSprite)).length };
});
if (!floor.agents) problems.push('no agents on the floor');
if (floor.tagged !== floor.agents) problems.push(`${floor.tagged} of ${floor.agents} agents carry a profit tag`);
// Generous: a full-viewport shot of the office has to wait for a SwiftShader frame, and the
// default 30s is not always enough on a busy machine.
if (shots) await page.screenshot({ path: `${shots}/office.png`, timeout: 90000 });

// The office sound. A browser will not start audio without a gesture, so the real click below is
// also what arms it; what matters is that the graph builds, the context runs and chords schedule.
const quiet = await page.evaluate(() => window.musicDebug());
if (quiet.state === 'running') problems.push('audio was running before anyone touched the page');
await tap('.hud__soundBtn');     // off
await tap('.hud__soundBtn');     // and on again, which builds the graph
// Long enough for the room to start: the office noises deliberately hold back a couple of seconds
// so the first thing anyone hears is the pad settling, not a keyboard.
await page.waitForTimeout(5000);
const sound = await page.evaluate(() => window.musicDebug());
if (!sound.room) problems.push('the office never made a sound of its own');

// Panels speak too. Opening the statistics screen below is what fires the first one, so this is
// read after that rather than here.
if (sound.state !== 'running') problems.push(`audio context is ${sound.state}, expected running`);
if (!sound.chords) problems.push('no chords were scheduled');
// What is checked here is that the graph builds and keeps being driven - the context resumes,
// chords schedule, the room fires. Neither ctx.currentTime nor the master gain can be asserted on:
// a headless Chrome with no audio device sometimes never advances its audio clock at all, and the
// gain is on a four-second ramp. Both were tried and both failed for reasons that had nothing to
// do with this code. Whether a sound physically leaves the machine is not something a headless
// run can answer, and pretending otherwise would just make this flaky.
const muted = await page.evaluate(() => {
  document.querySelector('.hud__soundBtn').click();
  return document.querySelector('.hud__soundBtn').getAttribute('aria-pressed');
});
if (muted !== 'false') problems.push(`the speaker did not read as muted (aria-pressed ${muted})`);
await tap('.hud__soundBtn');     // leave it on for the rest of the run

// Statistics: its own screen, so it has to open, fill every block, and add up. The card bars are
// shares of the floor's power, so they are the one thing here that must sum to the whole floor.
await tap('.hud__statsBtn');
await page.waitForSelector('.statsheet:not([hidden])', { timeout: 20000 });
// Every figure counts up from zero and every bar grows from nothing when the sheet opens; read them
// once they have landed, not on the way there. Polled on the one figure that must close - the card
// shares - because under software rendering the glide can stall for a while before it finishes.
await page.waitForTimeout(1200);
for (let waited = 0; waited < 8000; waited += 300) {
  const sum = await page.evaluate(() => [...document.querySelectorAll('.st-cardlist .st-bar__pct')]
    .reduce((t, n) => t + parseFloat(n.textContent.match(/([\d.]+)%/)?.[1] ?? '0'), 0));
  if (Math.abs(sum - 100) <= 1) break;
  await page.waitForTimeout(300);
}
const sheet = await page.evaluate(() => {
  const count = (s) => document.querySelectorAll(s).length;
  // Each card row carries its share of the floor's power at the end of its bar; together they are
  // the whole floor, so this is the one figure on the sheet that has to close.
  const shares = [...document.querySelectorAll('.st-cardlist .st-bar__pct')]
    .map((n) => parseFloat(n.textContent.match(/([\d.]+)%/)?.[1] ?? '0'));
  // A bar whose track is empty while its figure is not is the failure mode of a chart built from
  // one number and drawn from another.
  const widths = [...document.querySelectorAll('.statsheet__body .st-bar__track i')]
    .map((i) => parseFloat(i.style.width) || 0);
  // Nothing on the sheet may be rebuilt while it is open: an element that is replaced every tick can
  // never finish a transition or keep a hover, which is the bug this sheet was rebuilt to fix.
  const first = document.querySelector('.st-cardlist .st-bar');
  first.dataset.probe = '1';
  return {
    rows: {
      heroes: count('.st-heroes .st-hero'),
      cards: count('.st-cardlist .st-bar'),
      tiers: count('.st-tiers .st-bar'),
      sinks: count('.st-sinks .st-col'),
      rings: count('.st-rings .st-ring'),
      gpus: count('.st-cardlist .st-gpu'),
    },
    // Hero order is network, agents, paid, burned - the agent count is the second one.
    agents: document.querySelectorAll('.st-heroes .st-hero__v')[1]?.textContent ?? '',
    cardShare: shares.reduce((a, b) => a + b, 0),
    blank: [...document.querySelectorAll('.st-hero__v, .st-bar__text b, .st-col b')]
      .filter((b) => !b.textContent.trim()).length,
    barsDrawn: widths.filter((w) => w > 0).length,
    bars: widths.length,
    // Every card render must actually decode; a renamed card id leaves a broken image here and
    // nothing else would say so.
    brokenGpus: [...document.querySelectorAll('.st-cardlist .st-gpu')].filter((i) => !i.naturalWidth).length,
  };
});
for (const [name, want] of [['heroes', 4], ['cards', 3], ['tiers', 5], ['sinks', 3], ['rings', 2], ['gpus', 3]]) {
  if (sheet.rows[name] !== want) problems.push(`stats "${name}" has ${sheet.rows[name]} items, expected ${want}`);
}
if (sheet.blank) problems.push(`${sheet.blank} figures on the stats sheet are empty`);
if (sheet.brokenGpus) problems.push(`${sheet.brokenGpus} card renders did not load`);
if (!sheet.barsDrawn) problems.push('every bar on the sheet has zero width');
if (Math.abs(sheet.cardShare - 100) > 1) problems.push(`card power shares sum to ${sheet.cardShare.toFixed(1)}%, expected 100`);
if (!sheet.agents.startsWith(`${floor.agents}`)) problems.push(`stats says ${sheet.agents} agents, floor has ${floor.agents}`);
await page.waitForTimeout(800);   // eight ticks of the sheet's own update loop
const kept = await page.evaluate(() => document.querySelector('.st-cardlist .st-bar')?.dataset.probe === '1');
if (!kept) problems.push('the stats sheet rebuilt its rows while it was open');
if (shots) await page.screenshot({ path: `${shots}/stats.png`, clip: await page.locator('.statsheet__box').boundingBox() });
await page.$eval('.stats__close', (el) => el.click());
// It shrinks back into its button before it is gone; polled, because software rendering can hold
// an animation on its first frame for a while before it moves.
let sheetShut = false;
for (let waited = 0; waited < 4000 && !sheetShut; waited += 200) {
  await page.waitForTimeout(200);
  sheetShut = await page.evaluate(() => document.querySelector('.statsheet').hidden);
}
if (!sheetShut) problems.push('the stats sheet would not close');
const uiSounds = await page.evaluate(() => window.musicDebug().ui);
if (!uiSounds) problems.push('opening and closing a panel made no sound');

// Whether refurbishing is worth it moves with the floor, so the figure itself cannot be pinned -
// only that the panel answers the question instead of leaving the line blank.
await tap('.hud__meBtn');
await page.waitForTimeout(400);
const payback = await page.textContent('.me__payback').catch(() => null);
if (!/epoch|not earn the cost back/.test(payback ?? '')) problems.push(`the refurbish payback line reads "${payback}"`);

await tap('.hud__meBtn');
await page.waitForSelector('.sheet:not([hidden]) .gpu__stage', { timeout: 20000 });
await page.waitForTimeout(900);     // the stage frames itself on its first resize

// Every card: the sheet fills, and the button says what fitting it would cost.
const stage = page.locator('.gpu__stage');
const seen = [];
for (let i = 0; i < 3; i++) {
  await tap(`.pick[data-i="${i}"]`);
  await page.waitForTimeout(700);
  const spec = await page.evaluate(() => [...document.querySelectorAll('.gpu__spec > div')]
    .map((d) => `${d.querySelector('dt').textContent}=${d.querySelector('dd').textContent}`));
  if (spec.length !== 8) problems.push(`card ${i} listed ${spec.length} spec rows, expected 8`);
  const fit = await page.textContent('.me__cardFit');
  if (!fit.trim()) problems.push(`card ${i} has no label on the fit button`);
  seen.push({ fit: fit.trim(), speed: spec.find((s) => s.startsWith('Rated speed=')), wear: spec.find((s) => s.startsWith('Desk wear=')) });

  // Two shots a beat apart: identical bytes mean the fans are not turning. Clipped out of a page
  // shot rather than taken off the locator, which waits for the element to hold still - under
  // software rendering a stage with a spinning fan in it never does. The stage has to be scrolled
  // into the viewport first: a clip outside it comes back as whatever is at those coordinates,
  // which is static, and reads as a dead preview.
  await page.$eval('.gpu__stage', (el) => el.scrollIntoView({ block: 'center' }));
  await page.waitForTimeout(350);
  const clip = await stage.boundingBox();
  const a = await page.screenshot({ clip });
  await page.waitForTimeout(420);
  const b = await page.screenshot({ clip });
  if (a.equals(b)) problems.push(`card ${i} preview never moved between frames`);
  if (a.length < 2000) problems.push(`card ${i} preview looks blank (${a.length} bytes)`);
  // Scoped past the statistics screen, which borrows the same sheet shell.
  if (shots) await page.screenshot({ path: `${shots}/card-${i}.png`, clip: await page.locator('.sheet:not(.statsheet) .sheet__box').boundingBox() });
}

// Rated speed has to climb across the three cards, or the boost is not reaching the figures.
const mhs = seen.map((s) => parseFloat(s.speed.replace(/[^\d.]/g, '')));
if (!(mhs[0] < mhs[1] && mhs[1] < mhs[2])) problems.push(`rated speed does not climb: ${seen.map((s) => s.speed).join(' / ')}`);

// Fitting the top card moves mining power and the share of the floor.
const before = await page.evaluate(() => ({
  power: document.querySelector('.me__power').textContent,
  share: document.querySelector('.me__share').textContent,
}));
await tap('.pick[data-i="2"]');
await tap('.me__cardFit');
await page.waitForTimeout(600);
const after = await page.evaluate(() => ({
  power: document.querySelector('.me__power').textContent,
  share: document.querySelector('.me__share').textContent,
  name: document.querySelector('.me__cardName').textContent,
  disabled: document.querySelector('.me__cardFit').disabled,
}));
if (after.power === before.power) problems.push(`fitting a card did not change mining power (${after.power})`);
if (after.share === before.share) problems.push(`fitting a card did not change the floor share (${after.share})`);
if (!/Arbiter/.test(after.name)) problems.push(`the fitted card still reads ${after.name}`);
if (!after.disabled) problems.push('the fit button stayed live on the card already fitted');

// Share PnL from your own sheet: a picture is drawn, and the post links back to this agent.
// Its label and the network share beside it, since the two once shared a class and swapped text.
const pnlLabel = (await page.textContent('.me__pnl')).trim();
if (pnlLabel !== 'Share PnL') problems.push(`My agent's share button reads "${pnlLabel}"`);
if (!/%/.test(await page.textContent('.me__share'))) problems.push('My agent\'s network share is blank');
await tap('.me__pnl');
let picture = '';
for (let waited = 0; waited < 15000 && !picture.startsWith('data:image/png'); waited += 300) {
  await page.waitForTimeout(300);
  picture = await page.evaluate(() => document.querySelector('.share__img').src);
}
if (picture.length < 20000) problems.push(`the PnL card looks blank (${picture.length} chars)`);
const post = decodeURIComponent(await page.getAttribute('.share__x', 'href'));
if (!/has made \+\$[\d,.]+ mining at Nine2Five/.test(post) || !/[?&]agent=\d+/.test(post)) problems.push(`the X post reads "${post}"`);

console.log(JSON.stringify({
  floor: `${floor.tagged}/${floor.agents} agents tagged`,
  sound: `${quiet.state} -> ${sound.state}, clock ${sound.time.toFixed(2)}s, ${sound.chords} chord(s), ${sound.room} room, ${uiSounds} ui, gain ${sound.gain.toFixed(5)}`,
  stats: `${sheet.agents.replace(/\s+/g, ' ')} agents, ${sheet.rows.cards} cards, ${sheet.rows.tiers} tiers, `
    + `${sheet.rows.sinks} sinks, ${sheet.barsDrawn}/${sheet.bars} bars drawn, card shares ${sheet.cardShare.toFixed(1)}%`,
  cards: seen.map((s) => `${s.fit} | ${s.speed} | ${s.wear}`),
  fitted: `${before.power} -> ${after.power}, share ${before.share} -> ${after.share}, ${after.name}`,
  share: `${Math.round(picture.length / 1024)}K picture, ${post.slice(0, 90)}`,
  problems,
}, null, 1));
await browser.close();
process.exit(problems.length ? 1 : 0);
