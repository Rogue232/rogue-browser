"""Draft-deploy a folder to a Netlify site by file digest (only changed files are uploaded).
  python3 -I netlify_deploy.py <site_id> <folder> [--keep <path=sha> ...]
Prints the deploy id and its preview URL. Publishing is a separate, explicit step (publish.py)."""
import sys, os, json, hashlib, urllib.request, urllib.parse, time
N = "https://api.netlify.com/api/v1"
H = {"Authorization": "Bearer placeholder", "User-Agent": "site-deploy"}
def call(method, url, body=None, ctype="application/json"):
    data = body if isinstance(body, (bytes, type(None))) else json.dumps(body).encode()
    req = urllib.request.Request(url, data=data, method=method, headers={**H, **({"Content-Type": ctype} if data is not None else {})})
    with urllib.request.urlopen(req, timeout=300) as r:
        b = r.read()
    return json.loads(b) if b else {}
site, folder = sys.argv[1], sys.argv[2]
files = {}
blobs = {}
for root, _, names in os.walk(folder):
    for n in names:
        p = os.path.join(root, n)
        rel = "/" + os.path.relpath(p, folder).replace(os.sep, "/")
        b = open(p, "rb").read()
        sha = hashlib.sha1(b).hexdigest()
        files[rel] = sha; blobs[sha] = (rel, b)
i = 3
while i < len(sys.argv):
    if sys.argv[i] == "--keep":
        path, sha = sys.argv[i + 1].split("=", 1); files[path] = sha; i += 2
    else:
        i += 1
dep = call("POST", f"{N}/sites/{site}/deploys", {"files": files, "draft": True, "title": "Sunstead patch: form send, consent line, privacy page, GA4 tag, footer credit"})
print("deploy", dep["id"], "state", dep.get("state"), "required", len(dep.get("required") or []))
for sha in dep.get("required") or []:
    if sha not in blobs:
        print("  MISSING locally:", sha); continue
    rel, b = blobs[sha]
    call("PUT", f"{N}/deploys/{dep['id']}/files{urllib.parse.quote(rel)}", b, "application/octet-stream")
    print("  uploaded", rel, len(b))
for _ in range(40):
    d = call("GET", f"{N}/deploys/{dep['id']}")
    if d.get("state") in ("ready", "error"): break
    time.sleep(3)
print("state", d.get("state"), "| url", d.get("deploy_ssl_url"), "| error", d.get("error_message"))
json.dump({"id": dep["id"], "url": d.get("deploy_ssl_url"), "state": d.get("state")}, open(os.path.join(os.path.dirname(os.path.abspath(__file__)), f"last-deploy-{site[:8]}.json"), "w"))
