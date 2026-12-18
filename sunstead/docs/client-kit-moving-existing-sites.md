# Moving Carone and Lincoln onto the client kit (a note, not a plan in motion)

Nothing here has been done. Both sites stay exactly as they are until the owner says otherwise.

## What it would take, for either site

1. **A template for the look they have.** The kit has HVAC and roofing looks. Carone (property
   maintenance) and Lincoln (welding and fabrication) each have their own design, so each needs
   `templates/<trade>/` built from its current pages, with before-and-after screenshots at four
   widths to show nothing moved. This is most of the work.
2. **A `client.json` from facts already on file.** `netlify/lib/gbp-packs.js` and the live pages
   hold most of them. Anything not on file is asked for, never guessed.
3. **Their own photos** copied into `clients/<slug>/photos/` with alt text. Both sites already use
   real photos, so no stand-ins.
4. **The form name must not change.** The kit names a form `<slug>-quote`. Using the slugs `carone`
   and `lincoln` gives `carone-quote` and `lincoln-quote`, the names already in use, so stored
   leads, routes and Netlify's form history carry on. The rows typed in `form-owners.js` win over
   the kit's, so the kit rows would replace them only when the typed rows are deliberately removed.
5. **Same Netlify site, same domain.** The kit deploys to a site named `sunstead-<slug>`; these two
   live on `carone-care-maintenance` and `lincolnfabfl`. The deploy command would need a per-client
   site-name setting, or the sites would be renamed. No DNS change either way.
6. **The Google tag stays theirs** (`G-FG87ZVBRTR`, `G-F8J51JHYLX`), typed once in `client.json` and
   taken out of `client-sites.js`, which would then read it from the kit.

## What is different about each

- **Carone:** its form has one "contact" box instead of separate phone and email fields. The kit's
  forms ask for both, which is better for reply-to, but it changes the form the customer sees. Its
  alert subject would change to "New quote request: <service> - <name>". The owner should hear both first.
- **Lincoln:** three forms (quote, crew, subcontractor). The kit builds one quote form per site, so
  the two non-lead forms would need a small addition to the Lead Catch module, or stay hand-built.
  It has more pages (work, about, two contact pages) than either template, and no alert address on
  file yet.

## Order that keeps risk low

Carone first (one page plus privacy, one form), as a preview on a new site, compared side by side
with the live one. Switch the domain only after one TEST-SWEEP request arrives. Lincoln after, once
the multi-form question is settled.
