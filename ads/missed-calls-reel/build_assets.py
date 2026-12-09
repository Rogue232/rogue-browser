# Run from this folder: python3 build_assets.py  (reads source/photo.png, writes public/)
import json, numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage as nd
from scipy.spatial import ConvexHull
_im=Image.open('source/photo.png').convert('RGB'); _a=np.asarray(_im).astype(int); _L=_a.mean(2)
# phone matte: the body is near-black (<20), its cast shadow is >=26; the phone is convex, so take the hull
_m=nd.binary_opening(np.asarray(_im.convert('L')).astype(int)<20,iterations=3); _lab,_=nd.label(_m)
_c=nd.binary_fill_holes(_lab==_lab[520,700]); _ys,_xs=np.nonzero(_c); _p=np.c_[_xs,_ys]; _v=_p[ConvexHull(_p).vertices]
_h=Image.new('L',_im.size,0); ImageDraw.Draw(_h).polygon([tuple(q) for q in _v],fill=255); HULL=np.asarray(_h)>0
# display area: lit pixels inside the bezel
_d=(_L>=7)&nd.binary_erosion(HULL,iterations=8); _d=nd.binary_opening(_d,iterations=2); _lab,_=nd.label(_d)
SCREEN=nd.binary_fill_holes(nd.binary_closing(nd.binary_fill_holes(_lab==_lab[520,700]),iterations=4))
rng=np.random.default_rng(7)
src=_a.astype(np.float32)
H,W,_=src.shape                     # 1089 x 1444
TOP,BOT=739,740; NH=H+TOP+BOT       # 2568 -> 1080x1920 at 1080/1444
hull=HULL; screen=SCREEN

# ---------- phone layer: hard matte from the convex hull, 1px dilate + slight feather
pm=nd.binary_dilation(hull,iterations=1).astype(np.float32)
alpha=np.clip(nd.gaussian_filter(pm,0.7)*1.15,0,1); alpha[hull]=1

# ---------- plate: inpaint under the phone by normalized convolution, then shade it dark
hole=nd.binary_dilation(hull,iterations=4)
known=(~hole).astype(np.float32)
fill=np.zeros_like(src)
for s in (3,8,20,50,120):
    num=nd.gaussian_filter(src*known[...,None],(s,s,0)); den=nd.gaussian_filter(known,s)[...,None]
    est=num/np.maximum(den,1e-6)
    take=(den[...,0]>0.02)&(fill.sum(2)==0)&hole
    fill[take]=est[take]
plate=src.copy(); plate[hole]=fill[hole]
dist=nd.distance_transform_edt(hole)
shade=np.interp(dist,[0,14,40,90],[1.0,0.92,0.45,0.2])[...,None]  # edge strip matches its surroundings, so the outline visibly moves
plate[hole]=plate[hole]*shade[hole]
# outside the hull the plate keeps the photo's own pixels, so phone-over-plate at rest == the photo
# the strip just inside the outline: mirror the real ground just outside it (skipping the phone's own
# 6px edge fringe), so when the phone shifts a pixel or two the rock and concrete carry on under it
far=nd.binary_dilation(hull,iterations=6)
dd,(iy,ix)=nd.distance_transform_edt(far,return_indices=True)
my=np.clip(2*iy-np.arange(src.shape[0])[:,None],0,src.shape[0]-1); mx=np.clip(2*ix-np.arange(src.shape[1])[None,:],0,src.shape[1]-1)
mir=src[my,mx]; mir[far[my,mx]]=plate[far[my,mx]]  # mirror landed back inside: keep the smooth fill
w=np.clip(1-(dd-6)/26,0,1)[...,None]*hull[...,None]
plate=plate*(1-w)+mir*w
ring=hole&~hull; plate[ring]=src[ring]

# ---------- extension above (concrete) and below (rock)
def quilt(srcp,h,w,P=40,ov=14):
    sh,sw,_=srcp.shape
    can=np.zeros((h+P,w+P,3),np.float32); ws=np.zeros((h+P,w+P,1),np.float32)
    win=np.ones((P,P,1),np.float32); r=np.linspace(0.05,1,ov)
    win[:ov]*=r[:,None,None]; win[-ov:]*=r[::-1,None,None]; win[:,:ov]*=r[None,:,None]; win[:,-ov:]*=r[None,::-1,None]
    st=P-ov
    for y in range(0,h,st):
        for x in range(0,w,st):
            sy=rng.integers(0,sh-P); sx=rng.integers(0,sw-P); p=srcp[sy:sy+P,sx:sx+P]
            if rng.random()<.5: p=p[:,::-1]
            if rng.random()<.5: p=p[::-1]
            can[y:y+P,x:x+P]+=p*win; ws[y:y+P,x:x+P]+=win
    return (can/np.maximum(ws,1e-4))[:h,:w]
hp=lambda t,s=6: t-nd.gaussian_filter(t,(s,s,0))
concrete=src[0:150,0:480]; rock=src[790:1086,20:520]
def extend(edge_rows, tex, n, far_gain, far_mean_mix, hps):
    # edge_rows: photo rows next to the seam, nearest row first
    col=np.median(edge_rows[:24],0)                          # per-column shade at the seam
    col=nd.gaussian_filter1d(nd.median_filter(col,size=(31,1)),28,axis=0,mode='nearest')
    k=np.arange(n)[:,None,None].astype(np.float32)
    # the shading continues outward and softens with distance
    soft=nd.gaussian_filter1d(col,160,axis=0,mode='nearest')
    t=np.clip(k/420,0,1); t=t*t*(3-2*t)
    base=col[None]*(1-t)+(soft[None]*(1-far_mean_mix)+col.mean(0)*far_mean_mix)*t
    fall=np.interp(k,[0,120,n],[1.0,0.97,far_gain])
    det=quilt(hp(tex,hps),n,W)
    syn=base*fall+det*np.interp(k,[0,n],[1.0,0.8])
    # first rows: mirror of the photo, crossfaded into the synthesis (seamless, photo untouched)
    M=min(18,len(edge_rows)); mir=np.zeros_like(syn); mir[:M]=edge_rows[:M]
    w=np.clip(1-k/M,0,1); w=w*w
    out=mir*w+syn*(1-w)
    out+=rng.normal(0,2.2,out.shape[:2]+(1,))
    return np.clip(out,0,255)
top=extend(src[:120], concrete, TOP, 0.62, 0.35, 8)[::-1]
bot=extend(src[::-1][:120], rock, BOT, 0.55, 0.35, 14)
def canvas(mid):
    c=np.zeros((NH,W,3),np.float32); c[:TOP]=top; c[TOP:TOP+H]=mid; c[TOP+H:]=bot; return c
Image.fromarray(canvas(src).astype(np.uint8)).save('public/src_ext.png')
Image.fromarray(np.clip(canvas(plate),0,255).astype(np.uint8)).save('public/plate.png')
ph=np.zeros((NH,W,4),np.uint8); ph[TOP:TOP+H,:,:3]=src.astype(np.uint8); ph[TOP:TOP+H,:,3]=(alpha*255+.5).astype(np.uint8)
Image.fromarray(ph,'RGBA').save('public/phone.png')
sm=np.zeros((NH,W),np.uint8); sm[TOP:TOP+H]=(np.clip(nd.gaussian_filter(screen.astype(np.float32),1.0),0,1)*255).astype(np.uint8)
Image.fromarray(sm).save('public/screen.png')
ys,xs=np.nonzero(hull)
meta=dict(W=W,H=NH,top=TOP,photoH=H,accept=[1119.0,682.2+TOP],acceptR=48,
          phoneCenter=[float(xs.mean()),float(ys.mean()+TOP)],screenCenter=[765,545+TOP])
json.dump(meta,open('public/meta.json','w'),indent=1); print(meta)
