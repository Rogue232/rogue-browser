"""Voiceover edit: trim lead-in, normalise sentence gaps to 0.40-0.60 s, keep cleanest take.
The raw take (ElevenLabs) had no false starts or repeated lines (verified against an
energy map: every speech region maps to a transcribed word), so no line is removed."""
import json, subprocess, sys, numpy as np
SR = 48000
src, out_wav, out_map = sys.argv[1], sys.argv[2], sys.argv[3]
a = np.frombuffer(subprocess.run(["ffmpeg","-v","error","-i",src,"-ac","1","-ar",str(SR),"-f","f32le","-"],capture_output=True).stdout, dtype=np.float32).copy()
hop = SR//100
n = len(a)//hop
db = 20*np.log10(np.sqrt(np.mean(a[:n*hop].reshape(n,hop)**2,axis=1))+1e-9)
speech = db > -45
first = np.argmax(speech)/100; last = (n-np.argmax(speech[::-1]))/100
# sentence-boundary silences (s0,s1) from the energy map -> target gap (s)
GAPS = [((6.92,7.58),0.50),((14.69,15.13),None),((20.89,21.32),None),((27.98,28.50),None),
        ((31.79,32.48),0.55),((36.35,36.82),None),((40.53,40.91),0.45),((42.61,43.02),None),((47.54,47.98),0.50)]
LEAD = 0.10
pieces=[]; tmap=[]  # tmap: (raw_start, raw_end, edit_start)
cur = max(0.0, first-0.02); t = LEAD
for (s0,s1),g in GAPS:
    dur = s1-s0
    tgt = dur if g is None else g
    tgt = min(max(tgt,0.40),0.60) if g is not None else dur
    cut_end = s0 + tgt/2          # keep half the target gap after the line
    nxt = s1 - tgt/2              # and half before the next line
    if nxt < cut_end: nxt = cut_end
    pieces.append((cur,cut_end)); tmap.append((cur,cut_end,t)); t += cut_end-cur
    cur = nxt
end = min(len(a)/SR, last+0.35)
pieces.append((cur,end)); tmap.append((cur,end,t)); t += end-cur
fade = int(0.008*SR)
outbuf = [np.zeros(int(LEAD*SR),np.float32)]
for s,e in pieces:
    seg = a[int(s*SR):int(e*SR)].copy()
    seg[:fade] *= np.linspace(0,1,fade); seg[-fade:] *= np.linspace(1,0,fade)
    outbuf.append(seg)
y = np.concatenate(outbuf)
subprocess.run(["ffmpeg","-v","error","-y","-f","f32le","-ar",str(SR),"-ac","1","-i","-",out_wav],input=y.astype(np.float32).tobytes())
json.dump({"lead_in_s":LEAD,"speech_onset_raw_s":first,"segments":[{"raw_start":round(s,3),"raw_end":round(e,3),"edit_start":round(t0,3)} for s,e,t0 in tmap],"duration_s":round(len(y)/SR,3)},open(out_map,"w"),indent=1)
print("onset",first,"edited dur",len(y)/SR)
