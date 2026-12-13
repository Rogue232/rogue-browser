import sys, json, os, urllib.request, urllib.parse, ssl
site_id, name, base = sys.argv[1], sys.argv[2], sys.argv[3]
N = "https://api.netlify.com/api/v1"
def get(url, raw=False):
    req = urllib.request.Request(url, headers={"Authorization": "Bearer placeholder", "User-Agent": "site-backup"})
    with urllib.request.urlopen(req, timeout=60) as r:
        b = r.read()
    return b if raw else json.loads(b)
site = get(f"{N}/sites/{site_id}")
dep = site["published_deploy"]["id"]
files = []
page = 1
while True:
    chunk = get(f"{N}/deploys/{dep}/files?per_page=100&page={page}")
    if not chunk: break
    files += chunk; page += 1
    if len(chunk) < 100: break
out = os.path.join(name, "site")
os.makedirs(out, exist_ok=True)
n = 0; total = 0; failed = []
for f in files:
    p = f["path"]
    dest = os.path.join(out, p.lstrip("/"))
    os.makedirs(os.path.dirname(dest) or ".", exist_ok=True)
    try:
        b = get(base + urllib.parse.quote(p), raw=True)
        open(dest, "wb").write(b); n += 1; total += len(b)
    except Exception as e:
        failed.append((p, str(e)[:60]))
json.dump({"deploy": dep, "files": [f["path"] for f in files]}, open(os.path.join(name, "manifest.json"), "w"), indent=1)
print(name, "deploy", dep, "| files listed", len(files), "| downloaded", n, "|", total // 1024, "KB | failed", failed[:8])
