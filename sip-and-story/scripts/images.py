#!/usr/bin/env python3
"""Convert the shop's original photos into the WebP files the site uses.

Run from the project root:  python3 scripts/images.py
Needs Pillow (pip install pillow). Originals live in photos-original/ and are
never modified. Crops remove Instagram overlays and third-party signage.
"""
from pathlib import Path
from PIL import Image, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "photos-original"
OUT = ROOT / "assets" / "img"
OUT.mkdir(parents=True, exist_ok=True)


def save(im, name, width, quality=76):
    """Resize to `width` (upscaling small sources gently) and write WebP."""
    w, h = im.size
    height = round(h * width / w)
    out = im.resize((width, height), Image.LANCZOS)
    if width > w:  # upscaled: bring a little edge definition back
        out = out.filter(ImageFilter.UnsharpMask(radius=1.2, percent=60, threshold=2))
    path = OUT / f"{name}-{width}.webp"
    out.save(path, "WEBP", quality=quality, method=6)
    print(f"{path.name:36} {width}x{height}  {path.stat().st_size / 1024:.0f} KB")


def photo(filename, name, widths, crop=None, quality=76):
    im = Image.open(SRC / filename).convert("RGB")
    if crop:
        im = im.crop(crop)
    for w in widths:
        save(im, name, w, quality)


# Exterior: the wide mural shot is the hero. Source is only 1024px wide.
photo("IMG_2195-exterior-mural-wide.jpg", "mural-wide", [640, 1024, 1600], quality=74)
# Hero crop: zoom in on the doors, the arched yellow window and the street lamp.
photo("IMG_2195-exterior-mural-wide.jpg", "mural-hero", [560, 788, 1400], crop=(236, 118, 1024, 709), quality=76)
# Home hero: the whole painted wall from the top of the mural down to the sidewalk.
# The balcony above is cropped off; the pale sidewalk is where the headline sits.
photo("IMG_2195-exterior-mural-wide.jpg", "mural-full", [640, 1024, 1536, 2048], crop=(0, 215, 1024, 768), quality=74)
photo("IMG_2193-exterior-balcony.jpg", "storefront", [480, 800, 1206])
photo("IMG_2194-front-doors.jpg", "doors", [480, 800, 1206])
# Corner detail: crop out the visiting vendor's sandwich board.
photo("IMG_2214-corner-mural-plant.jpg", "mural-corner", [480, 961], crop=(0, 250, 961, 990))

# Interior: crop out the Instagram "5/7" chip, the mute button and the pastry tray.
photo("IMG_2192-display-table-pastries.jpg", "display-table", [480, 800, 1206], crop=(0, 120, 1206, 1190))
photo("IMG_2192-display-table-pastries.jpg", "pastries", [545, 1090], crop=(0, 1190, 1090, 1593))
photo("IMG_2192-display-table-pastries.jpg", "kids-shelves", [300, 540], crop=(20, 150, 560, 800))

# Low-resolution originals (about 190px wide). Shown as small prints only.
photo("IMG_2211-cafe-counter.jpg", "counter", [188, 376], quality=82)
photo("IMG_2209-shelves-ladder.jpg", "ladder", [188, 376], quality=82)
photo("IMG_2210-shelves-table.jpg", "shelves", [188, 376], quality=82)

# Latte shots: crop off the reel title text baked into the top of each frame.
photo("IMG_2199-latte-mural.jpg", "latte-mural", [335, 670], crop=(0, 212, 335, 597), quality=82)
photo("IMG_2198-latte-shelves.jpg", "latte-shelves", [335, 670], crop=(0, 195, 335, 597), quality=82)

# Logo: lift the copper line art off its cream background so it sits on any colour.
logo = Image.open(SRC / "IMG_2197-logo.jpg").convert("RGB")
bg = logo.getpixel((4, 4))
px = logo.load()
w, h = logo.size
alpha = Image.new("L", (w, h))
ap = alpha.load()
for y in range(h):
    for x in range(w):
        r, g, b = px[x, y]
        d = max(bg[0] - r, bg[1] - g, bg[2] - b, 0)
        ap[x, y] = min(255, int(d * 255 / 92))
copper = Image.new("RGB", (w, h), (176, 113, 60))
rgba = copper.copy()
rgba.putalpha(alpha)
box = alpha.point(lambda v: 255 if v > 40 else 0).getbbox()
full = rgba.crop((box[0] - 6, box[1] - 6, box[2] + 6, box[3] + 6))
full.resize((full.width * 2, full.height * 2), Image.LANCZOS).save(OUT / "logo-full.webp", "WEBP", quality=90, method=6)
# Emblem only: everything above the wordmark.
rows = [y for y in range(box[1], box[3]) if max(ap[x, y] for x in range(w)) < 30]
gap = max((y for y in rows if y > h * 0.55 and y < h * 0.75), default=int(h * 0.68))
emblem_alpha = alpha.crop((0, 0, w, gap))
ebox = emblem_alpha.point(lambda v: 255 if v > 40 else 0).getbbox()
emblem = rgba.crop((ebox[0] - 4, ebox[1] - 4, ebox[2] + 4, ebox[3] + 4))
emblem.resize((emblem.width * 2, emblem.height * 2), Image.LANCZOS).save(OUT / "logo-emblem.webp", "WEBP", quality=90, method=6)
print("logo-full", full.size, "logo-emblem", emblem.size, "bg", bg)

# Social share image: the wide mural shot at 1200x630.
og = Image.open(SRC / "IMG_2195-exterior-mural-wide.jpg").convert("RGB")
ow, oh = og.size
target_h = round(ow * 630 / 1200)
top = int((oh - target_h) * 0.42)
og.crop((0, top, ow, top + target_h)).resize((1200, 630), Image.LANCZOS).save(OUT / "og-mural.jpg", "JPEG", quality=80, optimize=True)
print("og-mural.jpg", (OUT / "og-mural.jpg").stat().st_size // 1024, "KB")
