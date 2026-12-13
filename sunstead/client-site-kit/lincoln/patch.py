#!/usr/bin/env python3
"""Patch a downloaded copy of Lincoln Welding's live site (lincolnfabfl.com).

  python3 -I patch.py <downloaded site dir> <output dir>

Every replacement must match the expected number of times or the script stops. Design, photos and copy
stay as they are; this changes only:
  1. the Google tag for the client's own GA4 property in every page head (it replaces the empty GA4 slot)
  2. the three forms get their Netlify attributes back. Netlify strips `data-netlify` from the HTML it
     serves, so a re-upload of the served pages without it would stop the forms being collected.
  3. the contact consent line above each form's button, linking /privacy/
  4. a /privacy/ page in the site's own layout, and a footer link to it on every page
"""
import os, shutil, sys

GA_ID = "G-F8J51JHYLX"
BUSINESS = "Lincoln Welding &amp; Fabrication"
src, out = sys.argv[1], sys.argv[2]
here = os.path.dirname(os.path.abspath(__file__))

GTAG = ('<!-- Google tag (gtag.js) -->\n'
        f'<script async src="https://www.googletagmanager.com/gtag/js?id={GA_ID}"></script>\n'
        '<script>window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments)}'
        f'gtag("js",new Date());gtag("config","{GA_ID}");</script>')
SLOT = "<!-- GA4 slot: set GA4_ID in build.mjs to Lincoln's measurement ID. No ID on file, so no tag loads. -->"
CREDIT = '<a href="https://sunsteadstudio.com" rel="noopener">Site by Sunstead Studio</a>'
FOOT = '<span class="foot-links"><a href="/privacy/">Privacy policy</a>' + CREDIT + '</span>'
# One small style block per page: the stylesheet itself is left alone (it is cached by its version tag).
STYLE = ('<style>'
         '.foot-links{display:inline-flex;flex-wrap:wrap;gap:0 1.75rem}'
         '.form-consent{font-size:var(--fs-small);max-width:60ch;margin:1.75rem 0 0;text-wrap:pretty}'
         '.form-consent a{color:inherit;text-decoration:underline;text-underline-offset:.2em}'
         '.form-consent+.form-actions{margin-top:1.25rem}'
         '</style>')
LEGAL_STYLE = ('<style>'
               '.legal .wrap{padding-top:clamp(8rem,6rem + 6vw,13rem);padding-bottom:var(--sec)}'
               '.legal-grid{display:grid;gap:clamp(2rem,1rem + 4vw,6rem)}'
               '@media (min-width:64rem){.legal-grid{grid-template-columns:minmax(0,.85fr) minmax(0,1.15fr);align-items:start}}'
               '.legal-date{margin-top:1.25rem;color:var(--steel)}'
               '.legal-body{font-size:var(--fs-read);max-width:68ch}'
               '.legal-body h2{font-size:var(--fs-d4);margin:2.25em 0 .6em}'
               '.legal-body p,.legal-body ul{margin:0 0 1em;text-wrap:pretty}'
               '.legal-body ul{padding-left:1.2em}'
               '.legal-body li{margin-bottom:.35em}'
               '</style>')
CONSENT = ('<p class="form-consent">By submitting, you agree ' + BUSINESS + ' may contact you about your request. '
           '<a href="/privacy/">Privacy policy</a></p>\n  ')
FORMS = {"contact/index.html": "lincoln-quote", "contact/crew/index.html": "lincoln-crew",
         "contact/subcontractors/index.html": "lincoln-subcontractor"}

def swap(html, old, new, count, where):
    found = html.count(old)
    if found != count:
        sys.exit(f"STOP in {where}: expected {count} match(es), found {found}: {old[:70]!r}")
    return html.replace(old, new)

if os.path.exists(out):
    shutil.rmtree(out)
shutil.copytree(src, out)
pages = []
for root, _, names in os.walk(out):
    for n in names:
        if n.endswith(".html"):
            pages.append(os.path.relpath(os.path.join(root, n), out).replace(os.sep, "/"))

for rel in sorted(pages):
    p = os.path.join(out, rel)
    html = open(p, encoding="utf-8").read()
    html = swap(html, SLOT, GTAG + "\n" + STYLE, 1, rel)
    html = swap(html, CREDIT, FOOT, 1, rel)
    if rel in FORMS:
        name = FORMS[rel]
        tag = [t for t in html.split("<form")[1:]][0].split(">")[0]
        if f"name='{name}'" not in tag or "data-netlify" in tag:
            sys.exit(f"STOP in {rel}: unexpected form tag: {tag!r}")
        html = swap(html, "<form" + tag + ">", "<form" + tag + " data-netlify='true' netlify-honeypot='bot-field'>", 1, rel)
        html = swap(html, '<div class="form-actions">', CONSENT + '<div class="form-actions">', 1, rel)
    open(p, "w", encoding="utf-8").write(html)

# The privacy page: the thanks page's shell (head, header, footer) around the policy text.
shell = open(os.path.join(out, "contact/thanks/index.html"), encoding="utf-8").read()
start, end = shell.index("<main"), shell.index("</main>") + len("</main>")
page = shell[:start] + open(os.path.join(here, "privacy-main.html"), encoding="utf-8").read().strip() + shell[end:]
for old, new, count in [
    ("<title>Thanks | Lincoln Welding &amp; Fabrication</title>", "<title>Privacy policy | Lincoln Welding &amp; Fabrication</title>", 1),
    ('<meta name="description" content="Lincoln\'s office has your message.">', '<meta name="description" content="How Lincoln Welding &amp; Fabrication handles the details you send through this website.">', 1),
    ('<meta name="robots" content="noindex, follow">\n', '', 1),
    ("https://lincolnfabfl.com/contact/thanks/", "https://lincolnfabfl.com/privacy/", 2),
    ('<meta property="og:title" content="Thanks | Lincoln Welding &amp; Fabrication">', '<meta property="og:title" content="Privacy policy | Lincoln Welding &amp; Fabrication">', 1),
    ('<meta property="og:description" content="Lincoln\'s office has your message.">', '<meta property="og:description" content="How Lincoln Welding &amp; Fabrication handles the details you send through this website.">', 1),
    ("</head>", LEGAL_STYLE + "\n</head>", 1),
]:
    page = swap(page, old, new, count, "privacy/index.html")
os.makedirs(os.path.join(out, "privacy"), exist_ok=True)
open(os.path.join(out, "privacy/index.html"), "w", encoding="utf-8").write(page)
print("patched", len(pages), "pages + privacy/index.html ->", out)
