// Build the intro video: frames, subtitles, then mux.
//
//   .\video\tts.ps1          # first - speaks the narration and measures it
//   node video/probe.mjs     # optional - look at one frame per scene
//   node video/render.mjs    # then - this
//
// Frames are captured one at a time with the page's clock driven by hand rather than recorded in
// real time, so the output is identical on a fast machine and a slow one and every move lands on
// the word it belongs to.
//
// The brand faces are lifted out of landing/nine2five.html, which already carries them inlined as
// base64 from the single-file build. Nothing is fetched: this renders with no network at all.
import { chromium } from 'playwright';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { buildTimeline, ROOT, OUT, FPS, VO_LEAD, CHROME } from './timeline.mjs';

const FRAMES = join(OUT, 'frames');
const { script, outroVo, gap, timeline } = buildTimeline();
const { total, lines } = timeline;

writeFileSync(join(OUT, 'timeline.json'), `${JSON.stringify(timeline, null, 2)}\n`);

console.log(`intro   0.00 - ${timeline.intro.end.toFixed(2)}`);
lines.forEach((l, i) => console.log(`${String(i).padStart(2, '0')} ${l.scene.padEnd(10)} ${l.vo.toFixed(2)} - ${l.voEnd.toFixed(2)}`));
console.log(`outro   ${timeline.outro.start.toFixed(2)} - ${total.toFixed(2)}   (gap ${gap.toFixed(3)}s)`);

// --- subtitles --------------------------------------------------------------
// Shipped as a sidecar as well as drawn into the frames: the burn-in is what makes the video work
// muted in a feed, the file is what a platform wants for its own captions and for search.
const stamp = (s) => {
  const ms = Math.round(s * 1000);
  const pad = (n, w = 2) => String(n).padStart(w, '0');
  return `${pad(Math.floor(ms / 3600000))}:${pad(Math.floor(ms / 60000) % 60)}:${pad(Math.floor(ms / 1000) % 60)},${pad(ms % 1000, 3)}`;
};
const cues = [
  ...lines.map((l) => ({ from: l.vo, to: l.voEnd, text: l.sub })),
  { from: timeline.outro.start + VO_LEAD, to: timeline.outro.start + VO_LEAD + outroVo, text: script.outro.line },
];
writeFileSync(
  join(OUT, 'nine2five-intro.srt'),
  `${cues.map((c, i) => `${i + 1}\n${stamp(c.from)} --> ${stamp(c.to)}\n${c.text}`).join('\n\n')}\n`,
);

// --- frames -----------------------------------------------------------------
const faces = readFileSync(join(ROOT, 'landing/nine2five.html'), 'utf8').match(/@font-face\s*\{[^}]*\}/g);
if (!faces?.length) throw new Error('No @font-face rules in landing/nine2five.html - run npm run landing');
console.log(`\n${faces.length} brand faces inlined, no network needed`);

// --mux reuses the frames already on disk. The capture is four minutes and the mux is seconds, so
// a change to the audio or the encode should not cost a re-render.
const reuse = process.argv.includes('--mux');
if (reuse && !readdirSync(OUT).includes('frames')) throw new Error('--mux given but video/out/frames is gone');

if (!reuse) {
rmSync(FRAMES, { recursive: true, force: true });
mkdirSync(FRAMES, { recursive: true });

const browser = await chromium.launch(CHROME);
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
await page.goto(pathToFileURL(join(ROOT, 'video/scene.html')).href);
await page.addStyleTag({ content: faces.join('\n') });
await page.evaluate((t) => { window.TIMELINE = t; }, timeline);
await page.evaluate(() => document.fonts.ready);

const count = Math.round(total * FPS);
const started = Date.now();
for (let f = 0; f < count; f++) {
  await page.evaluate((t) => window.renderFrame(t), f / FPS);
  await page.screenshot({ path: join(FRAMES, `f${String(f).padStart(5, '0')}.png`) });
  if (f % 150 === 0 && f) {
    const per = (Date.now() - started) / f;
    console.log(`  ${f}/${count}  ~${Math.round((count - f) * per / 1000)}s left`);
  }
}
await browser.close();
console.log(`${count} frames in ${Math.round((Date.now() - started) / 1000)}s`);
} else {
  console.log(`reusing ${readdirSync(FRAMES).length} frames already rendered`);
}

// --- mux --------------------------------------------------------------------
// Each take is delayed to its own start rather than concatenated with padding, so re-recording one
// line cannot shift everything after it.
const voFiles = readdirSync(OUT).filter((f) => /^vo_\d+\.wav$/.test(f)).sort();
const starts = [...lines.map((l) => l.vo), timeline.outro.start + VO_LEAD];
if (voFiles.length !== starts.length) throw new Error(`${voFiles.length} takes on disk, ${starts.length} slots in the timeline`);

const ff = (args) => execFileSync('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error', ...args], { stdio: 'inherit' });

console.log('mixing the voice track');
const delays = voFiles.map((_, i) => {
  const ms = Math.round(starts[i] * 1000);
  return `[${i}:a]adelay=${ms}|${ms}[a${i}]`;
}).join(';');
// apad then -t: amix ends with its longest input, which is the outro line finishing at ~58s, and
// -shortest would then crop the last seconds of picture off the encode. Pad to silence first so the
// track is exactly as long as the frames are.
ff([
  ...voFiles.flatMap((f) => ['-i', join(OUT, f)]),
  '-filter_complex',
  `${delays};${voFiles.map((_, i) => `[a${i}]`).join('')}amix=inputs=${voFiles.length}:normalize=0[mixed];[mixed]apad[out]`,
  '-map', '[out]', '-ar', '48000', '-ac', '2', '-t', String(total), join(OUT, 'voice.wav'),
]);

console.log('encoding');
const mp4 = join(OUT, 'nine2five-intro.mp4');
ff([
  '-framerate', String(FPS), '-i', join(FRAMES, 'f%05d.png'), '-i', join(OUT, 'voice.wav'),
  '-c:v', 'libx264', '-preset', 'slow', '-crf', '18', '-pix_fmt', 'yuv420p',
  '-c:a', 'aac', '-b:a', '192k', '-shortest', '-movflags', '+faststart', mp4,
]);

if (process.argv.includes('--clean')) rmSync(FRAMES, { recursive: true, force: true });

const seconds = Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration',
  '-of', 'csv=p=0', mp4]).toString().trim());
// A short file means the audio ran out before the picture did and -shortest cropped the tail.
if (Math.abs(seconds - total) > 0.25) throw new Error(`encoded ${seconds.toFixed(2)}s, wanted ${total}s`);

const probe = execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration,size,bit_rate',
  '-of', 'default=nw=1', mp4]).toString().trim().replace(/\n/g, '  ');
console.log(`\n${mp4}\n${probe}`);
console.log(join(OUT, 'nine2five-intro.srt'));
if (!process.argv.includes('--clean')) console.log(`\nframes kept - re-mux with: node video/render.mjs --mux`);
