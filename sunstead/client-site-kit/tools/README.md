# Patching a client's live site

Carone Care and Lincoln Welding are deployed to Netlify by hand; their source folders are not in this
repo. These tools change a live client site without the source:

1. `python3 -I pull.py <site_id> <name> <https://domain>` downloads the published deploy into `<name>/site/`
   and writes `<name>/manifest.json` (the deploy id is the rollback point).
2. `python3 -I ../<client>/patch.py <name>/site <name>/out` applies the client's patch. Each replacement
   must match exactly, or it stops and writes nothing.
3. `python3 -I deploy_draft.py <site_id> <name>/out [--keep /_headers=<sha> --keep /_redirects=<sha>]`
   uploads a draft (a private preview address; the live site is untouched). `_headers` and `_redirects`
   can't be downloaded, so pass their sha from `GET /api/v1/deploys/<id>/files`.
4. Check the preview, then publish: `POST /api/v1/sites/<site_id>/deploys/<deploy_id>/restore`.
   The same call with the old deploy id rolls back.

Netlify strips `data-netlify` from the HTML it serves. A page downloaded in step 1 has lost it, so a
patch must put it back on every form or the form stops being collected.

A test sent from a script lands in Netlify's spam folder (it is a script, and the filter is right), and
spam never reaches the alert email. Prove the email with one real submission from a phone, with
TEST-SWEEP in the message so it goes to the studio inbox only and is never counted.

**The source folders on the owner's computer are now behind the live sites.** Before rebuilding either
site from source, carry these patches into the source (Lincoln: set `GA4_ID` in `build.mjs`, add the
consent line and the privacy page; Carone: the form must post to Netlify as `carone-quote`). The Dec 3
Carone redesign was deployed from a source without the form wiring, and the live form sent nothing
from Dec 3 to Dec 13, 2026.
