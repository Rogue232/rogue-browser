# python3 -I tools/montage.py <shotsdir> <outdir>  — page review sheets (desktop + phone side by side, sliced)
import sys, os
from PIL import Image
d, out = sys.argv[1], sys.argv[2]; os.makedirs(out, exist_ok=True)
for name in ['home','services','work','about','contact','crew','subcontractors']:
    a = Image.open(f'{d}/{name}-1440.png'); b = Image.open(f'{d}/{name}-390.png')
    a.thumbnail((640, 10**6)); b.thumbnail((300, 10**6))
    H = max(a.size[1], b.size[1]); S = Image.new('RGB', (a.size[0] + b.size[0] + 20, H), 'white')
    S.paste(a, (0, 0)); S.paste(b, (a.size[0] + 20, 0))
    for i in range(0, H, 1900):
        S.crop((0, i, S.size[0], min(H, i + 1900))).save(f'{out}/{name}_{i//1900}.jpg', quality=78)
print(sorted(os.listdir(out)))
