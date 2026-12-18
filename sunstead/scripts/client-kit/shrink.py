"""Shrinks photos for a client site. Reads a JSON list of {src, dest, max} on stdin, writes each as
WebP no wider than `max` (and, for a wide photo, a second copy 1200 wide at `small`), turned the right way up, with the camera's hidden data (location, device,
date) left out, and prints a JSON list of {width, height, bytes, small}. Needs Pillow."""
import json
import os
import sys

from PIL import Image, ImageOps

jobs = json.load(sys.stdin)
out = []
for job in jobs:
    im = Image.open(job["src"])
    im = ImageOps.exif_transpose(im)
    im = im.convert("RGBA" if im.mode in ("RGBA", "LA", "P") and "transparency" in im.info or im.mode == "RGBA" else "RGB")
    if im.width > job["max"]:
        im = im.resize((job["max"], round(im.height * job["max"] / im.width)), Image.LANCZOS)
    os.makedirs(os.path.dirname(job["dest"]), exist_ok=True)
    # A fresh save carries no EXIF: nothing from the phone that took it reaches the website.
    im.save(job["dest"], "WEBP", quality=80, method=6)
    row = {"width": im.width, "height": im.height, "bytes": os.path.getsize(job["dest"]), "small": None}
    # A second, smaller copy for phones, when the photo is wide enough for it to be worth a file.
    if job.get("small") and im.width >= 1500:
        sm = im.resize((1200, round(im.height * 1200 / im.width)), Image.LANCZOS)
        sm.save(job["small"], "WEBP", quality=80, method=6)
        row["small"] = {"width": sm.width, "bytes": os.path.getsize(job["small"])}
    out.append(row)
json.dump(out, sys.stdout)
