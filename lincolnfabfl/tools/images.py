"""Make responsive WebP sizes + share image from photos/ into src/img/. Run: python3 -I tools/images.py"""
from PIL import Image, ImageOps
import os, json, sys
root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
src, out = os.path.join(root, 'photos'), os.path.join(root, 'src', 'img')
os.makedirs(out, exist_ok=True)
USED = ['job-midbuild-sheeting', 'job-shop-green', 'job-roof-white', 'job-warehouse-charcoal', 'steel-frame', 'job-interior-insulated']
WIDTHS = [480, 800, 1200]
meta = {}
for name in USED:
    im = ImageOps.exif_transpose(Image.open(os.path.join(src, name + '.jpg'))).convert('RGB')
    w, h = im.size
    sizes = []
    for tw in WIDTHS:
        if tw > w: tw = w
        if tw in sizes: continue
        r = im.resize((tw, round(h * tw / w)), Image.LANCZOS) if tw != w else im
        r.save(os.path.join(out, f'{name}-{tw}.webp'), 'WEBP', quality=80, method=6)
        sizes.append(tw)
    meta[name] = {'w': w, 'h': h, 'sizes': sizes}
# share image 1200x630 from the home hero photo
im = Image.open(os.path.join(src, 'job-midbuild-sheeting.jpg')).convert('RGB')
ImageOps.fit(im, (1200, 630), Image.LANCZOS, centering=(0.5, 0.45)).save(os.path.join(out, 'lincoln-share.jpg'), 'JPEG', quality=84, optimize=True, progressive=True)
json.dump(meta, open(os.path.join(root, 'src', 'img-meta.json'), 'w'), indent=1)
print(json.dumps(meta))
