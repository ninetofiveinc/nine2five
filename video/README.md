# The videos

Three cuts of the same protocol, 1920×1080 at 30fps. English narration, English subtitles burned
into the picture and shipped again as a sidecar `.srt`.

| Cut | Length | Files | What it is |
| --- | --- | --- | --- |
| **explainer** | 60s | `script.json`, `scene.html` | Light, paper, typographic. Says what the protocol does. |
| **fun** | 60s | `fun-script.json`, `fun-scene.html` | Dark, game-trailer. Logo intro and outro, real app art, music and sound effects. |
| **tut** | 84s | `tut-script.json`, `tut-scene.html` | How to play, in eight steps. Each step is a photograph of the real panel beside what it does. |

```powershell
# the explainer
.\video\tts.ps1
node video/probe.mjs
node video/render.mjs

# the fun cut
npm run dev                          # only when re-shooting the app; the art is kept on disk
node video/grab-office.mjs
.\video\tts.ps1 -Variant fun
node video/audio.mjs --variant fun   # music and effects -> fun-audio.wav
node video/probe.mjs --variant fun
node video/render.mjs --variant fun

# the tutorial
npm run dev
node video/grab-ui.mjs               # the eight panels -> out/art/ui-*.png
.\video\tts.ps1 -Variant tut
node video/audio.mjs --variant tut
node video/probe.mjs --variant tut
node video/render.mjs --variant tut
```

Everything lands in `video/out/` (gitignored). A cut's files are all prefixed with its variant, so
no two ever overwrite each other's takes.

| File | What |
| --- | --- |
| `nine2five-tutorial.mp4` | the video, subtitles burned in |
| `nine2five-tutorial.srt` | the same subtitles as a sidecar, for YouTube and the like |
| `tut-voice.wav` / `tut-audio.wav` / `tut-mix.wav` | narration, the bed, and the two mixed |
| `tut-timeline.json` | what the encode actually used, for debugging a mis-timed scene |

## How it is put together

**The voice comes first, and everything else follows it.** `tts.ps1` speaks each line, writes
`<variant>vo_NN.wav`, and measures each one with ffprobe. `timeline.mjs` then lays the scenes out
against those measured lengths — the intro and outro are fixed by the script, and the gap between
sentences is whatever is left over to reach exactly 60 seconds. Nothing is keyframed by hand, so
rewriting a line of narration re-times the piece correctly on the next run.

**No real-time recording.** The scene pages have no CSS transitions, no `requestAnimationFrame` and
no `Date.now()`: every value on screen is a pure function of a time passed in from outside.
`render.mjs` calls `renderFrame(t)` for each of the 1,800 frames and screenshots it. A slow machine
produces the same file as a fast one, and the motion lands on the word it belongs to.

**Offline.** The brand faces are pulled out of `landing/nine2five.html`, which already carries them
base64-inlined from the single-file build. Any art named in a script's `art` map is inlined the same
way. Nothing is fetched at render time.

**The app is photographed, never redrawn.** `grab-office.mjs` shoots the floor and `grab-ui.mjs`
shoots the eight panels the tutorial teaches, both against the running dev server. They are element
screenshots at `deviceScaleFactor` 2, so a panel drawn at its own pixel width in the video is twice
the size it is in the app and comfortably readable at 1080p. A mock-up would drift from the product
the first time a button changed; these go stale visibly, and re-shooting is one command.

`grab-ui.mjs` measures as well as photographs: anything sticking out of the element being shot is
reported, because a row that runs past the crop edge arrives in the video guillotined. It found two
real bugs in the app the first time it ran — a spec grid built on `1fr` instead of `minmax(0, 1fr)`,
which pushed its right column out of the panel, and a `×` that had been double-encoded to `Ã—`.

### The voice

`voice` in the script names either a Piper model or a Windows SAPI voice, and `tts.ps1` works out
which from what is installed.

**Piper** is a small neural TTS that runs entirely on this machine — no API key, no account, nothing
leaves the room, and the same text gives the same wave every time. It is the one that sounds like a
person, and it is not in the repo because it is ~80 MB. Install it once:

```powershell
$d = 'video\.piper'
mkdir $d
curl.exe -sSL -o "$d\piper.zip" https://github.com/rhasspy/piper/releases/download/2023.11.14-2/piper_windows_amd64.zip
Expand-Archive "$d\piper.zip" -DestinationPath $d
curl.exe -sSL -o "$d\piper\en_US-amy-medium.onnx"      https://huggingface.co/rhasspy/piper-voices/resolve/v1.0.0/en/en_US/amy/medium/en_US-amy-medium.onnx
curl.exe -sSL -o "$d\piper\en_US-amy-medium.onnx.json" https://huggingface.co/rhasspy/piper-voices/resolve/v1.0.0/en/en_US/amy/medium/en_US-amy-medium.onnx.json
```

**Take the config from `v1.0.0`, not from `main`.** The binary above is the last standalone Windows
release and expects every key in the model's `phoneme_id_map` to be one codepoint. The configs on
`main` have since been rewritten with multi-codepoint diphthong keys like `"aɪ"`, and piper refuses
them on the first line it has to speak:

```
[piper] [error] "aɪ" is not a single codepoint (ids=161,)
```

Only the small `.json` differs; the `.onnx` weights are the same file either way.

Other voices live under the same tree — `en_US-hfc_female-medium` is clearer and more neutral than
Amy, `en_GB-jenny_dioco-medium` is British. Drop the pair of files next to `piper.exe` and put the
name in `voice`.

`lengthScale` in the script sets the pace: below 1 is quicker. The fun cut runs at 0.94, both
because a trailer wants a brisker read and because at 1.0 the narration leaves only a quarter of a
second between scenes, which stacks the sound effects on top of each other.

**SAPI** is the fallback, used automatically when the Piper model is not there, so a fresh clone can
still render something. This machine has Microsoft Zira Desktop (female) and Microsoft David Desktop
(male). They are audibly a 2005 speech engine; `tts.ps1` warns when it falls back to one.

### The sound

`audio.mjs` synthesises the music and every effect through an `OfflineAudioContext` in the same
headless Chrome that draws the frames. There is no music file to licence and nothing to clear, and
the whole bed is about two hundred lines. Both the fun cut and the tutorial run through it; the
`--variant` picks which scene page to ask.

The noise is seeded, with the same mulberry32 `agents.js` uses, so the bed is the same bed every
time — but the renders are **not byte-identical**. Two runs of the unchanged file differ, and
subtracting one from the other leaves a residual at −91 dB, which is one 16-bit LSB: float rounding
landing either side of a boundary on the way to PCM. Same wave, different hash. Do not check these
WAVs against a checksum.

The effects are **not** listed in that file. The scene page owns them: each scene declares its
`cues()` next to its `draw()`, because the scene is the only thing that knows when its chip lands or
its stamp hits, and `window.audioCues()` hands the list over. Move a beat in `draw()` and the sound
moves with it — they cannot drift apart.

`render.mjs` then mixes the bed under the narration through ffmpeg's `sidechaincompress`, so the
music ducks itself whenever she speaks. Without that the bed has to be mixed so quietly to stay out
of her way that it stops being music.

## Changing it

- **The words** — `script.json` / `fun-script.json`. `say` goes to the voice, `sub` goes on screen;
  they differ where a ticker has to be spelled for the ear but written for the eye (`U S D G`
  against `USDC`). Re-run the cut's three commands.
- **The look of one scene** — the `SCENES` map in the cut's scene page. Each scene is a `draw(p)`
  taking a progress from 0 to 1 and returning HTML. `node video/probe.mjs --variant fun 32.6`
  renders just that moment.
- **A tutorial step** — the `STEPS` table in `tut-scene.html`, which is the whole cut: the eight
  steps share one `drawStep()`, and all that differs between them is the picture, the words, and
  `hot`, the point on the photograph the ring lands on as a percentage of the picture itself. Add a
  step by adding a row there and a line to `tut-script.json` with the same `scene` name.
- **The office shot** — `node video/grab-office.mjs` photographs the running app and writes three
  frames a few seconds apart, because the agents walk between them. Point `art.office` at whichever
  one you like.
- **A panel shot** — `node video/grab-ui.mjs`. If a panel moves in the app, re-run it and the
  tutorial picks the new picture up with no change to the script; if a *control* moves within its
  panel, the `hot` percentage for that step has to move with it.
- **The length** — `target` in the script, with `introSeconds` and `outroSeconds` for the ends. If
  the narration will not fit, the render says so and names the overflow rather than cropping.

`probe.mjs` measures as well as photographs: anything in the stage that crosses the frame edge is
reported as an overflow, which is how three scenes that looked fine in isolation were caught running
off the side. Decorative glow is marked `data-bleed` and skipped.
