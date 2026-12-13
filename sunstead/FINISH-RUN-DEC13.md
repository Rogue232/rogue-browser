# Finish run, Dec 13, 2026: working log

This file is the run's memory: decisions, what each phase found and shipped, and what is left for a
person. It is not deployed (the deploy zip is built from an allowlist).

## Decisions (owner, Dec 13)

- After payment: depends on the preview. Each preview is marked "ready to launch" (success page says
  live within 1 hour) or "mockup" (F1: finished site for review in 5 / 10 business days).
- Checkout: one checkout made by the site (server-created Stripe Checkout Session) with the build fee,
  the plan and, on Front Desk, the $350 setup, using the same prices as the 8 Payment Links. Payments
  match by price ID and session metadata, never by amount. The 8 links stay for sending by hand.
- Client sites (Carone, Lincoln): download, patch, redeploy. Previous deploy kept for rollback.
- Supabase: the owner runs SQL and pastes results. No Supabase key in this session.
- GA4: Carone G-FG87ZVBRTR, Lincoln G-F8J51JHYLX, Sunstead G-FQL6ZLLMZ0.
- Addendum: abuse protection (rate limits on every email-sending endpoint, IP ban in admin, fake-account
  detection, honeypot and spam scoring on public forms, data-request flood protection), proven in tests.
- Unanswered, so defaults used: money path first (0, 1, 2+3, 4, 5, 7, deploy, then 6, 8, 9, 10, 11);
  no personal name in any footer or email, page copy keeps "Nick" where it is; Maya's fact sheet is
  prepared but NOT pushed until the owner says "ship Maya".

## Phase 0: audit (done Dec 13)

### Status of every system

| System | Status | Evidence |
|---|---|---|
| sunsteadstudio.com public pages | RUNNING | live, 41 functions, GA4 tag present |
| Sunstead quote form | RUNNING, below standard | Netlify's own email notice to hello@ only; not through form-forward |
| Stripe: 8 Payment Links, matched by link ID | RUNNING, unproven with a real card | each checkout opened and read Dec 13 |
| Account + sign-in email on payment | RUNNING in code, unproven live | tests pass; no real payment yet |
| Client portal and owner view | RUNNING | deployed Dec 12; two-account proof not yet run |
| Sign-in cooldowns, consent records, two-step sign-in | RUNNING | deployed Dec 12; proof steps not yet run |
| Demo phone line (Maya) | RUNNING | live on Retell, price sheet matches /plans/ as of Dec 12 |
| form-forward (lead alerts for client sites) | RUNNING for Carone's route only | Lincoln has no owner row: copies go to hello@ only |
| Carone live site quote form | BROKEN since Dec 3 | the form only builds text to copy; nothing is sent |
| Lincoln live site forms | RUNNING to hello@ only | 2 test submissions "NOT forwarded: no owner configured" (Dec 9) |
| GA4 on Carone and Lincoln | NOT THERE | no gtag on either live site |
| Autopilot | BUILT-DARK | env switch off; migration-autopilot-dec6 never run in production |
| Fleet view, HQ sync, Fleet Pause, outbox | BUILT-DARK | migration-fleet-dec6 never run in production |
| Vendor cost audit, Retell teardown records | BUILT-DARK | migration-vendors-dec6 never run in production |
| Monthly report emails | BUILT-DARK | REPORTS_EMAIL unset; reports stored for the portal only |
| Google numbers in the portal (GA4, Business Profile) | BUILT-DARK | needs the Google OAuth env values |
| Admin two-step requirement | BUILT-DARK by owner's choice | stays off until the owner enrolls |
| Email pack v3.6 triggers (F1 to F12, #20, B1 to B3) | SPEC | not in the code |
| Preview bar, approve, request changes | SPEC | not in the code |
| Annual billing | SPEC | FAQ mentions $1,500/yr; no Stripe price, no code |
| Google Business Profile card | SPEC | not in the code |
| Rate limits beyond sign-in, IP bans, form spam scoring | SPEC | not in the code |
| Per-client scheduled checks with run logs | SPEC (daily site check exists) | health-check-run exists; the rest is not built |
| Fleet app with fictional seed data (Dec 1 prompt) | MOCKUP, not in this codebase | the admin Fleet view here reads real tables only |

### Contradictions with the locked facts (fixed in Phase 1)

- Terms section 2: "You pay the build fee in full when you start your build, before we build your preview."
- "First charge is 30 days after your site goes live": plans page, FAQ, plan cards, Terms section 2
  (which also says 31 in the same sentence).
- "every quote request": home hero, builds, plans, SEO pages, portal.
- Site files: "yours for one month of your plan" with no first-paid-month unlock.
- Terms call every plan month-to-month and never mention annual billing.
- Terms section 8 gives portfolio permission by default; the trust build made it an optional box.
- Footer says "Tampa Bay, Florida", not the Lutz address.

### Other findings

- Lincoln's Netlify spam folder holds 9 submissions (Dec 9 to 12). All 9 are sales pitches from SEO and
  video sellers: no customer was missed.
- Sunstead's own spam folder holds one from Nov 15 that reads like a real enquiry (a car detailer asking
  about a management plan and a redo). The owner should look at it in Netlify, Forms, Spam.
- Lincoln's site shows no public email address, so the address for its lead alerts must come from the owner.
- Carone's Dec 2 deploy had the working form; the Dec 3 deploy replaced it with the copy-only version.

## Phase 5, client-site half (pulled forward)

Memo: (1) the plan asks for forwarding checks; the live problem was worse, Carone's form sent nothing.
(2) Overbuilt for now: per-form consent records and lead events in GA4; a page view count is enough.
(3) Reordered: Carone first, ahead of every other phase, because it was losing requests.

### Carone Care (caronecarellc.com): LIVE, Dec 13 19:28 UTC

- Published deploy `6b1ef159c5a9ac3712edc73f`. Rollback point: `6b10dbfd5eec5b308eb1db03` (the Dec 3 deploy).
- The quote form now posts to Netlify Forms as `carone-quote` (the name form-forward routes to the owner).
  Before: the button only built a text summary on the page; nothing was sent from Dec 3 to Dec 13.
- Wording that said nothing is sent is gone. Button: "Send My Quote Request". Sent state: "Your request
  was sent. We'll be in touch about your quote." Failed state: "That didn't send. Check your connection
  and try again." (the typed details stay in the form).
- Consent line above the button, word for word from the kit, linking a new /privacy/ page in Carone's
  own colours and type. No email or phone is published on it (the site shows none); questions go
  through the quote form.
- Google tag `G-FG87ZVBRTR` in the head of both pages. The site is one page with hash routes, so a
  page view is also sent on each menu change.
- Footer: "Privacy policy" and "Site by Sunstead Studio" (links to https://sunsteadstudio.com).

Checks:
- Local copy, 3440 / 1920 / 1440 / 390: empty submit flags the 3 required fields and posts nothing;
  a filled form posts `form-name=carone-quote` with name, contact, service, details; sent and failed
  states show; no sideways overflow; no script errors. PASS.
- Draft deploy: Netlify registered the form (attribute stripped, hidden form-name added by Netlify);
  the POST returned 200 and Netlify stored the submission under `carone-quote`. PASS.
- That stored test landed in Netlify's spam folder (sent by a headless browser from a data centre,
  which is what a spam filter should catch). Spam never triggers the alert, so the email leg was
  NOT proven by me. The hook to form-forward is unchanged from Dec 2, when the owner's own test arrived.
  HUMAN STEP: one real submission from a phone with TEST-SWEEP in the message; it should reach the
  studio inbox within a minute and nobody else.
- Live, 3440 / 1920 / 1440 / 390: 200 on / and /privacy/, no overflow, no script errors, and a
  `page_view` to `G-FG87ZVBRTR` answered 204 by Google on both pages at every width. PASS.
- A handful of page views from these checks are in the GA4 property (about 15 on Dec 13).
- Not changed: Carone's layout caps at 1240px wide, so on a 3440 screen the page sits in the middle
  with wide margins. That is the site's design, outside this patch; a redesign item if wanted.
- Inline links in the small print (consent line, privacy text) are text-height, not 44px. Buttons and
  footer links are 44px.

### Lincoln Welding (lincolnfabfl.com): PATCH READY, NOT DEPLOYED

- Patch built and checked locally at all four widths: Google tag `G-F8J51JHYLX` on all 9 pages plus the
  new /privacy/ page, the consent line on the three forms, a footer privacy link, and the Netlify form
  attributes put back (Netlify strips them from served pages; a re-upload without them would stop the
  forms being collected).
- BLOCKED at deploy: the Netlify API started answering 401 Access Denied at about 19:35 UTC on Dec 13,
  minutes after the Carone publish. The saved token most likely reached its expiry date.
  HUMAN STEP: make a new Netlify personal access token (long or no expiry) and save it as the
  `api.netlify.com` network secret. Then: draft deploy, check the three forms register, publish.
- Lead alerts for Lincoln still reach the studio inbox only: no owner address is on file and the site
  shows none. HUMAN STEP: give the address (Owner view, Clients, Lincoln, Lead form routes).
- Lincoln's footer lists five counties under "Service area". The locked facts say no city-list footers;
  this is a short real service area, not a list of towns. Left as is; say if it should go.

### Why Carone broke

Both client sites are deployed by hand from folders on the owner's computer. The Dec 3 Carone redesign
went up from a source that never had the form wiring. Those folders are now behind the live sites:
`client-site-kit/tools/README.md` says what to carry over before either is rebuilt.

## Phase 1: site, Terms and Privacy alignment (built Dec 13, not deployed yet)

**Pushback memo.** (1) The new copy promises "we'll email you the exact date a few days before", which
is only true once the trial-ending email exists, so Phase 1 and Phase 4 ship in the same deploy.
(2) Overbuilt for zero paying clients: nothing in the copy; the legal edits are kept to listed, exact
replacements. (3) Reordered: site copy and legal text change together, so clients get one re-accept
prompt, not two.

**What changed**

- One source for the owner's sentences: `FREE_PREVIEW`, `FIRST_CHARGE`, `FILES_RULE`, `ANNUAL`,
  `LEADS_FORWARD`, `BUILD_ONLY`, `ADDRESS` in `site-src/lib.mjs`. Home, Plans, How it works, FAQ, About,
  the five local pages and the Terms read from them.
- Order of events everywhere: free site check, free preview ($0, no card), approve then pay, finished
  site for review in 5 or 10 business days, go live, first monthly charge about day 31.
- Terms: section 2 (free preview, build fee due only on approval, no charge, card hold or obligation
  before it; one date for the first charge and the refund deadline; Front Desk stated separately; annual
  billing; build-only exclusions; setup fee charged on approval), section 3, 9 and 10 (the files rule,
  refund window, annual cancellation), section 8 (portfolio permission is the optional box, no longer a
  default), the mailing address. Privacy: Google Analytics on client sites (one property per business),
  abuse-protection records, optional portfolio permission, the address.
- Both pages are version 2026-12-13 and marked material, so every client is asked to accept again.
- "Every quote request" is gone from the site, the plan cards in the portal, the catalog and the search
  descriptions. The build now fails if an old payment-order, charge-date or files line comes back.
- Footer and schema carry the Lutz address. No personal name beside it.
- Maya's fact sheet (`scripts/demo-line/agent.mjs`) matches the new facts. NOT pushed to the live line:
  it still answers with the Dec 12 sheet until the owner says "ship Maya".
- Wide screens: `assets/site.css` is now in rem and the root size grows with the window from 1600px, so
  the public pages fill a 1920 and a 3440 screen instead of sitting in a 1240px centre column. The header
  is pinned to the edges. Footer links and the plan jump links are 44px targets.
- Terms and Privacy gained an "On this page" list: a side rail from 1024px, a closed list on a phone.
- /plans/ has a "Without a plan" block with the two build-only prices and the owner's sentence.

**Checks**

- Greps over all 20 built pages: "in full at the start", "before we build", "payment to begin",
  "every quote request", "day 30", "30 days from today", "one month of your plan", "launch fee",
  "ADA compliant", SMS: 0 hits each. "30 days after" appears twice, both allowed (the re-accept window
  and the lead-download window). "at signup" appears once ("never at signup or checkout").
  Every "month-to-month" is scoped to monthly plans.
- `npm test`: 250 of 251 pass (the one known date-dependent snapshot test fails, as before). New test:
  the Dec 13 legal alignment (free preview, one charge date, files rule, annual, build-only, portfolio).
- Widths checked: 3440, 1920, 1440, 390 on Home, Plans, How it works, FAQ, Terms, Privacy, About,
  Welcome, Contact. Sideways overflow 0 on all 36. No tap target under 44px except links inside a
  sentence. Eyeballed: home hero and builds (1440, 1920, 3440), plans builds and build-only block
  (1440, 390), the five steps (1440), plans fine print (1440, 390), Terms (1440, 390).
- The rem conversion was compared against the old stylesheet before the wide-screen rules went in:
  FAQ, Plans and Terms at 1440 and 390 were pixel-identical; Home differed only by sub-pixel text
  smoothing in the hero.

**Judgment calls to confirm**

- Hero note lost "No contract." (annual billing now exists). Monthly plans still say no contracts in the Terms.
- A cancellation inside the refund window gets the build fee back AND can still buy the files for one
  month at the plan rate. That follows the files rule and the cancellation emails as written. It means a
  client could get $950 back and pay $150 for the site. The old Terms blocked that. Say if it should be blocked again.
- Added to the Terms, not in the owner's list: "A preview you don't approve stays with us and is not
  handed over"; "annual charges are not refunded for the unused part of a year"; "the setup fee is not
  refundable once your line has been set up" (from the cancellation emails); the refund covers builds
  on a plan (build-only has no stated refund rule: needs a decision).
- "First paid month" is defined as a paid month that has ended (the cancellation emails say "completed").
- Autopilot copy still says "every new lead" and Front Desk "every call it answers": outside the list.

**Still required: a lawyer's review of the Terms and Privacy before the first client. Nothing here is legal approval.**
A material change must also be emailed to active clients 14 days before it takes effect (Terms section 13):
that email is the owner's to approve.
