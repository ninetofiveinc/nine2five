// Build a video: frames, subtitles, then mux.
//
//   .\video\tts.ps1                      # first - speaks the narration and measures it
//   node video/probe.mjs                 # optional - look at one frame per scene
//   node video/render.mjs                # then - this
//
//   .\video\tts.ps1 -Variant fun         # the game-style cut instead
//   node video/audio.mjs --variant fun   # its music and effects
//   node video/render.mjs --variant fun
//
// Frames are captured one at a time with the page's clock driven by hand rather than recorded in
// real time, so the output is identical on a fast machine and a slow one and every move lands on
// the word it belongs to.
//
// The brand faces are lifted out of landing/nine2five.html, which already carries them inlined as
// base64 from the single-file build, and any art the script names is inlined the same way. Nothing
// is fetched: this renders with no network at all.
import { chromium } from 'playwright';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { buildTimeline, ROOT, OUT, FPS, VO_LEAD, CHROME } from './timeline.mjs';

// A cut is a filename prefix. '' is the original explainer, 'fun-' the game-style one, 'tut-' the
// tutorial; everything each cut owns is named with it so they can share video/out without colliding.
const vi = process.argv.indexOf('--variant');
const V = vi > 0 ? `${process.argv[vi + 1]}-` : '';

const FRAMES = join(OUT, `${V}frames`);
const { script, outroVo, gap, timeline } = buildTimeline(V);
const { total, lines } = timeline;
const name = script.out ?? 'nine2five-intro';

writeFileSync(join(OUT, `${V}timeline.json`), `${JSON.stringify(timeline, null, 2)}\n`);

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
  join(OUT, `${name}.srt`),
  `${cues.map((c, i) => `${i + 1}\n${stamp(c.from)} --> ${stamp(c.to)}\n${c.text}`).join('\n\n')}\n`,
);

// --- frames -----------------------------------------------------------------
const faces = readFileSync(join(ROOT, 'landing/nine2five.html'), 'utf8').match(/@font-face\s*\{[^}]*\}/g);
if (!faces?.length) throw new Error('No @font-face rules in landing/nine2five.html - run npm run landing');
console.log(`\n${faces.length} brand faces inlined, no network needed`);

// Art named by the script, inlined the same way the faces are. A file:// page can be refused its
// own siblings depending on how Chrome was started; a data URI cannot be, and it keeps the promise
// that a render touches no network.
const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', svg: 'image/svg+xml' };
const art = {};
for (const [key, rel] of Object.entries(script.art ?? {})) {
  const file = join(ROOT, rel);
  if (!existsSync(file)) throw new Error(`${rel} is missing - ${key} has nothing to draw (video/grab-office.mjs makes the office shots)`);
  const ext = rel.split('.').pop().toLowerCase();
  if (!MIME[ext]) throw new Error(`no mime type known for ${rel}`);
  art[key] = `data:${MIME[ext]};base64,${readFileSync(file).toString('base64')}`;
}
if (Object.keys(art).length) {
  const mb = Object.values(art).reduce((a, s) => a + s.length, 0) / 1024 / 1024;
  console.log(`${Object.keys(art).length} art files inlined (${mb.toFixed(1)} MB)`);
}

// --mux reuses the frames already on disk. The capture is four minutes and the mux is seconds, so
// a change to the audio or the encode should not cost a re-render.
const reuse = process.argv.includes('--mux');
if (reuse && !existsSync(FRAMES)) throw new Error(`--mux given but ${FRAMES} is gone`);

if (!reuse) {
  rmSync(FRAMES, { recursive: true, force: true });
  mkdirSync(FRAMES, { recursive: true });

  const browser = await chromium.launch(CHROME);
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
  await page.goto(pathToFileURL(join(ROOT, `video/${V}scene.html`)).href);
  await page.addStyleTag({ content: faces.join('\n') });
  await page.evaluate(({ t, a }) => { window.TIMELINE = t; window.ART = a; }, { t: timeline, a: art });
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
const voFiles = readdirSync(OUT).filter((f) => f.startsWith(`${V}vo_`) && f.endsWith('.wav')).sort();
const starts = [...lines.map((l) => l.vo), timeline.outro.start + VO_LEAD];
if (voFiles.length !== starts.length) throw new Error(`${voFiles.length} takes on disk, ${starts.length} slots in the timeline`);

const ff = (args) => execFileSync('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error', ...args], { stdio: 'inherit' });

console.log('mixing the voice track');
const delays = voFiles.map((_, i) => {
  const ms = Math.round(starts[i] * 1000);
  return `[${i}:a]adelay=${ms}|${ms}[a${i}]`;
}).join(';');
// apad then -t: amix ends with its longest input, which is the outro line finishing a second or two
// short of the end, and -shortest would then crop the last seconds of picture off the encode. Pad
// to silence first so the track is exactly as long as the frames are.
const voice = join(OUT, `${V}voice.wav`);
ff([
  ...voFiles.flatMap((f) => ['-i', join(OUT, f)]),
  '-filter_complex',
  `${delays};${voFiles.map((_, i) => `[a${i}]`).join('')}amix=inputs=${voFiles.length}:normalize=0[mixed];[mixed]apad[out]`,
  '-map', '[out]', '-ar', '48000', '-ac', '2', '-t', String(total), voice,
]);

// A cut with music and effects mixes them under the voice and lets the voice duck them. Without the
// sidechain the bed has to be mixed so quietly to stay out of her way that it stops being music;
// with it, the bed can sit up where you can hear it and still get out of the way of every line.
const bed = join(OUT, `${V}audio.wav`);
let track = voice;
if (existsSync(bed)) {
  console.log('ducking the music under the voice');
  track = join(OUT, `${V}mix.wav`);
  ff([
    '-i', voice, '-i', bed,
    '-filter_complex',
    '[0:a]asplit=2[vmix][vkey];'
    + '[1:a][vkey]sidechaincompress=threshold=0.03:ratio=6:attack=15:release=320[duck];'
    + '[vmix][duck]amix=inputs=2:normalize=0[out]',
    '-map', '[out]', '-ar', '48000', '-ac', '2', '-t', String(total), track,
  ]);
}

console.log('encoding');
const mp4 = join(OUT, `${name}.mp4`);
ff([
  '-framerate', String(FPS), '-i', join(FRAMES, 'f%05d.png'), '-i', track,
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
console.log(join(OUT, `${name}.srt`));
if (!process.argv.includes('--clean')) console.log(`\nframes kept - re-mux with: node video/render.mjs${V ? ` --variant ${V.slice(0, -1)}` : ''} --mux`);
