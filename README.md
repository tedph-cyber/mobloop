# mobloop

Loop a phrase from a track, set the tempo you want it to play at, keep the pitch.
Offline-first PWA, no server, no upload — audio never leaves the device.

## Run

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # typecheck + production build to dist/
npm run preview    # serve the build (needed to test the service worker)
node --test test/dsp.test.ts
```

Visual + playback check (needs `npm run preview` running on :4173):

```bash
npx playwright install chromium   # once
node scripts/shot.mjs             # screenshots to <tmp>/mobloop-shots + playback/library checks
node scripts/audio-check.mjs      # counts audio sources that never stop
```

## How it works

```
file → decodeAudioData → AudioBuffer
          ├→ tempo estimate (onset flux + autocorrelation + phase)
          └→ waveform peaks + loop selection
                    ↓
        planLoop(in, out, crossfade)      ← how much source to slice
                    ↓  (throws away slices)
        Web Worker: timeStretch(speed)    ← WSOLA, pitch preserved
                    ↓
        crossfade tail → head             ← the seam, done after stretching
                    ↓
        AudioBufferSourceNode(loop) → gain → speakers
```

Key decisions:

- **WSOLA, not playbackRate.** Tempo changes keep the pitch. `src/audio/stretch.ts`.
- **The seam uses post-roll.** The first few ms of the loop are a crossfade *from
  the audio just after the out point* into the phrase start. That keeps the jump
  continuous while the loop stays exactly N bars (no drift). If the loop ends at
  the end of the file there is no post-roll, so it falls back to trimming the loop
  by the crossfade length.
- **Exact length.** The stretched buffer is `loopSrcLen / (target/source)` samples,
  so a 4-bar loop is still 4 bars at the new tempo. The one exception is a loop
  that ends at the very end of the file: there is no audio after the out point to
  borrow, so the seam is taken from the loop's own tail and the loop is trimmed by
  at most 0.05 % (≈ 4 ms on an 8 s loop). The UI says so when it happens.
- **Bar length is anchored to the source.** Changing target BPM changes how long
  the loop takes to play; it does not change how many bars it covers.
- **Everything is local.** Tempo detection and stretching are plain JS/WASM-free
  math, so the app works fully offline after the first load.

## Screens

Four tabs, one fixed transport, one action sheet:

1. **Empty** — one primary action ("Choose audio file"), the three-step model.
2. **Loop** — file chip, beat ruler, waveform with a mint loop block and grip
   handles, a "4 bars" pill, bar presets, and the tempo hero.
3. **Tempo** — source tempo with ×2 / ÷2 / tap / detect, relative target presets
   (−10% … +10%), reset, and the big BPM control.
4. **Library** — save the current loop, then reload any saved one from its
   waveform thumbnail.
5. **Setup** — nudge, snap, seam crossfade, reset tempo, replace audio, clear.
6. **Export** (sheet, from the transport) — length as presets (1 loop / 30s / 1m /
   2m / 5m) or a `mm:ss` field, with loop count and file size, then a WAV
   download. Whole loops are repeated; a cut that stops mid-loop gets a 20 ms
   fade, so it never clicks. Max 10 minutes.

Design source: the `Mobloop Interface Redesign` project in Stitch. Space Grotesk
and JetBrains Mono are self-hosted in `public/fonts/` (53 KB) so the app still
works offline.

## Playback safety

Every audio source is tracked until it actually ends, and pausing stops all of
them — not just the one the transport thinks is current. On top of that, a 400 ms
watchdog hard-stops anything still sounding while the UI says paused. Mobile audio
interruptions (a call, Siri, the lock screen) can leave a scheduled `stop()` that
never fires; before this, the only cure was reloading the page.

## Controls

| Input | Action |
| --- | --- |
| Drag outside the selection | New loop |
| Drag the handles | Move in / out point |
| Drag inside the selection | Move the whole loop |
| Pinch / wheel | Zoom |
| Tap the file name | Load another file |
| Tap the chevron | Saved loops |
| `Space` | Play / stop |
| `←` `→` | Nudge the loop by ¼ beat |
| `[` `]` | Halve / double |

## Known limits

- **iPhone silent switch** mutes Web Audio. The app is silent on iOS while the
  hardware switch is on — that is an OS rule, not a bug.
- **Extreme tempo changes** (±30% and beyond) smear transients with WSOLA. Fine
  for drums and bass, rough on sustained pads.
- **Long files** are decoded fully into memory. A 10-minute stereo track at 48 kHz
  is roughly 220 MB of float samples.
- **No beat-grid editing.** The detected downbeat is treated as beat 1; use `×2` /
  `÷2` if detection locked onto half or double time.
