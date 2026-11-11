// When every scene starts and how long the voice holds it.
//
// Shared by render.mjs and probe.mjs so a frame previewed at 18.4s is the same frame the encode
// writes at 18.4s. Built from the measured takes in out/durations.json, never from estimates.
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

export const ROOT = resolve(import.meta.dirname, '..');
export const OUT = join(ROOT, 'video/out');
export const FPS = 30;

// The installed Chrome, the way every check-*.mjs in this repo launches: Playwright's own bundled
// browser was never downloaded here, and there is no reason to fetch a second one.
export const CHROME = { executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe' };

// Fixed ends, so the derived value is the breath between sentences. If the narration ever grows
// enough to squeeze it below GAP_MIN the ends give way instead of the pacing. A cut whose logo
// animation needs longer than this overrides them in its own script.json.
const INTRO = 2.8;
const OUTRO = 3.6;
const GAP_MIN = 0.12;
export const VO_LEAD = 0.35;   // the outro word lands before the voice says it

/// Tolerates a byte order mark, which is what Windows PowerShell leaves on a file it writes.
const readJson = (p) => JSON.parse(readFileSync(p, 'utf8').replace(/^﻿/, ''));

/// `variant` is the filename prefix of a cut: '' is the original, 'fun-' is the game-style one.
/// Everything a cut owns - script, takes, scene page, encode - is named with it, so two cuts can
/// live in one video/out without either overwriting the other's takes.
export function buildTimeline(variant = '') {
  const script = readJson(join(ROOT, `video/${variant}script.json`));
  const durations = readJson(join(OUT, `${variant}durations.json`)).map((d) => d.seconds);

  if (durations.length !== script.lines.length + 1) {
    throw new Error(`${durations.length} takes for ${script.lines.length} lines plus the outro - re-run video/tts.ps1`);
  }

  const total = script.target;
  const voice = durations.slice(0, -1);
  const outroVo = durations[durations.length - 1];
  const spoken = voice.reduce((a, b) => a + b, 0);
  const gaps = voice.length;   // one after each line, the last leading into the outro

  let intro = script.introSeconds ?? INTRO;
  let outro = script.outroSeconds ?? OUTRO;
  let gap = (total - outro - spoken - intro) / gaps;
  if (gap < GAP_MIN) {
    // Give the ends back until the sentences can breathe.
    const slack = total - outro - spoken - GAP_MIN * gaps;
    if (slack < 0.6) throw new Error(`${spoken.toFixed(1)}s of narration will not fit in ${total}s - cut a line`);
    intro = Math.max(0.6, slack * 0.45);
    outro = Math.max(1.6, slack - intro);
    gap = (total - outro - spoken - intro) / gaps;
  }

  const lines = [];
  let cursor = intro;
  script.lines.forEach((l, i) => {
    const vo = cursor;
    const voEnd = vo + voice[i];
    cursor = voEnd + gap;
    lines.push({ scene: l.scene, sub: l.sub, start: vo, end: cursor, vo, voEnd });
  });

  return {
    script,
    outroVo,
    gap,
    timeline: {
      total,
      intro: { end: intro, ...script.intro },
      outro: { start: cursor, ...script.outro },
      lines,
    },
  };
}
