# lincolnfabfl.com — reskin

Static multi-page site for Lincoln Welding & Fabrication. No framework, no dependencies.

    python3 -I tools/images.py   # photos/ → src/img/ (WebP sizes + share image)
    node build.mjs               # → dist/ (pages, _redirects, _headers, sitemap, robots)

Deploy `dist/` to the Netlify project **lincolnfabfl**. Netlify form detection must stay on:
forms `lincoln-quote`, `lincoln-crew`, `lincoln-subcontractor` post to `/contact/thanks/`.

GA4: set `GA4_ID` in `build.mjs` to Lincoln's measurement ID. No ID on file, so no tag loads.

Checks (serve `dist/` on :8765 first):

    python3 -I tools/verbatim.py dist          # every spec string present, word for word
    node tools/audit.mjs http://127.0.0.1:8765  # word counts, overflow, a11y basics, forms
    node tools/shoot.mjs http://127.0.0.1:8765 screenshots/after

`photos/` holds the job photos extracted from the original single-file site. The attached original was
cut off at 2 MiB, so `job-frame-rediron.TRUNCATED.jpg` is incomplete (bottom rows grey) and is not used.
