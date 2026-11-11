// The music and the sound effects for a cut, rendered to one WAV.
//
//   node video/audio.mjs --variant fun     # the trailer
//   node video/audio.mjs --variant tut     # the tutorial
//
// Synthesised, not sampled: there is no music file to licence, nothing to clear, and the whole bed
// is reproducible from this file. It is rendered through an OfflineAudioContext inside the same
// headless Chrome that draws the frames, which means WebAudio's own oscillators and filters do the
// work - the alternative was writing a PCM mixer by hand in node, and this is the same sound for a
// tenth of the code.
//
// Offline, not realtime: an OfflineAudioContext computes faster than it plays and, more to the
// point, computes the *same* thing every run. The noise is seeded for the same reason.
//
// The effects are not placed from a list kept here. The cut's scene page owns the beats - it is the
// thing that knows when a chip lands or a stamp hits - and exports them through window.audioCues().
// Audio and picture therefore cannot drift apart: both read the one timeline, and the page that
// draws the hit is the page that asks for the sound.
import { chromium } from 'playwright';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { buildTimeline, ROOT, OUT, CHROME } from './timeline.mjs';

const vi = process.argv.indexOf('--variant');
if (vi < 0) throw new Error('which cut? node video/audio.mjs --variant fun|tut');
const V = `${process.argv[vi + 1]}-`;

const { timeline } = buildTimeline(V);

const browser = await chromium.launch(CHROME);
const page = await browser.newPage();
await page.goto(pathToFileURL(join(ROOT, `video/${V}scene.html`)).href);

const cues = await page.evaluate((t) => window.audioCues(t), timeline);
console.log(`${cues.length} effect cues from the scene page`);

const b64 = await page.evaluate(render, { total: timeline.total, cues, timeline });
await browser.close();

const wav = join(OUT, `${V}audio.wav`);
writeFileSync(wav, Buffer.from(b64, 'base64'));
console.log(`${wav}  ${(Buffer.from(b64, 'base64').length / 1024 / 1024).toFixed(1)} MB`);

// ---------------------------------------------------------------------------
// Everything below runs inside the page, not in node.
function render({ total, cues, timeline }) {
  const SR = 48000;
  const BPM = 126;
  const beat = 60 / BPM;
  const bar = beat * 4;
  const ctx = new OfflineAudioContext(2, Math.ceil(total * SR), SR);
  const hz = (m) => 440 * 2 ** ((m - 69) / 12);

  // --- busses -------------------------------------------------------------
  // The music sits well under the effects, and both sit under the voice, which is mixed in later
  // by ffmpeg with a sidechain so the bed ducks itself whenever she speaks.
  const master = ctx.createGain();
  master.gain.value = 0.9;
  master.connect(ctx.destination);

  const musicBus = ctx.createGain();
  musicBus.gain.value = 0.30;
  const musicTone = ctx.createBiquadFilter();  // the lever the tense section pulls down
  musicTone.type = 'lowpass';
  musicTone.frequency.value = 16000;
  musicTone.connect(musicBus).connect(master);

  const sfxBus = ctx.createGain();
  sfxBus.gain.value = 0.5;
  sfxBus.connect(master);

  // A short slapback on the effects only. Without it every pop sounds like it happened inside your
  // head rather than in a room with an office in it.
  const echo = ctx.createDelay(0.5);
  echo.delayTime.value = 0.13;
  const echoBack = ctx.createGain();
  echoBack.gain.value = 0.22;
  const echoWet = ctx.createGain();
  echoWet.gain.value = 0.3;
  echo.connect(echoBack).connect(echo);
  echo.connect(echoWet).connect(master);

  // --- seeded noise -------------------------------------------------------
  // mulberry32, the generator agents.js already uses. Math.random would make every render of this
  // file a different file, which is the one thing the whole pipeline is built to avoid.
  let a = 0x9e3779b9;
  const rnd = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const noiseBuf = ctx.createBuffer(1, SR * 2, SR);
  { const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = rnd() * 2 - 1; }
  const noise = () => { const s = ctx.createBufferSource(); s.buffer = noiseBuf; return s; };
  // A different slice of the same buffer per hit, picked from the hit's own time, so two snares in
  // a row are not bit-identical but the file still renders the same way twice.
  const slice = (at) => (at * 7.13) % 1.8;

  // 25% duty pulse - the square that reads as "game" rather than as "test tone".
  const pulse = (duty) => {
    const n = 28;
    const real = new Float32Array(n);
    const imag = new Float32Array(n);
    for (let k = 1; k < n; k++) imag[k] = (2 / (k * Math.PI)) * Math.sin(Math.PI * k * duty);
    return ctx.createPeriodicWave(real, imag);
  };
  const PULSE25 = pulse(0.25);
  const PULSE12 = pulse(0.125);

  // --- one voice ----------------------------------------------------------
  function tone({ midi, at, dur, wave = 'square', gain = 0.2, pan = 0, atk = 0.004, rel = 0.05,
    bus = musicTone, slideTo = null, detune = 0, send = 0 }) {
    if (at >= total) return;
    const o = ctx.createOscillator();
    if (typeof wave === 'string') o.type = wave; else o.setPeriodicWave(wave);
    o.frequency.setValueAtTime(hz(midi), at);
    if (slideTo != null) o.frequency.exponentialRampToValueAtTime(hz(slideTo), at + dur);
    o.detune.value = detune;
    const g = ctx.createGain();
    const hold = Math.max(atk + 0.001, dur - rel);
    g.gain.setValueAtTime(0.0001, at);
    g.gain.linearRampToValueAtTime(gain, at + atk);
    g.gain.setValueAtTime(gain, at + hold);
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    const p = ctx.createStereoPanner();
    p.pan.value = pan;
    o.connect(g).connect(p).connect(bus);
    if (send) { const s = ctx.createGain(); s.gain.value = send; p.connect(s).connect(echo); }
    o.start(at);
    o.stop(at + dur + 0.02);
  }

  function hitNoise({ at, dur, gain, type = 'highpass', freq = 7000, q = 1, bus = musicTone, sweepTo = null, send = 0 }) {
    if (at >= total) return;
    const s = noise();
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(freq, at);
    if (sweepTo != null) f.frequency.exponentialRampToValueAtTime(sweepTo, at + dur);
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, at);
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    s.connect(f).connect(g).connect(bus);
    if (send) { const sg = ctx.createGain(); sg.gain.value = send; g.connect(sg).connect(echo); }
    s.start(at, slice(at));
    s.stop(at + dur + 0.02);
  }

  // --- drums --------------------------------------------------------------
  const kick = (at, gain = 0.95) => {
    if (at >= total) return;
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(170, at);
    o.frequency.exponentialRampToValueAtTime(44, at + 0.1);
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, at);
    g.gain.exponentialRampToValueAtTime(0.0001, at + 0.25);
    o.connect(g).connect(musicTone);
    o.start(at);
    o.stop(at + 0.28);
  };
  const snare = (at, gain = 0.42) => {
    hitNoise({ at, dur: 0.14, gain, type: 'bandpass', freq: 1900, q: 0.7 });
    tone({ midi: 48, at, dur: 0.08, wave: 'triangle', gain: gain * 0.55, rel: 0.07 });
  };
  const hat = (at, gain = 0.1, open = false) =>
    hitNoise({ at, dur: open ? 0.14 : 0.03, gain, type: 'highpass', freq: 8200 });

  // --- the arrangement ----------------------------------------------------
  // One bar per chord, so the loop turns over fast enough to feel like a game and not like a lift.
  const PROG = [
    { root: 48, chord: [60, 64, 67] },   // C
    { root: 43, chord: [59, 62, 67] },   // G
    { root: 45, chord: [60, 64, 69] },   // Am
    { root: 41, chord: [60, 65, 69] },   // F
  ];
  const BASS = [0, 0, 12, 0, 0, 12, 0, 7];        // eighths, scale offsets from the root
  // A four-bar hook over the progression: [beat within the phrase, note, length in beats]
  const MEL = [
    [0, 72, 0.5], [0.5, 76, 0.5], [1, 79, 1], [2, 76, 0.5], [2.5, 72, 0.5], [3, 74, 0.75],
    [4, 74, 0.5], [4.5, 79, 0.5], [5, 83, 1], [6, 79, 0.5], [6.5, 74, 0.5], [7, 71, 0.75],
    [8, 72, 0.5], [8.5, 76, 0.5], [9, 81, 1], [10, 79, 0.5], [10.5, 76, 0.5], [11, 72, 0.75],
    [12, 77, 0.5], [12.5, 74, 0.5], [13, 72, 1], [14, 69, 0.5], [14.5, 72, 0.5], [15, 65, 0.75],
  ];

  const introEnd = timeline.intro.end;
  const outroAt = timeline.outro.start;
  const wear = timeline.lines.find((l) => l.scene === 'wear');
  // Beat zero is placed so the groove starts on the logo hit rather than at t=0: the riser leads
  // into it, which is what makes the intro land instead of merely stopping.
  const t0 = introEnd;

  for (let b = 0; ; b++) {
    const at = t0 + b * bar;
    if (at >= total) break;
    const p = PROG[b % 4];
    const phrase = b % 4;
    // The wear line is the one bad-news beat in the piece, so the music takes the lead away and
    // closes the filter rather than carrying on cheerfully underneath a warning.
    const tense = wear && at + bar > wear.start - 0.3 && at < wear.voEnd;
    const ending = at >= outroAt - bar * 0.5;

    if (ending) {
      // One last chord, held, and then nothing but the room.
      if (at >= outroAt - bar * 0.5 && at < outroAt + bar) {
        kick(outroAt, 1);
        for (const n of [60, 64, 67, 72]) tone({ midi: n, at: outroAt, dur: 2.2, wave: PULSE25, gain: 0.11, atk: 0.01, rel: 1.8, send: 0.25 });
        tone({ midi: 36, at: outroAt, dur: 2.4, wave: 'triangle', gain: 0.3, atk: 0.01, rel: 2 });
      }
      continue;
    }

    // bass: straight eighths, the engine of the whole thing
    for (let i = 0; i < 8; i++) {
      tone({ midi: p.root + BASS[i], at: at + i * beat / 2, dur: beat * 0.44, wave: 'triangle', gain: 0.34 });
    }
    // drums
    kick(at);
    kick(at + beat * 2);
    if (!tense) kick(at + beat * 2.75, 0.6);
    snare(at + beat);
    snare(at + beat * 3);
    for (let i = 0; i < 8; i++) hat(at + i * beat / 2, i % 2 ? 0.13 : 0.07, i === 7);

    // chord arpeggio, sixteenths, quiet and panned right
    if (!tense) {
      for (let i = 0; i < 16; i++) {
        const n = p.chord[i % 3] + (i >= 8 ? 12 : 0);
        tone({ midi: n, at: at + i * beat / 4, dur: beat * 0.2, wave: PULSE12, gain: 0.05, pan: 0.45, send: 0.18 });
      }
    }
    // chord pad, holding under everything
    for (const n of p.chord) {
      tone({ midi: n - 12, at, dur: bar * 0.95, wave: 'sawtooth', gain: tense ? 0.05 : 0.035, atk: 0.06, rel: 0.4, pan: -0.25 });
    }
    // the hook, once the groove has had a bar to establish itself
    if (!tense && b >= 2) {
      for (const [off, n, len] of MEL) {
        if (Math.floor(off / 4) !== phrase) continue;
        tone({ midi: n, at: at + (off % 4) * beat, dur: len * beat * 0.92, wave: PULSE25, gain: 0.1, pan: -0.12, send: 0.2 });
      }
    }
  }

  // --- the intro riser ----------------------------------------------------
  // Nothing but this before the logo lands, so the first thing the piece does is lean forward.
  {
    const o = ctx.createOscillator();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(hz(36), 0.15);
    o.frequency.exponentialRampToValueAtTime(hz(72), introEnd);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, 0.15);
    g.gain.exponentialRampToValueAtTime(0.14, introEnd - 0.05);
    g.gain.exponentialRampToValueAtTime(0.0001, introEnd + 0.12);
    o.connect(g).connect(musicTone);
    o.start(0.15);
    o.stop(introEnd + 0.2);
    hitNoise({ at: 0.15, dur: introEnd - 0.2, gain: 0.1, type: 'bandpass', freq: 400, sweepTo: 6000, q: 1.2 });
  }

  // --- the effects --------------------------------------------------------
  const SFX = {
    pop: (at, v) => {
      tone({ midi: 79, at, dur: 0.085, wave: 'sine', gain: 0.42 * v, slideTo: 93, bus: sfxBus, atk: 0.002, rel: 0.06, send: 0.12 });
      hitNoise({ at, dur: 0.022, gain: 0.1 * v, freq: 5000, bus: sfxBus });
    },
    tick: (at, v) => hitNoise({ at, dur: 0.025, gain: 0.16 * v, freq: 6500, bus: sfxBus }),
    click: (at, v) => {
      tone({ midi: 72, at, dur: 0.045, wave: 'square', gain: 0.2 * v, bus: sfxBus, rel: 0.03 });
      hitNoise({ at, dur: 0.03, gain: 0.14 * v, freq: 3800, bus: sfxBus });
    },
    coin: (at, v) => {
      tone({ midi: 83, at, dur: 0.075, wave: PULSE25, gain: 0.3 * v, bus: sfxBus, rel: 0.01, send: 0.2 });
      tone({ midi: 90, at: at + 0.075, dur: 0.34, wave: PULSE25, gain: 0.3 * v, bus: sfxBus, rel: 0.3, send: 0.25 });
    },
    whoosh: (at, v) => hitNoise({ at, dur: 0.42, gain: 0.3 * v, type: 'bandpass', freq: 380, sweepTo: 4800, q: 1.1, bus: sfxBus, send: 0.15 }),
    swipe: (at, v) => hitNoise({ at, dur: 0.3, gain: 0.26 * v, type: 'bandpass', freq: 5200, sweepTo: 500, q: 1.1, bus: sfxBus }),
    stamp: (at, v) => {
      tone({ midi: 43, at, dur: 0.17, wave: 'sine', gain: 0.6 * v, slideTo: 26, bus: sfxBus, atk: 0.001, rel: 0.13 });
      hitNoise({ at, dur: 0.1, gain: 0.3 * v, type: 'bandpass', freq: 1400, q: 0.6, bus: sfxBus, send: 0.2 });
    },
    unlock: (at, v) => {
      [72, 76, 79, 84].forEach((n, i) =>
        tone({ midi: n, at: at + i * 0.055, dur: i === 3 ? 0.3 : 0.07, wave: PULSE25, gain: 0.26 * v, bus: sfxBus, rel: i === 3 ? 0.26 : 0.03, send: 0.2 }));
    },
    alert: (at, v) => {
      tone({ midi: 80, at, dur: 0.13, wave: 'square', gain: 0.26 * v, bus: sfxBus, rel: 0.04 });
      tone({ midi: 74, at: at + 0.14, dur: 0.22, wave: 'square', gain: 0.26 * v, bus: sfxBus, rel: 0.12 });
    },
    sparkle: (at, v) => {
      [84, 88, 91, 93, 96, 91].forEach((n, i) =>
        tone({ midi: n, at: at + i * 0.065, dur: 0.3, wave: PULSE12, gain: 0.16 * v, bus: sfxBus, pan: i % 2 ? 0.4 : -0.4, rel: 0.26, send: 0.35 }));
    },
    boom: (at, v) => {
      tone({ midi: 36, at, dur: 0.9, wave: 'sine', gain: 0.75 * v, slideTo: 22, bus: sfxBus, atk: 0.002, rel: 0.75 });
      hitNoise({ at, dur: 0.5, gain: 0.26 * v, type: 'lowpass', freq: 2200, sweepTo: 300, bus: sfxBus, send: 0.3 });
    },
  };

  let placed = 0;
  for (const { at, sfx, v = 1 } of cues) {
    const f = SFX[sfx];
    if (!f) throw new Error(`the scene page asked for an effect that does not exist: ${sfx}`);
    if (at < total) { f(at, v); placed++; }
  }

  // --- render and wrap as a WAV ------------------------------------------
  return ctx.startRendering().then((buf) => {
    const n = buf.length;
    const L = buf.getChannelData(0);
    const R = buf.getChannelData(1);
    const bytes = new Uint8Array(44 + n * 4);
    const dv = new DataView(bytes.buffer);
    const tag = (off, s) => { for (let i = 0; i < s.length; i++) dv.setUint8(off + i, s.charCodeAt(i)); };
    tag(0, 'RIFF');
    dv.setUint32(4, 36 + n * 4, true);
    tag(8, 'WAVEfmt ');
    dv.setUint32(16, 16, true);
    dv.setUint16(20, 1, true);          // PCM
    dv.setUint16(22, 2, true);          // stereo
    dv.setUint32(24, SR, true);
    dv.setUint32(28, SR * 4, true);
    dv.setUint16(32, 4, true);
    dv.setUint16(34, 16, true);
    tag(36, 'data');
    dv.setUint32(40, n * 4, true);
    for (let i = 0; i < n; i++) {
      // Clamped rather than wrapped: a sample over 1.0 that wraps is a loud click, and one bad
      // click in a sixty second piece is the only thing anybody will hear.
      const l = Math.max(-1, Math.min(1, L[i]));
      const r = Math.max(-1, Math.min(1, R[i]));
      dv.setInt16(44 + i * 4, l * 32767, true);
      dv.setInt16(46 + i * 4, r * 32767, true);
    }
    // Chunked: String.fromCharCode(...wholeArray) blows the argument limit on a file this size.
    let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    console.log(`placed ${placed} cues`);
    return btoa(s);
  });
}
