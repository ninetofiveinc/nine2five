# The videos

Two cuts of the same protocol, one minute each, 1920×1080 at 30fps. English narration, English
subtitles burned into the picture and shipped again as a sidecar `.srt`.

| Cut | Files | What it is |
| --- | --- | --- |
| **explainer** | `script.json`, `scene.html` | Light, paper, typographic. Says what the protocol does. |
| **fun** | `fun-script.json`, `fun-scene.html`, `fun-audio.mjs` | Dark, game-trailer. Logo intro and outro, real app art, music and sound effects. |

```powershell
# the explainer
.\video\tts.ps1
node video/probe.mjs
node video/render.mjs

# the fun cut
npm run dev                          # only for the office shots, and only when re-shooting them
node video/grab-office.mjs
.\video\tts.ps1 -Variant fun
node video/fun-audio.mjs             # music and effects -> fun-audio.wav
node video/probe.mjs --variant fun
node video/render.mjs --variant fun
```

Everything lands in `video/out/` (gitignored). A cut's files are all prefixed with its variant, so
the two never overwrite each other's takes.

| File | What |
| --- | --- |
| `nine2five-fun.mp4` | the video, subtitles burned in |
| `nine2five-fun.srt` | the same subtitles as a sidecar, for YouTube and the like |
| `fun-voice.wav` / `fun-audio.wav` / `fun-mix.wav` | narration, the bed, and the two mixed |
| `fun-timeline.json` | what the encode actually used, for debugging a mis-timed scene |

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

### The sound of the fun cut

`fun-audio.mjs` synthesises the music and every effect through an `OfflineAudioContext` in the same
headless Chrome that draws the frames. There is no music file to licence and nothing to clear, the
noise is seeded so two renders give the same wave, and the whole bed is about two hundred lines.

The effects are **not** listed in that file. `fun-scene.html` owns them: each scene declares its
`cues()` next to its `draw()`, because the scene is the only thing that knows when its chip lands or
its stamp hits, and `window.audioCues()` hands the list over. Move a beat in `draw()` and the sound
moves with it — they cannot drift apart.

`render.mjs` then mixes the bed under the narration through ffmpeg's `sidechaincompress`, so the
music ducks itself whenever she speaks. Without that the bed has to be mixed so quietly to stay out
of her way that it stops being music.

## Changing it

- **The words** — `script.json` / `fun-script.json`. `say` goes to the voice, `sub` goes on screen;
  they differ where a ticker has to be spelled for the ear but written for the eye (`U S D G`
  against `USDG`). Re-run the cut's three commands.
- **The look of one scene** — the `SCENES` map in the cut's scene page. Each scene is a `draw(p)`
  taking a progress from 0 to 1 and returning HTML. `node video/probe.mjs --variant fun 32.6`
  renders just that moment.
- **The office shot** — `node video/grab-office.mjs` photographs the running app and writes three
  frames a few seconds apart, because the agents walk between them. Point `art.office` at whichever
  one you like.
- **The length** — `target` in the script, with `introSeconds` and `outroSeconds` for the ends. If
  the narration will not fit, the render says so and names the overflow rather than cropping.

`probe.mjs` measures as well as photographs: anything in the stage that crosses the frame edge is
reported as an overflow, which is how three scenes that looked fine in isolation were caught running
off the side. Decorative glow is marked `data-bleed` and skipped.
