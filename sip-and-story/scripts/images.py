#!/usr/bin/env python3
"""Convert the shop's original photos into the WebP files the site uses.

Run from the project root:  python3 scripts/images.py
Needs Pillow (pip install pillow). Originals live in photos-original/ and are
never modified. Crops remove Instagram overlays and third-party signage.
"""
from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "photos-original"
OUT = ROOT / "assets" / "img"
OUT.mkdir(parents=True, exist_ok=True)


def save(im, name, width, quality=76):
    """Resize DOWN to `width` and write WebP. Never enlarges: a file is only ever
    shown at or below its real pixel size, so asking for more than the source has
    is an error rather than a silent stretch."""
    w, h = im.size
    if width > w:
        raise SystemExit(f"{name}: asked for {width}px but the source is only {w}px wide. No upscaling.")
    height = round(h * width / w)
    out = im if width == w else im.resize((width, height), Image.LANCZOS)
    path = OUT / f"{name}-{width}.webp"
    out.save(path, "WEBP", quality=quality, method=6)
    print(f"{path.name:36} {width}x{height}  {path.stat().st_size / 1024:.0f} KB")


def photo(filename, name, widths, crop=None, quality=76):
    im = Image.open(SRC / filename).convert("RGB")
    if crop:
        im = im.crop(crop)
    for w in widths:
        save(im, name, w, quality)


# ---- Exterior. The wide mural shot is 1024px across, so 1024 is the most it is ever shown at.
# Home hero: just the painted wall, from the row of crosses down to a thin strip of
# sidewalk. The balcony above and the empty concrete in front are cropped away.
photo("IMG_2195-exterior-mural-wide.jpg", "mural-wall", [640, 1024], crop=(0, 205, 1024, 565), quality=80)
# Phone hero: the same wall, cropped in on the doors, the arched yellow window and the lamp.
photo("IMG_2195-exterior-mural-wide.jpg", "mural-phone", [390, 540], crop=(330, 208, 870, 568), quality=80)
# Visit hero: the same shot with the balcony left in, the way the corner looks from the street.
photo("IMG_2195-exterior-mural-wide.jpg", "mural-street", [640, 1024], crop=(0, 100, 1024, 612), quality=78)
# Full storefront in the sun, with the hedge in front cropped off.
photo("IMG_2193-exterior-balcony.jpg", "storefront", [480, 800, 1200], crop=(0, 540, 1200, 1326))
photo("IMG_2194-front-doors.jpg", "doors", [480, 800, 1206])
# Corner detail: crop out the visiting vendor's sandwich board.
photo("IMG_2214-corner-mural-plant.jpg", "mural-corner", [480, 961], crop=(0, 250, 961, 990))

# ---- Interior. One large shot; crop out the Instagram "5/7" chip, the mute button and the pastry tray.
photo("IMG_2192-display-table-pastries.jpg", "display-table", [480, 800, 1206], crop=(0, 120, 1206, 1190))
photo("IMG_2192-display-table-pastries.jpg", "pastries", [545, 1090], crop=(0, 1190, 1090, 1593))
photo("IMG_2192-display-table-pastries.jpg", "kids-shelves", [300, 540], crop=(20, 150, 560, 800))

# The three ~188px interior thumbnails (counter, ladder, shelves) are colour reference
# only and are not published. They stay in photos-original/ for the record.

# ---- Latte shots (335px). Crop off the reel title text baked into the top of each frame.
# Small files: shown as small prints only, never wider than 335px.
photo("IMG_2199-latte-mural.jpg", "latte-mural", [335], crop=(0, 212, 335, 597), quality=84)
photo("IMG_2198-latte-shelves.jpg", "latte-shelves", [335], crop=(0, 195, 335, 597), quality=84)

# ---- Logo (447px original). Lift the copper line art off its cream background so it can
# sit on the page colour. Kept at its real size and used small, in the header only.
# Anything larger uses the vector redraw in lib/art.mjs (logoMark).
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
# Emblem only: everything above the wordmark.
rows = [y for y in range(box[1], box[3]) if max(ap[x, y] for x in range(w)) < 30]
gap = max((y for y in rows if y > h * 0.55 and y < h * 0.75), default=int(h * 0.68))
emblem_alpha = alpha.crop((0, 0, w, gap))
ebox = emblem_alpha.point(lambda v: 255 if v > 40 else 0).getbbox()
emblem = rgba.crop((ebox[0] - 4, ebox[1] - 4, ebox[2] + 4, ebox[3] + 4))
emblem.save(OUT / "logo-emblem.webp", "WEBP", quality=92, method=6)
print("logo-emblem", emblem.size, "bg", bg)

# Social share image: the painted wall at its real size (1024px wide), no enlargement.
og = Image.open(SRC / "IMG_2195-exterior-mural-wide.jpg").convert("RGB")
og.crop((0, 160, 1024, 698)).save(OUT / "og-mural.jpg", "JPEG", quality=82, optimize=True)
print("og-mural.jpg", (OUT / "og-mural.jpg").stat().st_size // 1024, "KB")
