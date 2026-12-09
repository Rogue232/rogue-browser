import numpy as np, json
from PIL import Image
from scipy import ndimage as nd
src=np.asarray(Image.open('src_ext.png').convert('RGB')).astype(np.float32)   # the still, extended downward (extend.py)
H,W,_=src.shape; L=src.mean(2)
scr0=np.load('screen.npy'); scr=np.zeros((H,W),bool); scr[:scr0.shape[0]]=scr0
mx=src.max(2); mn=src.min(2); sat=mx-mn
# --- content on the glass (logo + text): bright or saturated pixels
content=scr & ((L>58)|(sat>45))
content=nd.binary_opening(content,iterations=1)
# classify
cols={'blue':(38,166,196),'teal':(43,178,154),'gold':(242,196,48),'orange':(230,104,40),'cream':(245,240,225)}
ys,xs=np.nonzero(content)
P=src[ys,xs]
names=list(cols); C=np.array([cols[n] for n in names],np.float32)
dist=((P[:,None,:]-C[None])**2).sum(2); lab=np.argmin(dist,1)
layers={}
for i,n in enumerate(names):
    m=np.zeros((H,W),bool); sel=lab==i; m[ys[sel],xs[sel]]=True
    m=nd.binary_opening(m,iterations=1)
    # keep the largest blob(s)
    l,k=nd.label(m); 
    if k==0: continue
    sz=nd.sum(m,l,range(1,k+1)); keep=[j+1 for j,s in enumerate(sz) if s>40]
    m=np.isin(l,keep)
    layers[n]=m
# split cream into headline vs url by vertical gap
cm=layers.pop('cream'); cy=np.nonzero(cm)[0]
rows=np.nonzero(cm.any(1))[0]
gaps=np.nonzero(np.diff(rows)>12)[0]
print('cream row runs', [(rows[0] if g==0 else None) for g in []], 'gaps at', [(int(rows[g]),int(rows[g+1])) for g in gaps])
# url = last run, headline line1/line2 = earlier runs
runs=np.split(rows, gaps+1)
print('runs', [(int(r[0]),int(r[-1])) for r in runs])
def band(r0,r1):
    m=cm.copy(); m[:r0]=False; m[r1+1:]=False; return m
layers['line1']=band(runs[0][0],runs[0][-1])
layers['line2']=band(runs[1][0],runs[1][-1]) if len(runs)>2 else None
um=np.zeros((H,W),bool); um[890:950,610:810]=True
layers['url']=um & scr & (L>40)
if layers['line2'] is None: del layers['line2']
# dilate each layer mask so it carries its own antialiased edges + a hair of original glass
grow={}
for n,m in layers.items():
    g=nd.binary_dilation(m,iterations=3)&scr
    grow[n]=g
# exclusive ownership so the union == fill region and layers never double up
order=['blue','teal','gold','orange','line1','line2','url']
owned=np.zeros((H,W),bool); final={}
for n in order:
    if n not in grow: continue
    g=grow[n]&~owned; owned|=g; final[n]=g
fill=owned
# --- clean glass plate: normalized-convolution inpaint of the fill region
known=(scr&~fill).astype(np.float32)
plate=src.copy()
acc=np.zeros_like(src); wsum=np.zeros((H,W),np.float32)
est=np.zeros_like(src)
for s in (3,6,12,24,48):
    w=nd.gaussian_filter(known,s)
    num=np.stack([nd.gaussian_filter(src[...,c]*known,s) for c in range(3)],-1)
    e=num/np.maximum(w,1e-4)[...,None]
    take=(w>0.02)&(wsum==0)
    est[take]=e[take]; wsum[take]=1
plate[fill]=est[fill]
# faint glass grain so the filled area isn't plastic-smooth
rng=np.random.default_rng(7); plate[fill]+=rng.normal(0,1.2,(fill.sum(),1))
# --- foreground matte (monitor + stand + plinth)
bgrow=np.median(np.concatenate([L[:,:60],L[:,-60:]],1),1)
fg=(L-bgrow[:,None])>14
fg=nd.binary_closing(fg,iterations=3); fg=nd.binary_fill_holes(fg)
l,k=nd.label(fg); sz=nd.sum(fg,l,range(1,k+1)); fg=l==(np.argmax(sz)+1)
fg[-3:]=fg[-4]  # last rows lost to the closing
alpha=nd.gaussian_filter(nd.binary_dilation(fg,iterations=1).astype(np.float32),0.8)
# plinth falls into shadow over the last 220 rows: darken + alpha fade (no baked backdrop colour)
t=np.clip((np.arange(H)-(H-40))/40,0,1); fade=(1-t)  # the pedestal now runs out of frame; only the last rows (never on screen) fade
def fgimg(base):
    rgb=base*(0.35+0.65*fade)[:,None,None]
    return np.dstack([np.clip(rgb,0,255),alpha*fade[:,None]*255]).astype(np.uint8)
Image.fromarray(fgimg(plate)).save('fg_blank.png')       # monitor with an empty screen
Image.fromarray(fgimg(src)).save('fg_full.png')          # reference: monitor exactly as the still
# screen content layers: original pixels, alpha = ownership mask (hard, exact)
meta={'W':W,'H':H,'layers':{}}
for n,m in final.items():
    yy,xx=np.nonzero(m); x0,x1,y0,y1=xx.min(),xx.max(),yy.min(),yy.max()
    rgba=np.dstack([src, m*255.0]).astype(np.uint8)[y0:y1+1,x0:x1+1]
    Image.fromarray(rgba).save(f'layer_{n}.png')
    meta['layers'][n]={'x':int(x0),'y':int(y0),'w':int(x1-x0+1),'h':int(y1-y0+1),'cx':float(xx.mean()),'cy':float(yy.mean())}
# screen clip mask (white = glass)
ma=nd.gaussian_filter(scr.astype(np.float32),0.7)
Image.fromarray(np.dstack([np.full((H,W,3),255,np.uint8),(ma*255).astype(np.uint8)])).save('screen_mask.png')
meta['bgrow']=[float(v) for v in bgrow[::8]]
meta['corners']={'TL':[410,420],'TR':[1100,272],'BR':[1090,910],'BL':[377,1017]}
json.dump(meta,open('meta.json','w'),indent=1)
# self-check: composite plate + layers must equal the source inside the glass
comp=plate.copy()
for n,m in final.items(): comp[m]=src[m]
print('max diff inside glass after compositing all layers:', float(np.abs(comp-src)[scr].max()))
print({n:meta['layers'][n] for n in meta['layers']})

g=np.random.default_rng(3).normal(128,40,(256,256)).clip(0,255).astype(np.uint8)
Image.fromarray(g).save('grain.png')

# the still itself (extended), as one image, for the settled part of the move and the end-frame check
fs=np.asarray(Image.open('fg_blank.png')).astype(np.float32); fs[scr,:3]=src[scr]
Image.fromarray(fs.astype(np.uint8)).save('fg_still.png')
