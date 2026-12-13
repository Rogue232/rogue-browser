"""Ambient pad + cues, mixed ~20 dB under the voice. Act 1 is dull and detuned; Act 2 opens up."""
import json, subprocess, numpy as np
from scipy.signal import butter, sosfilt
SR = 48000
tm = json.load(open('timing-map.json')); B = tm['beats']; DUR = tm['duration_s']
N = int(DUR * SR); t = np.arange(N) / SR
rng = np.random.default_rng(3)

def voice(freqs, detune_c, wob, bright):
    out = np.zeros((2, N))
    for i, f in enumerate(freqs):
        for side, d in ((0, -detune_c), (1, detune_c)):
            cents = d + wob * np.sin(2 * np.pi * (0.21 + 0.03 * i) * t + i)
            ff = f * 2 ** (cents / 1200)
            ph = 2 * np.pi * np.cumsum(ff) / SR + rng.uniform(0, 6.28)
            s = np.zeros(N)
            for h in range(1, 7):  # soft saw: few harmonics, rolled off
                s += (bright ** (h - 1)) * np.sin(h * ph) / h
            out[side] += s
    return out / len(freqs)

def lp(x, fc):
    sos = butter(2, fc, 'low', fs=SR, output='sos'); return sosfilt(sos, x, axis=-1)
cut = B['cut']; end0 = B['sunstead']
# Act 1: D minor-ish cluster, detuned and wobbling, dark
a1 = lp(voice([146.83, 174.61, 220.0, 261.63], 14, 9, 0.45), 650)
# Act 2: F major 9, clean, brighter, wider
a2 = voice([174.61, 220.0, 261.63, 329.63, 392.0], 4, 2, 0.62)
a2 = lp(a2, 3600) + 0.35 * lp(voice([523.25, 659.25, 783.99], 6, 3, 0.5), 5000)
env1 = np.clip(t / 1.2, 0, 1) * (t < cut) * np.clip((cut - t) / 0.35, 0, 1)
env1 = np.where((t > B['now'] - 0.1) & (t < cut), env1 * (0.55 + 0.45 * (np.sin(2 * np.pi * 24 * t) > 0)), env1)  # stutter into the cut
env2 = np.clip((t - cut) / 0.05, 0, 1) * (t >= cut)
env2 *= 0.8 + 0.2 * np.clip((t - end0) / 1.0, 0, 1)            # lift on the end card
env2 *= np.clip((DUR - t) / 1.6, 0, 1)
pad = a1 * env1 + a2 * env2 * 1.15
# glitch burst into the cut: crushed noise, band-passed
g = (t >= B['glitch0']) & (t < cut)
noise = rng.standard_normal(N); crushed = np.round(noise * 3) / 3
gb = sosfilt(butter(2, [900, 6000], 'band', fs=SR, output='sos'), crushed) * g * np.clip((t - B['glitch0']) / (cut - B['glitch0']), 0, 1) ** 2
# sub thump on the smash cut
tt = np.maximum(t - cut, 0); thump = np.where(t >= cut, np.sin(2 * np.pi * (48 + 40 * np.exp(-tt * 30)) * tt) * np.exp(-tt * 7), 0)
# tiny UI ticks on the taps
ticks = np.zeros(N)
for tk in [B['leads'] + 0.02, B['getA'] + 1.05, tm['form']['press']]:
    i = int(tk * SR); L = int(0.03 * SR); ticks[i:i + L] += np.sin(2 * np.pi * 2600 * np.arange(L) / SR) * np.exp(-np.arange(L) / SR * 180)
bed = pad * 1.0 + np.vstack([gb, gb]) * 0.9 + np.vstack([thump, thump]) * 2.2 + np.vstack([ticks, ticks]) * 0.5
bed /= np.max(np.abs(bed)) + 1e-9
subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(SR), '-ac', '2', '-i', '-', 'build/bed.wav'], input=bed.T.astype(np.float32).tobytes(), check=True)
