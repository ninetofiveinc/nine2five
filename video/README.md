# The intro video

One minute, 1920×1080, 30fps. English narration, English subtitles burned into the picture and
shipped again as a sidecar `.srt`.

```powershell
.\video\tts.ps1          # speak the narration and measure every take
node video/probe.mjs     # one frame per scene, to look before committing nine minutes
node video/render.mjs    # frames, subtitles, mux
```

Output lands in `video/out/` (gitignored):

| File | What |
| --- | --- |
| `nine2five-intro.mp4` | the video, subtitles burned in |
| `nine2five-intro.srt` | the same subtitles as a sidecar, for YouTube and the like |
| `voice.wav` | the mixed narration on its own |
| `timeline.json` | what the encode actually used, for debugging a mis-timed scene |

## How it is put together

**The voice comes first, and everything else follows it.** `tts.ps1` speaks each line through Windows
SAPI, writes `vo_NN.wav`, and measures each one with ffprobe. `timeline.mjs` then lays the scenes out
against those measured lengths — the intro and outro are fixed, and the gap between sentences is
whatever is left over to reach exactly 60 seconds. Nothing is keyframed by hand, so rewriting a line
of narration re-times the piece correctly on the next run.

**No real-time recording.** `scene.html` has no CSS transitions, no `requestAnimationFrame` and no
`Date.now()`: every value on screen is a pure function of a time passed in from outside.
`render.mjs` calls `renderFrame(t)` for each of the 1,800 frames and screenshots it. A slow machine
produces the same file as a fast one, and the motion lands on the word it belongs to.

**Offline.** The brand faces are pulled out of `landing/nine2five.html`, which already carries them
base64-inlined from the single-file build, and injected into the page. Nothing is fetched.

## Changing it

- **The words** — `video/script.json`. `say` goes to the voice, `sub` goes on screen; they differ
  where a ticker has to be spelled for the ear but written for the eye (`U S D G` against `USDG`).
  Re-run all three commands.
- **The look of one scene** — the `SCENES` map in `video/scene.html`. Each takes a progress from 0 to
  1 and returns HTML. `node video/probe.mjs 32.6` renders just that moment.
- **The voice** — `voice` in `script.json`. This machine has Microsoft Zira Desktop (female) and
  Microsoft David Desktop (male).
- **The length** — `target` in `script.json`. If the narration will not fit, the render says so and
  names the overflow rather than silently cropping.

`probe.mjs` also measures: anything in the stage that crosses the frame edge is reported as an
overflow, which is how three scenes that looked fine in isolation were caught running off the side.
Decorative glow is marked `data-bleed` and skipped.
