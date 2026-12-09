# Extend the still downward: complete the plinth block under the monitor.
import numpy as np
from PIL import Image
from scipy import ndimage as nd
rng=np.random.default_rng(11)
src=np.asarray(Image.open('src.webp').convert('RGB')).astype(np.float32)
H,W,_=src.shape; NH=2560; L=src.mean(2)
# geometry (measured): near corner at x=912, top edges sloping down-left / down-right
CX=912; CY=1250
sl_l=(1370-1350)/(385-470)*-1   # rows per px going left  (~0.235)
sl_r=(1375-1350)/(1450-1340)    # rows per px going right (~0.227)
XL, XR = 330, 1520              # far vertical edges of the block
print('slopes', round(sl_l,3), round(sl_r,3))
def top_edge(x):
    return np.where(x<CX, CY+sl_l*(CX-x), CY+sl_r*(x-CX))
# backdrop for the new rows: the photo's own vertical falloff, continued (48 at the crop line → 40 → 22)
def bg_val(y):
    return np.interp(y,[0,1376,1900,2560],[6,48,41,24])
out=np.zeros((NH,W,3),np.float32)
out[:H]=src
yy=np.arange(H,NH)
out[H:]=bg_val(yy)[:,None,None]
# ----- texture sources for each face (fully inside the face in the photo)
def face_mask(x,y):
    te=top_edge(np.array([x]))[0]
    return y>te+3
def sample_region(x0,x1,y0,y1):
    return src[y0:y1,x0:x1]
left_src  = sample_region(470, 890, 1338, 1376)   # 38 rows
right_src = sample_region(925, 1300, 1330, 1376)
def quilt(srcp, h, w, P=28, ov=10):
    # simple random patch quilting with feathered overlaps
    sh,sw,_=srcp.shape; P=min(P,sh-2)
    canvas=np.zeros((h+P,w+P,3),np.float32); wsum=np.zeros((h+P,w+P,1),np.float32)
    win=np.ones((P,P,1),np.float32)
    ramp=np.linspace(0.05,1,ov)
    win[:ov]*=ramp[:,None,None]; win[-ov:]*=ramp[::-1,None,None]
    win[:,:ov]*=ramp[None,:,None]; win[:,-ov:]*=ramp[None,::-1,None]
    step=P-ov
    for y in range(0,h,step):
        for x in range(0,w,step):
            sy=rng.integers(0,sh-P); sx=rng.integers(0,sw-P)
            p=srcp[sy:sy+P,sx:sx+P]
            if rng.random()<0.5: p=p[:,::-1]
            canvas[y:y+P,x:x+P]+=p*win; wsum[y:y+P,x:x+P]+=win
    return (canvas/np.maximum(wsum,1e-4))[:h,:w]
def detail(tex):
    # high-pass detail of a texture (keep grain, drop its own shading)
    return tex - nd.gaussian_filter(tex,(14,14,0))
# ----- per-column shading at the seam (from the last rows of the photo, inside each face)
# per column: mean of the real face pixels in the last rows (below the top edge), nearest-filled outward
col_shade=np.zeros((W,3),np.float32); valid=np.zeros(W,bool)
for x in range(XL,XR+1):
    t=top_edge(np.array([float(x)]))[0]
    y0=int(max(1340,np.ceil(t+5)))
    if 1376-y0>=4:
        col_shade[x]=np.median(src[y0:1376,x],0); valid[x]=True
for lo,hi in ((XL,CX),(CX,XR+1)):
    v=np.nonzero(valid[lo:hi])[0]+lo
    for x in range(lo,hi):
        if not valid[x]: col_shade[x]=col_shade[v[np.argmin(np.abs(v-x))]]
    col_shade[lo:hi]=nd.gaussian_filter1d(nd.median_filter(col_shade[lo:hi],size=(9,1)),5,axis=0)
# ----- build the faces in the new rows (and a blended band over the last photo rows)
B0=1352  # start of blend band inside the photo
ys=np.arange(B0,NH); xs=np.arange(W)
X,Y=np.meshgrid(xs,ys)
te=top_edge(X.astype(np.float32))
inL=(X>=XL)&(X<CX)&(Y>te+1.5); inR=(X>=CX)&(X<=XR)&(Y>te+1.5)
hh=NH-B0
hp=lambda t: t - nd.gaussian_filter(t,(5,5,0))      # texture detail only, no shading
dL=quilt(hp(left_src),hh,CX-XL+40)[:, :CX-XL]
dR=quilt(hp(right_src),hh,XR-CX+40)[:, :XR-CX+1]
# vertical light falloff down the block (overhead light), and a soft darkening at the far edges
fall=np.interp(Y,[1376,1700,2200,2560],[1.0,0.93,0.78,0.66])[...,None]
face=np.zeros((hh,W,3),np.float32)
# shading continues down each column, then softens with depth (cast shadow / light spill diffuse)
soft=col_shade.copy()
for lo,hi in ((XL,CX),(CX,XR+1)):
    seg=col_shade[lo:hi]; soft[lo:hi]=nd.gaussian_filter1d(seg,90,axis=0,mode='nearest')*0.5+seg.mean(0)*0.5
tdep=np.clip((Y-1376)/420,0,1)[...,None]; tdep=tdep*tdep*(3-2*tdep)
base=col_shade[X]*(1-tdep)+soft[X]*tdep
face[:, XL:CX]=(base[:,XL:CX]*fall[:,XL:CX]+dL*1.0)
face[:, CX:XR+1]=(base[:,CX:XR+1]*fall[:,CX:XR+1]+dR*1.0)
# far-left / far-right vertical edges catch a little less light
edgeL=np.clip((X-XL)/60,0,1)[...,None]; edgeR=np.clip((XR-X)/60,0,1)[...,None]
face*= (0.9+0.1*edgeL)*(0.9+0.1*edgeR)
# a faint highlight on the near vertical corner, as on the photo's corner
corner=np.exp(-((X-CX+1.5)/1.6)**2)[...,None]*np.clip((Y-1376)/40,0,1)[...,None]*14
face+=corner
mask=(inL|inR).astype(np.float32)
# antialias face outline
mask=nd.gaussian_filter(mask,0.6)
region=out[B0:]
# blend band: inside the photo rows, fade from photo to synthesis over 24 rows
blend=np.clip((Y-B0)/24,0,1)[...,None]
blend[Y>=H]=1
m=mask[...,None]*blend
region[:]=region*(1-m)+face*m
out[B0:]=region
out=np.clip(out,0,255)
# photo grain over the new area so it has the same noise as the photo
g=rng.normal(0,1.6,(NH-H,W,1)); out[H:]=np.clip(out[H:]+g,0,255)
Image.fromarray(out.astype(np.uint8)).save('src_ext.png')
np.save('ext_face_mask.npy', mask)  # face coverage in rows B0..NH
print('saved', out.shape)
