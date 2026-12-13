# Slab Season reel: slop vs real

1080x1920, 30 fps, H.264/AAC Instagram Reel for Sunstead Studio. Act 1 roasts a generic vibe-coded
template (`sites/generic.html`, the villain). Act 2 smash-cuts to the real Sunstead build
(`sites/real.html`).

## Deliverables

| File | What |
|---|---|
| `out/slab-season-reel.mp4` | Final reel (-14 LUFS, voice + pad) |
| `audio/voiceover_edited.wav` / `.mp3` | Edited voiceover, -16 LUFS, timeline t=0 |
| `audio/transcript_edited.md` | Edited transcript with line timestamps and the edit log |
| `audio/vo_words.json` | Word-level timestamps of the edited voiceover |
| `timing-map.json` | Every beat, caption, scroll segment, zoom punch and the form/end-card cues, in seconds |
| `stills/` | Approval stills |

## Pipeline (`npm run render`, or `bash src/render.sh`)

1. `src/vo_edit.py`: trims the lead-in to 0.10 s, sets sentence gaps to 0.40-0.60 s (already run; its output is committed).
2. `src/measure.mjs`: measures element positions on both sites at a 390x736 phone viewport.
3. `src/timeline.mjs`: turns word timestamps into a per-frame plan (`build/frames.json`) and `timing-map.json`.
4. `src/capture.mjs`: drives both sites in headless Chromium at 3x DPR. On the real site the clock and every CSS
   animation are pinned to the timeline, so the countdown, live dot and pulls marquee move frame-accurately.
   Fast Act 2 scrolls are captured as up to 16 subframes (180-degree shutter) for motion blur.
5. `src/compose.html` + `src/compose.mjs`: phone frame, camera punches, RGB-split glitch, captions (DM Sans,
   word-by-word highlight, 62-75% of frame), Sunstead end card.
6. `src/audio_mix.py`: ambient pad (Act 1 dull and detuned, Act 2 open), glitch burst, cut thump, tap ticks;
   mixed 20 dB under the voice.

## Note on `sites/real.html`

The uploaded `card-shop-slab-season.html` was cut off at exactly 2 MiB, inside its closing `<script>`. The
markup, CSS and photos were intact; the script that renders breaks, pulls, steps, countdown, routing and the
sell/trade form was rebuilt in `src/repair_tail.js` from the site's own classes and data. The Base Set
Blastoise pull (its image was truncated) is omitted. Swap in the complete original file to render from it.

No secrets are used. `.env` files are gitignored.
