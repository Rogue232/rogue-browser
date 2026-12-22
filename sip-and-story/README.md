# Sip and Story — preview site

A static site for Sip and Story, the bookstore and coffee shop at 2409 E 2nd Ave, Suite 4B in East Ybor, Tampa. Built by Sunstead Studio as a preview for the owner.

Six separate views: Home, Books, Cafe, Events, Visit, Our Story. The page is the cream stucco wall, and the ink line-art (bricks, potted plants, the arched yellow window, the street lamp) is drawn in the language of the shop's own mural.

## Edit the words

Every word on the site lives in [`content.json`](content.json). Change it, then rebuild:

```
node build.mjs
```

Anything whose value starts with `TODO` is a gap only the owner can fill. The site never prints a TODO: it shows a polite "to come from the owner" note, or leaves the line out. Set `preview.showOwnerNotes` to `false` to hide those notes for launch.

Open gaps right now:

| Where | What is needed |
| --- | --- |
| `leads.ownerEmail` | The owner's inbox for form alerts (see below) |
| `business.postalCode`, `business.phone`, `business.publicEmail` | Zip, phone and a public email, for the Visit page and search listings |
| `business.parking` | Where customers should park |
| `cafe.menu[].price` | Menu prices. None are shown until these are filled in |
| `events.kinds[].when` | Real dates for book clubs, readings and story time |
| `books.picks` | Three staff picks |
| `books.genres` | Confirm the section list (taken from what is visible in the photos) |
| `story.ownerText`, `story.muralTodo` | Owner story, and who painted the mural |
| `analytics.ga4MeasurementId` | GA4 ID. Tracking stays off until a real `G-…` ID is set |
| `site.url` | Final domain, used for canonical links, sitemap and structured data |
| Photo | No fireplace photo was supplied, so the home page uses a drawing there |

## Run it locally

```
npm install          # only needed for the local form server (wrangler)
npm run dev          # builds, then serves dist/ with the form function at http://localhost:8788
```

Plain preview without the form function: `node build.mjs && npx serve dist` (or any static server).

## Forms and lead alerts

All three forms (newsletter, event interest, contact) post to one Cloudflare Pages Function, [`functions/api/lead.js`](functions/api/lead.js). Each submission is emailed immediately:

- **To** the shop owner
- **Cc** `leads.ccEmail` (the studio)
- **From** `leads.fromEmail`
- **Reply-To** the customer, and the body says "You can reply to this email to reach the customer directly."

Until the owner's address is confirmed, alerts go to the studio copy address only and the subject is flagged `[owner email not set]`. No address is guessed.

Email is sent through [Resend](https://resend.com). The sending domain must be verified there.

### Environment variables

Set these in Cloudflare Pages → Settings → Variables and Secrets. Names only; no values are stored in this repo.

| Name | Kind | Purpose |
| --- | --- | --- |
| `RESEND_API_KEY` | Secret | API key for the email service. Required for forms to send |
| `OWNER_EMAIL` | Variable | Owner's inbox. Overrides `leads.ownerEmail` in `content.json` |
| `LEAD_CC_EMAIL` | Variable, optional | Overrides `leads.ccEmail` |
| `LEAD_FROM_EMAIL` | Variable, optional | Overrides `leads.fromEmail` |

For local testing copy `.env.example` to `.dev.vars`. Both `.env` and `.dev.vars` are gitignored.

If the key is missing or the email service fails, the visitor sees an error asking them to try again. A submission is never silently dropped behind a thank-you.

### Test the forms

```
npm run test:forms
```

This runs the real function locally, submits all three forms in a real browser against a mock of the email API, and checks recipients, copy address, sender, reply-to and the reply line. No real email is sent.

## Deploy to Cloudflare Pages

```
npx wrangler pages project create sunstead-sip-and-story --production-branch main
npm run deploy:preview
npx wrangler pages secret put RESEND_API_KEY --project-name sunstead-sip-and-story
```

Or connect the repository in the Cloudflare dashboard with root directory `sip-and-story`, build command `node build.mjs`, output directory `dist`.

## Photos

**No photo is ever enlarged.** Every photo is shown at or below the real pixel size of its file. Three things enforce that:

- `scripts/images.py` only resizes down. Asking it for a file wider than the original stops the script with an error.
- Each photo's frame carries the file's real width (`cap()` in `lib/layout.mjs`), and one CSS rule stops the frame growing past it, however wide the screen is.
- The three interior thumbnails that are only about 190px wide (counter, ladder, shelves) are not published at all. They stay in `photos-original/` as colour reference.

The home page hero is the painted wall, cropped from the top of the mural to a thin strip of sidewalk. That photo is 1024px wide, so 1024px is the widest it appears. The headline, hours and address sit on the cream paper above it. On screens wider than the photo, the wall carries on past its edge as ink drawings, and on very wide screens the front doors and the corner of the mural stand beside it on the same ground line. Phones show a closer crop of the same wall.

The Visit page hero is the same wide shot with the balcony left in, the way the corner looks from the street.

| Photo | Real width | Used for |
| --- | --- | --- |
| Wide exterior mural | 1024px | Home hero, Visit hero |
| Front doors | 1206px | Home (wide screens, find us), Our Story |
| Storefront in the sun, hedge cropped | 1200px | Home find us, Visit |
| Corner of the mural | 961px | Our Story, Home (very wide screens) |
| Display table and shelves | 1206px | Home, Books, Events |
| Pastries (crop of the display shot) | 1090px | Home, Cafe |
| Children's shelves (crop of the display shot) | 540px | Home, Books |
| Two iced lattes | 335px | Small prints only, social text cropped off |

Originals are kept untouched in `photos-original/`. `python3 scripts/images.py` (needs Pillow) writes the WebP files into `assets/img/`, cropping out Instagram overlays, the reel titles on the latte shots and a visiting vendor's sign.

Full-resolution originals from the owner's phone would let the hero run larger. Drop them into `photos-original/` under the same file names, raise the widths in `scripts/images.py` and `lib/layout.mjs`, and rebuild.

## Logo and colours

The logo mark (a steaming cup on a book, in an arched window) is redrawn as vector line art in `lib/art.mjs` (`logoMark`), traced from the shop's own logo file, so it is sharp at any size. The name beside it is live text in the headline serif, which is close to the logo's lettering but not the same typeface. If the owner has the logo as a vector file, swap it in.

The header uses the copper-on-cream version. The cream-on-terracotta version runs as a full-width band above the footer on every page.

Palette: cream `#FAF3E7`, espresso `#1C1512`, copper `#B0713C`, burgundy `#5E1F26`, brass `#C9A227`, terracotta `#9A5B3C`, mural green `#5F7247` (used sparingly). They are set once at the top of `static/styles.css`.

## Project layout

```
content.json          every word, plus hours, address and settings
build.mjs             builds dist/ from content.json (no dependencies)
lib/layout.mjs        page shell: head, SEO, structured data, header, footer
lib/pages.mjs         the six views
lib/art.mjs           the mural line-art, generated as SVG
static/styles.css     styles
static/main.js        menu, open-now status, form sending, scroll effects
functions/api/lead.js form handler (Cloudflare Pages Function)
scripts/images.py     photo conversion
scripts/test-forms.mjs end-to-end form tests
```
