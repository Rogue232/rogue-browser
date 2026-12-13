#!/usr/bin/env bash
# Full render: timeline -> site capture -> composite -> audio -> H.264/AAC MP4.
# Run from slab-season-reel/. Needs Node 22, Playwright + Chromium, Python 3 (numpy, scipy), ffmpeg.
set -euo pipefail
node src/measure.mjs > /dev/null
node src/timeline.mjs
node src/capture.mjs
node src/compose.mjs
python3 src/audio_mix.py
ffmpeg -v error -y -i audio/voiceover_edited.wav -i build/bed.wav -filter_complex \
  "[1:a]volume=-22.4dB[bed];[0:a]aresample=48000,pan=stereo|c0=c0|c1=c0,apad=whole_dur=55.5[v];[v][bed]amix=inputs=2:duration=longest:normalize=0,loudnorm=I=-14:TP=-1.0:LRA=9:linear=true:measured_I=-15.8:measured_TP=-1.4:measured_LRA=2:measured_thresh=-26[out]" \
  -map "[out]" -ar 48000 -t 55.5 build/mix.wav
ffmpeg -v error -y -framerate 30 -i build/frames/f_%05d.jpg -i build/mix.wav \
  -c:v libx264 -preset slow -crf 16 -profile:v high -pix_fmt yuv420p -r 30 -g 60 \
  -c:a aac -b:a 256k -ar 48000 -shortest -movflags +faststart out/slab-season-reel.mp4
echo "wrote out/slab-season-reel.mp4"
