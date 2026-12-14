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

## Phases 2 + 3: Stripe wiring and preview-to-purchase (built Dec 13, not deployed yet)

**Pushback memo**

- Where the plan is wrong: "trial end must equal trial_ends_at set at go-live, not checkout" can't be done
  by a Payment Link alone. A link starts its trial at checkout. So go-live became a money action: the
  owner's Mark live writes the date and moves Stripe's trial end to the same second, and a guard keeps
  the checkout hold from running out before then.
- Overbuilt for zero paying clients: yearly billing inside the checkout, and the per-preview
  ready / mockup switch. Both were asked for (locked facts, owner's answer), so both are built.
- Cut or reordered: nothing cut. The eight hand-made links stay live as a second door; the site-made
  checkout is the one the preview bar uses.

**What shipped**

- **Previews** (Owner view → Previews): a record per free preview with the client's email, the preview's
  address, build, plan or none, extra pages, monthly or yearly, ready or mockup. No price is stored. The
  send box gives the client's link, the script tag, and the exact sentences the client will read.
- **The bar** (`preview-bar.js`, also `/preview/?p=TOKEN`): the price of approving, Approve & launch
  (build-only: Approve & pay), Request changes, "Site by Sunstead Studio". Shadow DOM, no cookies.
- **Approve** → one Stripe Checkout Session made by the site: build fee, extra pages, Front Desk setup,
  the plan; Terms box required; optional portfolio question; email prefilled; no signup first. It
  refuses to open if any Stripe price disagrees with the catalog (amount, currency, interval, active).
- **Request changes** → email to the studio inbox, reply-to the client. Nothing charged.
- **After payment**: `/welcome/` ("You're in. Your site is being launched — live within 1 hour.") for a
  ready preview; `/welcome/build/…` (5 or 10 business days) for a mockup; `/welcome/files/…` for
  build-only; Front Desk versions of each. All say the sign-in link is in their email.
- **Webhook**: finds the preview by the session's id, makes the account, sends the sign-in link, records
  the Terms acceptance (versions, wording, time, the address and browser that pressed Approve) and the
  optional portfolio yes, marks the preview paid. Build-only: same, with no plan.
- **Go-live rule**: Mark live writes `go_live_at` and `trial_ends_at` once and sets Stripe's `trial_end`
  to the same second. It asks first, in words, with focus on Cancel. Pressing it again changes nothing.
  Front Desk: the charge stays held for the phone line; the refund window still starts at go-live.
- **Hold guard**: Stripe's `trial_will_end` event and a daily run (09:37 UTC) push a hold that is within
  5 days of ending out 30 days while the client is still waiting on us. Logged, flagged, owner emailed.
  The client is never emailed by it.
- **Portal**: a paid client who isn't live sees "First month free: starts the day your site goes live"
  and no charge date. The owner sees "Paid, not live yet".
- **Security fix found on the way**: clients could edit their own `trial_ends_at` and portal add-on
  fields through the database's row rules (Dec 12 guard). The Dec 13 migration replaces the guard with
  an allowlist: business name, first name, phone, domain. To be proven with the two-account test in Phase 7.
- **Wide screens, portal**: `portal/portal.css` and the portal's inline sizes are now in rem with the
  same 1600px rule as the public site. Before, the portal was a 1128px centre column at 3440.
- The `/preview/` page sends analytics its address without the link token, and passes on only the
  site's origin when a link on it is clicked.

**Limits (proven to trigger in `tests/preview-checkout.test.js`)**

| Action | Limit | Past the limit |
| --- | --- | --- |
| Look at a preview link | 300 an hour per connection | 429 with Retry-After; allowed again as the hour slides |
| Approve | 10 an hour per link; 20 an hour per connection | 429 |
| Request changes | 5 an hour and 15 a day per link; 10 an hour per connection | 429 with Retry-After; no email sent |
| Blocked connection (`ip_blocks`) | any request | 403; a lifted block no longer applies |
| Limits table unreadable | looking and approving carry on; change requests are refused | 502, no email |
| Hidden field filled (a bot) | change request | answered 200, nothing sent, nothing counted |

**Checks**

- `npm test`: 280 of 281 pass. The one failure is the known date-dependent snapshot test. 30 new tests:
  quotes and sentences, form rules, success pages, session contents (Terms required, email prefilled,
  30-day hold, yearly 10×, build-only), price mismatch, the endpoint (approve, changes, 404/409/422/502/503),
  every limit above, go-live (same second on both sides, repeat press, Front Desk, already billing, Stripe
  refusal, save failure), hold and carry-over, the daily guard, the webhook end to end (account, consent,
  no charge date before go-live, hold pushed, then Mark live sets one date), owner actions, migration and
  schema in sync.
- Browser, four widths (3440, 1920, 1440, 390), no real services:
  the bar, 74 of 74 (embedded on a page with hostile styles, the `/preview/` page, sheets, errors,
  keyboard, reduced motion); the owner's Previews view, 54 of 54; Plan & billing and the Mark live
  question, 88 of 88; the nine post-payment pages, overflow 0 and no small tap targets on all 36.
- Found and fixed by those runs: filter buttons 36px on a phone; preview row actions wrapping; the send
  box opening scrolled past its heading; the sign-in header not pinned to the edges at 3440; the
  dialog's close button 40px on a phone; a save failure at go-live being blamed on Stripe.
- No Stripe call was made from this session (the key lives only in Netlify). The Stripe code is written
  against the API docs and tested with stand-ins. **Live proof is the owner's one real-card test.**

**Old Stripe links: list for deactivation. NOT deactivated. Needs the owner's OK after the real-card test passes.**

| Product | Link id | Price | Why |
| --- | --- | --- | --- |
| One-pager build | `plink_1UiNfS2OAFCAfHDMIXibTYvx` | $250 one-time | Dec 2 to Dec 7 price |
| Website build | `plink_1UiNhU2OAFCAfHDMOwaFGJOM` | $500 one-time | Dec 2 to Dec 7 price |
| Extra page | `plink_1UiNil2OAFCAfHDMFMHH4ECO` | $100 one-time | Dec 2 to Dec 7 price |
| Core | `plink_1UiNdZ2OAFCAfHDMpL36bxQw` | $130/mo | Dec 2 cohort; deactivate the link only. Keep the price: renewals at the locked rate still match it. |

The code keeps recognising all four so a purchase already in flight still lands.

**The owner's part, before this goes live**

1. Run `supabase/migration-finish-dec13.sql` (after the Dec 12 trust migration) and paste back its last
   result row, including `paid_plans_without_go_live_date`.
2. In Stripe → Webhooks → the sunsteadstudio.com endpoint: add the event `customer.subscription.trial_will_end`.
3. In Stripe → Settings → Billing → Subscriptions and emails: turn Stripe's own "trial ending" email off.
4. In Stripe → Settings → Public details: confirm the Terms and Privacy addresses are filled in. The
   Terms box on site-made checkouts needs them.
5. The Front Desk payment link charges the first $550 at signup today. Add a 30-day trial to that link
   in Stripe so it holds like the others (the site-made checkout already does).
6. After deploy: one real-card test from a preview (script comes with the hand-back).
7. For any paid client counted in step 1 without a go-live date: press Mark live once. For a client
   already billing it changes no charge and no deadline.

**Judgment calls to confirm**

- Build-only previews say "Approve & pay", not "Approve & launch": nothing launches on a files-only job.
- A yearly client's locked rate is stored as the monthly rate; each yearly charge is 10× it.
- The sign-in-link email sent after payment is outside the v3.6 pack (the pack has no template for it).
  Its wording gets settled in Phase 4.
- The preview tag has no integrity hash, on purpose: the script changes when the site is deployed, and
  a pinned hash would switch the bar off on every preview. It loads only from sunsteadstudio.com.

## Phase 4: email system, pack v3.6 (built Dec 13, not deployed yet)

**Pushback memo**

- Where the plan is wrong: the pack can't be sent "exactly" in five places, because it disagrees with
  what is built or says nothing. Its status words are Submitted / Done (the portal says Received / Live),
  its links say `#/requests/<id>` (now mapped to the Changes view), it has no sign-in-link email, no
  yearly wording for the trial-ending reminder, and no "payment in" email for a preview that is ready
  to launch. "27 templates" is 29 texts once F5-A to F5-D and F3's reminder are counted one by one.
- Overbuilt for zero paying clients: F7 to F9, the F10 / F11 digest lines, F5-C (a promise nobody has
  been made), F6's Monday batching, and the owner's record form. All were asked for, so all are built.
- Cut or reordered: nothing cut. Built first: the texts, the "never send with a blank" rule, and the four
  that touch money (#20, F1 / B1, F4, F5). F3 and F8 need facts only the owner has, so the owner starts
  F3 and both stay held until the record is filled.

**What shipped**

| Piece | Where | What it does |
| --- | --- | --- |
| The texts | `netlify/lib/email-pack.js`, source `docs/email-pack-v3.6.md` | 29 texts, word for word. `render(id, fields)` returns the email or the list of missing fields. Prices and dates come only from fields. Every client text ends with the mailing address, no name. |
| One door | `netlify/lib/mailer.js`, table `email_sends` | One send per event: the row is claimed first under a unique `(template, event_key)`, so a repeat webhook or a second button press sends nothing. A missing field holds the email, raises an owner flag naming the field, and never sends a blank. A send cut off mid-way is never re-sent by a machine. |
| Triggers | `netlify/lib/email-triggers.js` | Payment → F1 (mockup with plan) or B1 (build-only); nothing extra for a ready preview. Mark live → F4. Stripe's trial-ending event → #20. Cancellation → F5-A / F5-B / F5-D by where the client stands on `trial_ends_at`; un-cancel withdraws nothing already sent and re-arms the next one. A "cancel" in a client message → F12 to the owner. |
| The clock | `netlify/functions/email-run.js`, every 3 hours | Backup for #20 and F4, F2 at 48 hours, F3's reminder at 48 hours, F7 at 48 hours, F8 at 30 days, F9 at 45 days, F6 on Mondays, retries of held emails for 7 days, and the daily digest after 7am ET. |
| The hard gate | same run | A charge 2 days out or closer with no sent #20: owner flag plus one email to the owner per client per charge date. |
| Daily digest | `digest()` | "Sunstead daily digest: N sent, M held": counts by text, lead alerts forwarded, what is held and why, F10 / F11 lines. One a day. |
| Cancel button | `netlify/functions/plan-cancel.js`, `portal/views/plan.js` | Plan & billing → Cancel plan. The dialog says what happens before anything changes (refund or not, when the site stops, files, domain), all read from the account. It needs "Confirm it's you". Inside the free month the plan stops today; after it, at the end of the paid period, with **Keep my plan** until then. |
| Owner's side | Owner view → client → Emails | What was sent, what is waiting and why in plain words, Send now / Dismiss, intake ticks (logo, photos, services, domain), the record the emails read, and the three the owner starts (F3, B2, B3; F5-C and F5-D's no-refund wording when they apply). |
| Fleet Pause | `netlify/lib/email.js` | Client emails queue while paused. Lead alerts still go, from the alerts address, reply-to the customer. |

All 29 are Class 1 in the pack. Class 2 (a price, refund or cancellation conversation) has no code path:
nothing writes free text to a client, and no refund is ever issued by code.

**Checked**

- 316 tests, 315 pass (the one known date-dependent snapshot test). 61 are new for this phase
  (`tests/email-pack.test.js`, `tests/email-system.test.js`) plus one end-to-end Stripe story in
  `tests/preview-checkout.test.js`: reminder → cancel → refund → confirmation, each sent once.
- The cancel button and the Emails panel were driven in a real browser against the real server code
  at **3440, 1920, 1440 and 390**: 155 of 155 checks. No sideways scroll, 44px targets on the phone,
  focus starts on "Keep my plan", nothing in Stripe changes before the confirmation.
- A bug found on the way: **Mark live answered 502** once it reached the go-live step (a missing
  argument in `admin-client`). Fixed; a test now covers it.

**What is different from the pack, and why**

| Pack says | Built | Reason |
| --- | --- | --- |
| Status words Submitted / Done | Received / Live in status emails | The portal and CLAUDE.md lock those words. Owner to pick one. |
| Links to `#/requests/<id>` | Kept; the portal opens the Changes view | The view was renamed before the pack. |
| No sign-in email | `checkoutSignIn`: "Your Sunstead sign-in link" | A buyer can't reach the portal without it. **Needs the owner's OK on the wording.** |
| #20 speaks of a monthly charge | Yearly clients: #20 is held with a note to write to them | No approved yearly wording. |
| F1 for every payment | No F1 for a ready preview (the welcome page and F4 cover it) | F1 asks for things a ready preview already has. |
| F5-B "refund issued" | Held until a refund is on record in Stripe | The email states a fact; it waits for the fact. |
| F3 with a DNS snapshot | Owner starts F3 after ticking "DNS records incl. MX copied" | The snapshot tooling isn't built. Manual step. |
| Carone's alert footer | Gained the mailing-address line | Pack #9 plus "address everywhere". |

**Judgment calls to confirm**

- No first name on file holds the email (the pack opens "Hi {first},"). It is not sent as "Hi there".
- "First paid month" is read as: a monthly invoice was paid and the period it paid for has ended.
- F5-D says "no refund" only when the owner sends it that way; F5-C is owner-only.
- Fleet Pause queues #20 like any client email, so the gate still alerts the owner if a charge nears.
- F2 depends on the owner ticking what has arrived. Untouched ticks mean F2 lists everything.
- "Resend welcome" answers "nothing to send" for a paid client who isn't live, and for one past the free month.
- A buyer through a hand-made plan-only link now gets only the sign-in email; F4 states the charge at go-live.

**The owner's part**

1. The migration in Phases 2 + 3 step 1 now also makes `email_sends` and the record columns. Its check
   row should read `new_tables_with_rls` = 11 (4 until Phase 8 added `gbp_profiles`, 5 until Phase 9 added `pod_switches` and `pod_runs`, 7 until Phase 10 added the four Fleet tables) and `fleet_rules_in_place` = 3, and `email_fact_columns_added` = 14. Until it runs, payment
   and cancellation emails still go (unlogged), the clock skips, and the Emails panel says so.
2. Read the sign-in email and the status-word choice above and say yes or change them.
3. Open one of each on a phone once live (I can't see a real inbox from here).
4. Refunds stay yours: issue it in Stripe and the confirmation email goes by itself.

## Phase 5, server half: the lead-alert standard (built Dec 13, not deployed yet)

**Pushback memo**

- Where the plan is wrong: one standard doesn't fit every submission. Carone's form has a single
  "contact" box, so a customer can leave only a phone number, and then "You can reply to this email to
  reach the customer directly" is false. A copy to hello@ of Sunstead's own form is the same inbox twice.
  Lincoln has no owner address on file, so its alerts can't be forwarded until one is given.
- Overbuilt for zero paying clients: a class for forms that aren't quote forms. It exists only because
  Lincoln's site has a crew form and a subcontractor form that must not be counted as leads.
- Cut or reordered: nothing cut. The two things that need the Netlify token (the Lincoln deploy and the
  form hooks) wait for Checkpoint A.

**What shipped** (`netlify/functions/form-forward.js`, `netlify/lib/form-owners.js`)

| Site | Before | Now |
| --- | --- | --- |
| Carone | Reply-to was never set: the form's box is called "contact", and the code only looked for "email". A reply from the owner went to the alerts address. | Reply-to is the email typed into the contact box, on the owner's alert and on the hello@ copy. |
| Any site, customer leaves no email | The alert still said a reply reaches the customer. | That one line becomes "The customer didn't leave an email address, so a reply to this email won't reach them. Use the contact details above." A reply comes to hello@. |
| Sunstead (`sunstead-inquiry`) | Netlify's own notification only. | One email to hello@ from the alerts address, reply-to the sender. Not stored as anyone's lead. |
| Lincoln (`lincoln-quote`, `lincoln-crew`, `lincoln-subcontractor`) | Unknown forms: hello@ only, "add a row in the code". | Known business. Until an alert address is saved in Owner view → Lincoln → Lead form routes: hello@ only, marked "NOT forwarded: no alert address is on file". After: owner + hello@ copy. Crew and subcontractor submissions are named in the alert ("Form: Join the crew"), stored as `other`, never counted. |
| All | | From notifications@, mailing address in the footer, sent even during Fleet Pause. TEST-SWEEP anywhere in a submission: hello@ only, stored as a test, never counted. |

**Checked:** 15 tests in `tests/form-forward.test.js` (9 new): reply-to from the contact box, a named
email field wins over one in the message, a header-injection attempt never becomes a header, the
no-email wording, Sunstead's single email, Lincoln before and after an address is saved, crew forms
stored as `other`, TEST-SWEEP on all three. Suite: 325 tests, 324 pass (the known snapshot test).

**Not proven yet, and what unblocks it**

- No live submission has been sent through the new code: it isn't deployed. Checkpoint A deploys it.
- Sunstead's and Lincoln's forms need a Netlify "outgoing webhook" pointing at form-forward (Carone has
  one since Dec 2). I add them at Checkpoint A with the new Netlify token, copying Carone's address so
  the secret is never shown.
- After that: one TEST-SWEEP submission per site **typed by a person on a phone** (three in all). A
  machine-sent test lands in Netlify's spam folder and never reaches the alert, so I can't stand in.
- Once Sunstead's hook works, switch off Netlify's built-in email notification for `sunstead-inquiry`
  or each enquiry arrives twice.

**Judgment calls to confirm**

- The no-email sentence is not in the pack. It replaces one line only when the pack's line would be untrue.
- Lincoln's crew and subcontractor alerts use the same approved text ("New quote request from your
  website"), with the form named on the first line. Say if those two should have their own wording.
- Migration: the finish migration now also allows the `other` class; its check row has `leads_allow_other` = true.

## Phase 7: trust proof and abuse protection (built Dec 13, not deployed yet)

**Pushback memo**

- Where the plan is wrong: proof steps 1 to 6 are yours to run, by your own rule (no key leaves your
  hands), so I can prepare and dry-run them but not complete them. Step 4a no longer exists: signup is
  closed, payment makes the account. The largest abuse hole is not in this codebase: Supabase's own
  signup, reset and one-time-code addresses accept the public key that sits in every page, so a limit in
  our functions can be walked around until two settings change in the Supabase dashboard (below). And
  "rate-limit form alerts" must never lose a lead, so a limit there can only hold the email, not the row.
- Overbuilt for zero paying clients: fake-account detection while signup is closed, and a block list
  with a screen when nothing is attacking. Both are small and built; neither will fire often.
- Cut or reordered: no periodic sweep for accounts that forge "made by checkout" (the check at creation
  already catches it; if Supabase's webhook misses one, the account still shows in the client list). No
  hidden field on the preview's Request changes form (it is already limited per link and per connection).

**What shipped**

- One list of limits, `netlify/lib/abuse.js`, in front of every action that sends email or files a
  request. A refused request gets 429 with the wait in words and in a `Retry-After` header, is not
  counted, and writes one audit row an hour per limit per subject.
- **Password reset goes through us now** (`auth-recover`, the 46th function). The sign-in page used to
  ask Supabase directly. Same answer whether or not the address has an account.
- **Block list**: Owner view → Security → Blocked connections. Block (asks first), Lift, reason and who.
  A blocked connection gets 403 on sign-in, reset, signup, the preview link and the client actions. It
  refuses to block your own connection. Limits that were hit in the last 24 hours list beside it with a
  Block button each.
- **Fake accounts**: an account not made by checkout, a preview or you is scored (throwaway email
  domain, keyboard-mash names, links or spam wording in the business name, several new ones in an
  hour). At 50 or more: no welcome email, one note to hello@ (5 an hour at most), and it waits in
  Security → "New accounts to check" with **It's real** (sends the held welcome once) or **Remove**
  (retypes the address; refuses anything with a plan, a Stripe customer or admin rights).
- **Public forms**: one spam score for every form (hidden field, 3 or more links, spam wording,
  throwaway address, noise). 60 or more: stored as spam, the owner is not emailed, hello@ gets a "Held
  as spam" note (10 an hour per form at most). Flood guard: past 30 alerts an hour to one owner, alerts
  pause, the studio is told once, every submission is still stored.
- **Data requests**: export and deletion are limited per account and per connection, on top of the
  sign-in and the fresh "Confirm it's you" they already need.
- The portal shows the server's sentence when a limit is hit, not a raw code.

**Thresholds** (per hour / per day; "connection" is the visitor's IP address)

| Action | Limit |
| --- | --- |
| Password reset email | 5 / 20 per connection; 3 / 6 per email address |
| Signup (only if reopened) | 3 / 10 per connection; 3 a day per email address |
| Sign-in email change | 3 / 6 per account |
| Password change | 5 / 10 per account |
| Two-step off, new backup codes | 5 / 10 per account (shared) |
| Data export | 5 / 20 per account; 30 an hour per connection |
| Deletion request or take-back | 3 a day per account; 10 a day per connection |
| Cancel plan or take-back | 5 a day per account |
| Client message | 20 / 60 per account |
| Change request | 10 / 30 per account |
| Reply or approval on a request | 20 / 60 per account |
| File upload | 30 / 100 per account |
| Lead alert | 30 / 100 per form; 5 an hour per sender |
| "Held as spam" note to the studio | 10 an hour per form |
| "New account to check" note | 5 an hour |
| Preview link (from Phase 3) | look 300 an hour per connection; approve 10 an hour per link, 20 per connection; changes 5 / 15 per link, 10 an hour per connection |
| Sign-in (from Dec 12) | 5 misses pause the account 15 min, then 1 h, then 4 h; 30 misses pause the connection |

The sign-in link email has no public "send me one" address: it goes once per payment, from the Stripe
webhook, which checks Stripe's signature. Two-step codes come from an authenticator app, not email.

**If the limits table can't be read:** public senders (reset, signup, preview) send nothing and answer
"try again shortly". Signed-in actions carry on. Lead alerts carry on. Before the finish migration has
run, password reset alone still works as it did, so nobody is locked out by a pending update.

**Proven** (`tests/abuse.test.js`, 60 tests; suite 386 tests, 385 pass, the known snapshot test aside)

- Every threshold in the list has a generated test: N go through, N+1 is refused with 429 and the exact
  wait, the refused one isn't counted, one audit row, open again after the wait. A last test fails if
  any limit in the list was never exercised.
- A registry test reads every function: each one that can send email is limited, admin-only, signed,
  secret-checked or scheduled. A new sender that is none of those fails the suite.
- Block list, spam hold, flood guard (all rows stored), fake-account scoring, both owner answers and
  their refusals, fail-closed and fail-open, the signup page and the sign-in page wiring.
- Security view at 3440, 1920, 1440 and 390 over the real handlers: 81 of 81 checks. No sideways scroll,
  44px targets and about 20px edges at 390, full width at 1920 and up, dialogs restate what they act on.
- Trust proof dry run on a local Postgres 16 stand-in: both migrations; isolation 58 of 58 `true` on the
  production path and on a fresh install; 0 of 52 public tables without row security; cleanup clean.
  The isolation file gained 21 checks for today's tables and the charge-date guard.
- Carone's live page (read only): the consent line and its GA4 tag are both there.

**Not proven, and what unblocks it**

- The proof on the real database and portal: `supabase/proof-trust-dec12/README.md`, steps 0 to 6, yours
  to run after the deploy (step 0 before it). About ten minutes.
- Nothing here is live until Checkpoint A deploys it.

**Only you can do**

- Supabase dashboard → Authentication → Sign In / Providers: turn off **Allow new users to sign up**
  (accounts are made by the server after payment, which this does not affect). Then Authentication →
  Rate Limits: keep the email limit low. Without these two, the limits above can be bypassed by calling
  Supabase directly.
- Run `supabase/migration-finish-dec13.sql` before the deploy (it makes the counter and block tables).
- Admin two-step stays off (`admin_two_step_required` = off) until you say you've enrolled.

**Judgment calls to confirm**

- The numbers are mine, sized for a studio with a handful of clients: say if any should move.
- Wording outside the email pack, to the studio or on screen only: the "Held as spam", "Lead alerts
  paused" and "New account to check" notes, and the 429 / 403 sentences.
- Remove uses the standard confirm button with the address typed in it, not a red one.

## Phase 6: GA4 on all three sites, and real numbers in the portal (built Dec 14, not deployed yet)

**Pushback memo**

- Where the plan is wrong: the portal's numbers were already real (the Dec 7 build counts leads and calls
  from stored rows and shows Google's numbers only when pulled). What was missing is the connection, not
  the card: the two IDs you sent are tag IDs (G-…), which go on the websites; the daily pull needs each
  property's number and a Google sign-in for the studio account, and only you can make those. And
  "firing verified" on Lincoln can only be shown on the local patched copy until the Netlify token works.
- Overbuilt for zero paying clients: a daily Google pull over OAuth for two sites whose numbers you could
  read in GA4 yourself. It is built and tested against a stand-in for Google, not against Google.
- Cut or reordered: no lead events in GA4 (the portal counts leads from the form itself, which is exact;
  GA4 is used for visitors only). No per-client tag field in the Owner view: the three tags live in one
  code file until there is a fourth site.

**Found and fixed: the preview link's token would have gone to Google Analytics**

- Phase 3 gave the preview page (`/preview/?p=TOKEN`) a setting meant to keep the token out of analytics.
  Measured in a real browser on Dec 14: the Google tag ignores that setting and reports the page's query
  string anyway. (It does drop the part after `#`, so sign-in and reset links were never exposed.)
- Fix: that page carries no Google tag at all. A test fails if one comes back. Nothing leaked: Phase 3
  has never been deployed.

**What shipped**

- `netlify/lib/client-sites.js`: the three sites, each with its own tag, pages and forms. One property
  per site; a test fails if two share a tag, if a patch writes a different tag than this file names, or
  if a sitemap page is missing from the list.
- `scripts/ga4-verify.cjs`: opens every page in a real browser and checks the page names one tag and it
  is the site's own, the tag is in the head, Google has a property behind the ID, a page view is sent to
  that ID and no other, and the address sent carries no query string. The hits are answered locally, so
  a run adds nothing to anyone's numbers.
- When Google access stops (Google answers 403 or 404 to the daily pull): the client's portal says
  "Google access stopped working" with no number, the owner's exception queue gets one item the same
  day, and it closes by itself when a pull works again. Before, the portal said "Sunstead has been told"
  and nothing told you. A passing Google error (500) changes nothing and raises nothing.
- Owner view → client → Google: a tag ID typed where the property ID goes is refused with what it is and
  where the number is (GA4 → Admin → Property details).

**Firing, verified**

| Site | Where | Result |
| --- | --- | --- |
| sunsteadstudio.com, `G-FQL6ZLLMZ0` | live | 17 of 17 pages that exist live fire it |
| sunsteadstudio.com | this build, served locally | 23 of 23 pages fire it; `/preview/` sends nothing |
| caronecarellc.com, `G-FG87ZVBRTR` | live | 2 of 2 pages fire it |
| lincolnfabfl.com, `G-F8J51JHYLX` | patched copy, served locally | 9 of 9 pages fire it |
| lincolnfabfl.com | live | **no tag yet**: the patch waits for the Netlify token |

Google's tag script carries a property's settings for all three IDs (a made-up ID gets a bare script),
so all three properties exist. Re-run after the deploys: `node scripts/ga4-verify.cjs all`.

**Portal numbers, checked** (the real `portal-data` code over a stand-in database; Home and Analytics at
3440, 1920, 1440 and 390; 156 of 156 checks; screenshots eyeballed)

| State | What the client sees |
| --- | --- |
| Nothing yet, Google never connected | Leads 0, "0 in November"; Visitors, Calls from Google, Reviews: a dash and "Google access not connected yet" |
| Connected, with numbers | 7 leads against 4; "Not counted this month: 1 test, 2 spam"; visitors 312 against 280; 41 reviews, 4.8 |
| Google Analytics access stopped | Visitors: a dash and "Google access stopped working"; Business Profile numbers still show |
| Connected, honest zeros | Visitors 0, calls 0, reviews 0: a zero, never a dash |

Tests: `tests/google-numbers.test.js`, 11 tests. Suite: 397 tests, 396 pass (the known snapshot test).

**Not proven, and what unblocks it**

- The daily pull has never talked to Google. It stays dark until the three `GOOGLE_OAUTH_*` values are
  set in Netlify.
- Lincoln's tag on the live site: the Netlify token.
- That each property receives hits in GA4's own Realtime view: only someone signed in to GA4 can look.

**Only you can do** (about 20 minutes, once)

1. In each client's GA4 (Carone, Lincoln): Admin → Property access management → add the studio Google
   account as **Viewer**. Skip it if that account made the properties.
2. Google Cloud console, signed in as the studio account: new project → enable **Google Analytics Data
   API** → OAuth consent screen, user type **Internal** (a Workspace account; with External + Testing the
   sign-in expires every 7 days) → Credentials → OAuth client ID → Web application → redirect URI
   `https://developers.google.com/oauthplayground`.
3. Google's OAuth Playground → the gear → "Use your own OAuth credentials" → the client ID and secret →
   scope `https://www.googleapis.com/auth/analytics.readonly` (add `…/auth/business.manage` for Phase 8)
   → authorize as the studio account → exchange for tokens.
4. Netlify → Site settings → Environment variables: `GOOGLE_OAUTH_CLIENT_ID`,
   `GOOGLE_OAUTH_CLIENT_SECRET`, `GOOGLE_OAUTH_REFRESH_TOKEN`. Straight into Netlify; never into chat.
5. Owner view → Carone → Google: the property ID (the number in GA4 → Admin → Property details), Save,
   **Pull now**. Same for Lincoln. "Connected" appears only after a pull works.
6. In each GA4 property: Admin → Data retention → 14 months (the Privacy page says 14).

**Judgment calls to confirm**

- "Google access stopped working" is new on-screen wording, outside the email pack.
- The preview page loses its page-view count in Sunstead's own GA4. The alternative was sending tokens.

## Phase 8: Google Business Profile card and the two packs (built Dec 14, not deployed yet)

**Pushback memo**

- Where the plan is wrong: the spec's six statuses are ours, not the client's, so the client sees three
  steps and we keep six behind them. Google makes the owner verify, so "we're managing it" can never
  mean we made or verified the profile. "Confirmed on Sunstead's end" is, today, you accepting the
  Manager invite and pressing a button, because the Business Profile API needs Google's approval first.
  And "the Lincoln pack is the template" points at nothing on file: both packs are built from each
  live site's facts, with every unknown asked, never guessed.
- Overbuilt for zero paying clients: automatic site embeds (review button, map, `sameAs`), photo upload
  and a description generator, for two profiles you could set up by email.
- Cut or reordered: nothing writes to Google. Photo upload is cut from the form (Carone's site photos are
  illustrative and must not go to Google; the pack says so). The description is a plain draft from the
  client's own answers that they edit. The review button, map and schema go on a site by hand and are
  then marked. Changes after connection use the existing change-request flow.

**What shipped**

- **Client portal → Home → "Google profile"**, and its page (`#/home/google`). Three steps:

  | Step | Behind it | What the client reads |
  | --- | --- | --- |
  | 1. Confirm your details | Not started | "Check the details Google will show for your business. It takes about five minutes." |
  | 2. Verify with Google | Info complete | "Your details are saved. Next, create or claim the profile on your own Google account and verify it with Google. Only you can do that part." |
  | 2. Verify with Google | Verification pending | "Google is verifying your business. When that is done, add Sunstead as a Manager." |
  | 2. Verify with Google | Manager invited | "Thanks. We are checking the Manager invite on our end. This changes to done once we have confirmed it." |
  | 3. Done, we're managing it | Connected | "Sunstead has Manager access and keeps your profile accurate. You are the owner, and it stays yours." |
  | 3. Done, we're managing it | Live on site | the same, plus "and your website links to it" |
  | (if access breaks) | Access stopped working | "Our access to your profile stopped working. We have been alerted, and we will email you if we need you to add us again." |

- **Step 1, the form**: name, category (36 trades or their own words), services, phone, website (their
  domain, filled in), a storefront address **or** service areas, hours, description with "Write a draft
  for me", the Google account that will own it, and whether a profile already exists. Pressing Confirm
  early names each missing answer and saves nothing; an error clears as its answer is given.
- **Step 2, the pack**: five steps (sign in, find or create, enter the details, verify, add us), every
  answer with a Copy button, Google's own pages linked, and these sentences word for word:
  "Choose Manager, not Owner. You stay the owner of your profile, and you can remove us at any time."
  "Google decides how you verify: usually a short video of your work, sometimes a code by phone, email
  or postcard. Only you can do this step. We can't verify for you." "Reviews come only from real
  customers. We never write, buy or trade reviews, and we never ask you to."
- **The expectation line**, on the page and in both packs: "The first 30 to 60 days are quiet for most
  new or newly claimed profiles: Google is still checking the details and starting to show the profile.
  We set it up correctly and keep it accurate. Where and how often Google shows it is Google's
  decision, and nobody can promise that."
- **Manager, never Owner; connected only on our end.** "I've added Sunstead as Manager" leaves the card
  on step 2, emails the studio inbox once and puts one item in your exception queue. Owner view → the
  client → Google profile → **Confirm manager access** restates what you are confirming and asks which
  access Google shows: **Manager** flips the card to Done; **Owner** is refused and logged. A client has
  no way to mark it: the function ignores the field, the table has no client write rule, and the page
  has no such button (all three tested).
- **Owner view → client → Google profile**: status, what is still needed from the client, the pack's
  questions to ask them, Edit details (with "The client confirmed these exact details to me" for answers
  that came by email), Place ID / Maps link / review link, and "Website links to it now". Once those are
  saved the client's page shows "See it on Google" and "Copy your review link".
- **Guardrails in code**: a service-area business is never asked for a street address and none is
  stored; town lists in the name or description are refused; the studio's own address can't be entered
  as the owning account; a correction to a managed profile must be complete and keeps it managed.
- **The packs**: `client-site-kit/gbp/lincoln-pack.html` and `carone-pack.html`, written by
  `node scripts/gbp-pack.cjs` from `netlify/lib/gbp-packs.js`. Each opens with the answers still needed:
  Lincoln: hours, shop or yard address or none, the owning Google account, any earlier profile, own-job
  photos. Carone: phone, real service areas, hours, the owning Google account, any earlier profile,
  own-job photos (not the website's illustrative ones), and whether "LLC" belongs in the name.
  How to send one: `client-site-kit/gbp/README.md`.
- New: function `gbp-profile` (47 functions now), table `gbp_profiles` (section 8 of
  `supabase/migration-finish-dec13.sql`), limit `client.gbp` (15 an hour, 40 a day per account).
  ORCHESTRA station D4.13 is retagged as built in part and is in the registry.

**Checked**

- `tests/gbp.test.js`: 19 tests (steps and wording, validation, the function, "a client can't mark it
  connected", the limit triggering at the 16th save in an hour, behaviour before the migration, the
  owner's actions with the Owner refusal, the packs equal to the generator's output). Suite: 418 tests,
  417 pass (the known snapshot test).
- A real browser over the real handlers and a stand-in database, at **3440, 1920, 1440 and 390**:
  242 of 242 checks. Client card, form, pack and done state; owner panel, both dialogs and the exception
  item; both standalone packs. No sideways scroll, 44px tap targets and about 20px edges at 390, content
  fills the width at 1920 and 3440, headline line-height at least 0.95, Copy answers "Copied", no script
  errors. Screenshots eyeballed; four things they showed were fixed (stale errors after a fix, a button
  crowding the paragraph above it, pack fields too narrow on a phone, 40px "Closed" tick rows).
- Local Postgres 16 stand-in: the finish migration's check row reads `new_tables_with_rls` 5 and runs
  twice cleanly; isolation proof **62 of 62** `true` on the production path and on a fresh install
  (4 new rows: a client reads 0 Google profile rows, changes 0, can't add one; signed out reads 0);
  0 of 53 public tables without row security.

**Not proven, and what unblocks it**

- Nothing here has touched Google or a real client. The first real proof is Lincoln or Carone going
  through it: their answers, their verification with Google, their Manager invite.
- The live card needs the deploy (the Netlify token) and the finish migration (now with section 8).
- "Connected by a working daily pull" needs the Phase 6 Google sign-in plus Google's Business Profile
  API approval. Until then Connected always comes from your Confirm press.

**Only you can do**

1. Send each pack by email and get the answers back (list above). Put them in Owner view → the client →
   Google profile.
2. The clients verify on their own Google accounts (Google's video, phone, email or postcard).
3. Accept each Manager invite as the studio Google account, then **Confirm manager access** → Manager.
4. Save each Place ID, Maps link and review link. Add the review button, map and `sameAs` to each site
   by hand (a small patch like Phase 5's), then mark "Website links to it now".
5. Ask Google for Business Profile API access for the Cloud project made in Phase 6.

**Judgment calls to confirm**

- All the on-screen sentences above are new wording, outside the email pack, including the note the
  studio inbox gets ("Manager invite is sent") and the packs' "reply to the email this pack came with".
- Suggested categories: Lincoln "Roofing contractor" (the site leads with metal roofing; "Metal
  construction company" is the other fit), Carone "Pressure washing service". Each pack says it is the
  client's call.
- A service-area business is never asked for a street address at all (Google asks for one privately at
  verification; that stays between them and Google).
- The limit numbers (15 an hour, 40 a day) are mine.
- The "Google access not connected" exception item from Phase 6 stays until a daily pull works, even
  for a client whose profile you have confirmed by hand.
- "The client confirmed these exact details to me" lets you confirm details on a client's behalf.
- The tick rows in the existing hours form grew from 40px to 44px tall.

## Phase 9: Autopilot activation test, kill switch, exceptions (built Dec 14, not deployed yet)

**Pushback memo (given before building)**

1. *Where the plan is wrong.* A live activation can't happen from here: production has no Autopilot
   tables and no switches, and I can't deploy. And "approved templates" don't exist yet: the email pack
   (v3.6) covers Sunstead's emails to its clients, not the four emails a client's customer receives.
2. *What is overbuilt for zero paying clients.* A one-button activation test for a feature nobody has
   bought. Built anyway, because "not sellable until this passes" needs a pass or fail that can be
   repeated and that the code itself obeys.
3. *What I cut or reordered.* No screen to switch Autopilot ON for a client: on stays a row in the code
   plus your say-so, off is one button. Reply-to-stop needs inbound email, which isn't set up, so every
   follow-up carries a signed stop link instead. Bounce and complaint handling is not built.

**State**

| Part | State |
|---|---|
| Engine (instant reply, day 2, day 7, review request, WON / LOST / JOB DONE) | BUILT-DARK |
| Stop switch, activation gate, late-step rule, lead stop link, exceptions | BUILT-DARK (new) |
| Activation test, run locally over stand-ins | RAN, passed (below) |
| Activation test on the live site | NOT RUN: needs the deploy, two SQL files and two settings |
| The four lead-facing email texts | WAITING for your approval (`docs/autopilot-emails.md`) |

**What shipped**

- **Stop switch (kill switch).** Owner view → Fleet → Autopilot → **Stop Autopilot for everyone**, or
  **Stop** beside one business. One press and a confirmation that restates the effect; no deploy, no
  setting to change. Any admin can stop; only the owner can resume (the server refuses anyone else and
  logs it). The engine reads the switch before every email. If it can't read it, it sends nothing and
  tells you (one queue item a day, at most four emails a day).
  Stopped means: a new lead gets the plain alert and no sequence; follow-ups that are due wait; JOB
  DONE records the status but sends no review request and the owner's page says why.
- **The gate, in code.** A business that isn't the test business sends nothing unless the *latest*
  activation run on this site passed. A run that never finished counts as not passed. A later failed
  run closes the gate again. Held follow-ups put one item a day in your queue, so it is never silent.
- **Late steps are skipped, never sent late.** The instant reply after 1 day, a follow-up after 3 days.
  Each skip is logged. This also stops a stopped business from filling the queue for everyone else.
- **The lead's own stop link** under both follow-ups. It opens a page with one button (so an email
  scanner opening the link changes nothing); pressing it stops that request's follow-ups. It works
  while Autopilot is stopped or switched off. Its signature can't be turned into WON, LOST or JOB
  DONE, and theirs can't be turned into a stop.
- **Exceptions alert.** Each of these puts one item in the exception queue and emails the studio inbox
  once (the same problem raised again adds nothing; if the queue can't be written, the email still
  goes and says it is the only record): a send that failed three times (it stops trying); a send cut
  off part-way (marked "not confirmed", never re-sent by a machine); JOB DONE with no review link on
  file; the stop switch unreadable; the gate holding a client's follow-ups.
- **A footer under every email to a lead**: who it was sent for, Sunstead Studio, the mailing address.
- **Run log and switches as shared tables** (`pod_runs`, `pod_switches`, section 9 of the finish
  migration; `netlify/lib/pods.js`). Phase 10's pods use the same two tables.
- **The panel.** Fleet → Autopilot shows one status ("Not set up", "Off", "Stopped", "Test business
  only", "Held", "Running"), who has it, the activation test with its readiness list, and what was
  sent in the last 30 days. With no tables it says "No numbers yet", never a zero nobody counted.
- New: function `autopilot-admin` (48 functions now), `netlify/lib/pods.js`,
  `netlify/lib/autopilot-activation.js`, `scripts/autopilot-activation.cjs`,
  `portal/admin-autopilot.js`, `docs/autopilot-emails.md`.

**Exactly what ran** (`node scripts/autopilot-activation.cjs`: the real form handler, engine and tap
function; an in-memory database; a stand-in mail service; nothing left this machine)

Passed: **31 of 31 checks, 8 emails, all to the studio inbox**. The only outside service called was the
mail service, 8 times. No text message path exists (a test greps for one).

| Stage | What was checked |
|---|---|
| A new request | A test request through the form handler; owner alert sent with signed WON, LOST and JOB DONE links; the lead on file as a test lead; instant reply in the business's name, logged once |
| Day 2 and day 7 | Day 2 due two days on, in business hours; sent when the clock reached it, with the stop link; can't go twice; day 7 due and sent; sequence finished |
| Won, job done, stop, reply | JOB DONE link shows a button and changes nothing; pressing it sends one review request with the review link; pressing again sends none; an altered signature gets 403; WON stops follow-ups; the lead's stop link stops them; a reply stops them (recorded in the engine only: inbound email isn't set up) |
| Kill switch and a failed send | Stop pressed: nothing sent, the step stays due; a request arriving while stopped starts no follow-ups; resumed: the waiting step goes out; three failed tries give `failed, failed, gave_up`; the failure is in the exception queue; the studio inbox was emailed; that lead's other follow-ups carry on |
| What left, and clean-up | Every email went to the studio inbox and nowhere else; mail service and database were the only outside services; all test leads closed |

The eight emails, in order: the owner alert; the form-forward copy; the instant reply; the day 2
follow-up; the day 7 follow-up; the review request; the instant reply sent after the resume; the
exception alert. One exception is left in the queue on purpose ("the instant reply to Activation Test
… F didn't send") so you can see the alert arrive.

The test is proven to fail when the engine is broken: with the stop switch ignored it ends "Did not
pass" (3 checks), and with the mail service refusing the day 2 email it ends "Did not pass".

**Thresholds**

| Rule | Number |
|---|---|
| Tries before a send is given up | 3 |
| A send still "sending" is called cut off after | 15 minutes |
| Instant reply skipped when late by more than | 1 day |
| Day 2 or day 7 skipped when late by more than | 3 days |
| Unreadable-switch alert | one queue item a day, at most 4 emails a day |
| Gate-held alert | one queue item and one email a day |
| Follow-up check | every 15 minutes (unchanged) |
| Activation runs before the form flood guard holds the alert | more than 5 an hour |

**Checked**

- `tests/autopilot-activation.test.js` (24 tests) and 20 new tests in `tests/autopilot.test.js`. Suite:
  458 tests, 457 pass (the known snapshot test).
- A real browser over the real `autopilot-admin` function and engine, at **3440, 1920, 1440 and 390**:
  200 of 200 checks. Not set up (production today), ready, the run with its dialog, passed, stopped,
  resumed, one business stopped, an admin who isn't the owner, a failed run, the lead's stop page and
  the JOB DONE page. No sideways scroll, 44px targets and about 20px edges at 390, the page fills the
  width at 1920 and 3440, no script errors. Screenshots eyeballed; they showed six things, all fixed:
  a half-empty stretched card, a status pill that wrapped under its heading, a business reading "On"
  while nothing could send, zeros shown with no tables to count, a failed stage shown with a tick, and
  "Resume it first" printed for a switch that couldn't be read.
- The screenshots also exposed a real clean-up bug: on a failed run, a lead that should never have
  been created was left with a follow-up due. Fixed, and a test now checks nothing is left to send
  after a failed run.
- Local Postgres 16 stand-in: the finish migration's check row reads `new_tables_with_rls` **7** and
  runs twice cleanly; the Autopilot migration's new check row reads 3, 0, true, true, twice; isolation
  proof **66 of 66** `true` on the production path and on a fresh install (4 new rows: a client reads
  0 stop switches, changes 0, and can't add a passing activation run; signed out reads 0 runs);
  0 of 58 public tables without row security.

**Not proven, and what unblocks it**

- **The live activation.** It needs, in order: the deploy (the Netlify token); the finish migration
  and `migration-autopilot-dec6.sql` run in Supabase; `AUTOPILOT_ENABLED=on` and
  `AUTOPILOT_LINK_SECRET` set in Netlify and a redeploy. Then Owner view → Fleet → Autopilot → **Run
  the activation test**. Until that passes on the live site, Autopilot is not sellable, and the code
  holds any client's Autopilot emails.
- **Real delivery.** The local run proves the logic, not that an email lands in an inbox or how it
  looks on a phone. The live run sends the 8 real emails to the studio inbox.
- **A reply stopping follow-ups.** Needs inbound email at Resend (`AUTOPILOT_REPLY_DOMAIN`,
  `AUTOPILOT_INBOUND_SECRET`). Without it a reply reaches the business owner and stops nothing; the
  stop link, WON, LOST and JOB DONE do.
- **Fleet Pause holding Autopilot emails** needs `migration-fleet-dec6.sql`. The Stop button doesn't.
- Bounces and spam complaints are not handled.

**Only you can do**

1. Read `docs/autopilot-emails.md` and approve or change the four texts (the footer and the stop line
   are new wording).
2. After the deploy: run the two SQL files and paste back the check rows (finish migration:
   `new_tables_with_rls` = 11 since Phase 10, 7 when this was written; Autopilot migration: 3, 0, true, true).
3. Set `AUTOPILOT_ENABLED` and `AUTOPILOT_LINK_SECRET` in Netlify, redeploy, press Run the activation
   test, and check the 8 emails in the studio inbox. Close the made-up exception afterwards.
4. Decide whether to set up inbound email for reply-stops.
5. Ask the lawyer the three questions at the end of `docs/autopilot-emails.md`.

**Judgment calls to confirm**

- The footer names Sunstead and its mailing address on emails sent in a client's name.
- The stop line: "Don't want follow-ups about this request? Stop them here:". Only on the two
  follow-ups; the instant reply and the review request carry none.
- The late limits (1 day, 3 days, 3 days) and the three tries.
- Fail closed: when the switch can't be read, nothing is sent.
- Stopped means a new lead gets no sequence at all, even after the resume.
- Any admin stops, only the owner resumes (the Fleet Pause rule).
- The gate reads the latest run only, so re-running a test that then fails holds clients' emails.
- A lead pressing their stop link does not notify the business owner.
- The made-up failure is left in your queue on purpose after every run.
- The test uses the studio inbox as every test lead's address.

## Phase 10: Fleet in admin on real data (built Dec 14, not deployed yet)

**Pushback memo (given before building)**

1. *Where the plan is wrong.* The Fleet screen read tables that an "HQ app" was meant to fill. No HQ
   app exists and production never ran that migration, so "real data" has to come from the accounts,
   Stripe, the run log and the websites themselves. Three checks can't run for real yet: Google reviews
   (Google's API approval and each client's Manager invite), Netlify's own spam folder (a Netlify key in
   the site's settings), and nothing at all until the deploy.
2. *What is overbuilt for zero paying clients.* Seven screens, nine checks, three alert tiers and a
   vulnerability board for three websites. Built small on purpose: one roster, one runner, the run log
   and switch tables from Phase 9, the exception queue that already existed.
3. *What I cut or reordered.* No "agents", no "probation" badges, no made-up health scores. The mockup's
   "Warden" became a real weekly scan. Review replies come from three fixed texts and are never posted
   without your press. One real test email per client a week, not one a day.

**State**

| Part | State |
|---|---|
| Fleet screens (Overview, Clients, Pods, Exceptions, Activity, Money, Board) | BUILT-DARK: not deployed |
| The nine checks, their runner, run log, stop switch, alerts | BUILT-DARK: proven locally, never run on the live site |
| Site health, form test, lead recording, billing status, security scan, monthly report | Ready to run on the day of the deploy |
| Google numbers, Google reviews and reply posting | DARK until the Google sign-in is set and each client's Manager invite is accepted |
| Netlify's own spam folder (half of the spam check) | DARK until `NETLIFY_API_TOKEN` is set in Netlify |
| Money from Stripe | BUILT-DARK: tested against a stand-in Stripe; reads the real one once deployed |
| Fleet Pause | BUILT-DARK: wired; needs section 10 of the finish migration |
| The three review-reply texts | WAITING for your approval (`docs/gbp-reply-drafts.md`) |
| The older HQ push (`fleet-sync`) and its `fleet_*` tables | SPEC: still deployed, nothing reads them |

**What shipped**

- **Seven screens under Owner view → Fleet**, admin only, never client-visible. Every screen's header
  carries **Fleet Pause** and the open vulnerability counts by four severities.
  *Overview:* what needs you first, then client count, monthly revenue, plan mix, the checks' health
  and the latest activity. *Clients:* the roster from Supabase plus the three sites; each client's page
  shows five locked details (plan, rate, go-live date, charge date, domain: shown with a lock, changed
  only through the money actions that already exist), its nine checks with "Run now", what is waiting
  on you, and its history. *Pods:* each check with its schedule, last runs, stop switch and a Drill
  button. *Exceptions:* the one queue. *Activity:* the audit log, read only. *Money:* Stripe.
  *Board:* vulnerabilities.
- **Zero made-up numbers.** Every figure is read at that moment. One that can't be read says "Not
  connected"; a real zero shows as 0 (a test checks $0 shows as $0). Sunstead's own site and the test
  business are never counted as clients. No fictional client exists anywhere in the code.
- **The nine checks**, one runner (`fleet-pods-run`, once an hour). Each has a schedule, a run log
  (`pod_runs`), a stop switch (any admin stops, only the owner resumes) and an alert.

  | Check | When | What it does |
  |---|---|---|
  | Site health | every 6 hours | Home page answers; every page once a day; certificate and domain expiry |
  | Form test | daily; one real test email a week | Handler answers, each form has an alert address; weekly: the form is still on its page and a marked test goes through the real handler |
  | Lead recording | daily | Every stored request kept once, labelled once, attached to a client |
  | Google numbers | daily | GA4 visitors and Business Profile numbers, from the client's own properties |
  | Google reviews | daily | Rating and new reviews; drafts a reply for your approval |
  | Spam folder check | Mondays | What was held as spam in the last 7 days that nobody looked at |
  | Monthly report | daily look; builds on the 1st | The report for the month that ended; an honest zero month waits for your note |
  | Billing status | daily | Asks Stripe how each subscription stands; read-only; failed payment alerts you at once |
  | Security scan | Mondays | Looks at each site from outside and writes findings on the board |

- **Alert tiers.** *Now* is emailed to the studio inbox at once (site down, payment failing, a one- or
  two-star review, an urgent finding). *Today* goes in the daily digest. *Digest* goes in Monday's
  list. A problem is one queue item; the same problem raised again adds nothing; it closes itself when
  the next run passes.
- **The second press.** Anything about money, legal, refunds or launches answers first with a sentence
  that restates exactly what will happen, and acts only when that same sentence is confirmed. One-tap
  close is for low-stakes items only. Every action shows **Pending**, then **Confirmed**.
- **Vulnerability board.** A scan finding closes only when a later scan no longer finds it. One filed
  by hand closes only with what was checked written down (20 characters or more). The database itself
  refuses "verified" without it. There is no plain "done".
- **Activity is append-only.** No edit or delete button exists in the Fleet, and a test fails if Fleet
  code ever updates or deletes an audit row.
- **Fleet Pause is wired.** Any admin pauses; only the owner resumes, after the screen restates how many
  held emails will go. While paused, client email is held; lead alerts are never held.
- **Review replies.** Drafted from three fixed texts (thanks, middle, low), signed with the owner's
  first name and the business. Posted only on your confirmed press, refused while Fleet Pause is on or
  the check is stopped, and re-confirmed if you edit the text.
- New: functions `fleet-admin` and `fleet-pods-run` (**50 functions now**), `netlify/lib/pods/` (nine
  checks), `netlify/lib/fleet-pods.js`, `fleet-roster.js`, `fleet-view.js`, `fleet-money.js`,
  `fleet-river.js`, `tiers.js`, `vulns.js`, `gbp-replies.js`, `confirm.js`, `scripts/fleet-proof.cjs`,
  `docs/gbp-reply-drafts.md`, section 10 of the finish migration (`fleet_controls`, `outbox`,
  `vulnerabilities`, `gbp_reviews`, `risk_flags.tier`).

**Exactly what ran** (`node scripts/fleet-proof.cjs`: the real scheduler, checks, queue, alert texts,
stop switch and board; an in-memory database; a stand-in mail service, Stripe and Google; the three
websites answered from a recording of what they returned on Dec 14. Nothing left this machine.)

Passed: **38 of 38 checks**, on the test business, Carone and Lincoln.

**Corrected Dec 14, after you told me Carone and Lincoln are free accounts.** My first version of this
proof set both up as paying $150 a month and simulated a failed payment on Lincoln. That was wrong: you
give them their plan through Owner view → Clients → "Add a complimentary client", nothing is billed, and
there is no paying client yet. The proof now sets both up as free accounts (the plan itself, Core, is my
assumption: I can't see production) and checks what follows from that: the billing check applies to
neither, 2 clients on a plan, both free, 0 paying, **$0 a month shown as $0**. The failed-payment step
runs on one made-up paying account ("Made-up paying account (proof only)") that is added for that step
and removed again, with a check that it is gone. The product code already treated a free account
correctly (no charge date, no charge emails, never revenue); two Fleet labels printed "$150/mo" next to
a free account and now say "free account" and "Free account: nothing is billed".

A flaw this turned up in my own proof: two of its checks passed or failed depending on the hour of day
it started (run-log rows are stamped with the real clock while the proof stepped a pretend one). Fixed,
and run from 48 start times (every hour of a Monday and a Thursday): 0 with a failing check.

| Step | Result |
|---|---|
| First hourly tick | Every check ran for every client it applies to; Billing status applies to nobody (both clients are free). 66 run-log rows by the end |
| Second tick, an hour on | Nothing ran (nothing was due) |
| Third tick, six hours on | Only the checks whose time had come |
| **Simulated failure A:** the Drill button | "[Drill]" item in the queue as *now*, one email to the studio inbox, never counted in health |
| **Simulated failure B:** Carone's site answers 503 | Tried twice, *now* item, email "the website is down"; next run passes and the item closes itself |
| The books | 2 on a plan, 2 of them free, 0 paying: $0 a month, shown as $0. Stripe is asked nothing about a free account |
| **Simulated failure C:** a payment fails on the made-up paying account | *Now* item and one email; "Nothing is cut off automatically: what happens next is your call"; closes when Stripe says paid; the made-up account and every row about it removed afterwards |
| Stop switch | Lead recording stopped for Lincoln only: it didn't run, the others did, it ran again after resume |
| Google reviews, with Google answered locally | Two made-up reviews: two drafts, the low one emailed at once, nothing posted |

What the real scan found on the recorded answers (true of the live sites on Dec 14): Lincoln's
`/privacy/` is a 404 and its own Google tag is missing from the home page (the Phase 6 patch isn't
deployed); Sunstead's six `/welcome/…` pages are 404 (not deployed); Carone's home page is 6.6 MB of
HTML and has two safety headers missing.

**Thresholds**

| Rule | Number |
|---|---|
| Runner | once an hour, at :07 |
| Site health | every 6 hours; every page once a day |
| A site is "down" | after two tries in the same run |
| Certificate warning / alert | 21 days / 7 days |
| Domain warning / alert | 30 days / 10 days |
| How much of a page a check reads | 256 KB at most; headers only where that is enough |
| A whole-page read | once a week (the form look), 9 MB at most |
| Real test email through each form | about once a week (6.5 days) |
| A test email not delivered after | 1 hour is a problem |
| Charge date drift between Stripe and the account | more than 1 hour is a problem |
| Home page weight on the board | 2 MB small, 5 MB fix soon |
| First look at a Google profile drafts replies for | the last 30 days only |
| Rating drop worth a line | 0.2 |
| A check that breaks | twice in a row raises "keeps breaking" |
| A by-hand vulnerability closes with | at least 20 characters of what was checked |

**Checked**

- `tests/fleet-pods.test.js` (30 tests) plus additions in three other files. Suite: **490 tests, 489
  pass** (the known snapshot test).
- A real browser over the real `fleet-admin` function on the proof's data, at **390, 1440, 1920 and
  3440**: 88 of 88, 77 of 77, 48 of 48 and 48 of 48. No sideways scroll, 44px targets, about 20px edges
  on the phone, the page fills the width at 1920 and 3440, no script errors. Screenshots eyeballed;
  they showed two things, both fixed: a dialog with cramped spacing and no Cancel, and "Run now"
  wrapping under its row on a client's page.
- Local Postgres 16 stand-in, both paths (upgrade and fresh install): the finish migration's check row
  reads `new_tables_with_rls` **11** and `fleet_rules_in_place` **3**, 0 public tables without row
  security; isolation proof **78 of 78** `true` (12 new rows: a client and a signed-out visitor read
  nothing of `fleet_controls`, `outbox`, `vulnerabilities` or `gbp_reviews`, can't flip the pause,
  can't mark a vulnerability verified, can't insert an approved reply; the database refuses "verified"
  without the how and "posted" without approval). With only the trust migration run: 37 true and 2
  rows marked skipped.

**The outage (Dec 14, about 05:40 UTC): all three live sites went down, and my testing most likely caused it**

Every page and function on sunsteadstudio.com, caronecarellc.com and lincolnfabfl.com began answering
`503 usage_exceeded`: the Netlify account ran out of its usage allowance. That takes down the sites,
their forms, the portal and the Stripe webhook address (Stripe retries for up to 3 days).

My part: while proving the checks I ran the proof and the browser run against the live sites over and
over, roughly 900 requests in about an hour. Carone's home page is 6.6 MB and was pulled up to about
135 times, so up to about 1 GB from that page alone. I can't see the account's usage meter, so I can't
prove the split, but that traffic is the likeliest thing that tipped it over.

What I changed because of it:
- The proof now runs on recorded answers. `--live` asks the real sites once, and only when you ask.
- No test or browser run touches a live site (a test checks the proof makes 0 site requests).
- Checks read 256 KB at most and ask only for headers where they can; a whole page once a week.
- The runner is hourly, not every 15 minutes.
- A site that doesn't answer is "could not be checked", never a finding. (The outage showed the scan
  filing a 503 as missing headers. Fixed, tested.)
- Both rules are in `CLAUDE.md`.

Once live, the checks cost about: 16 KB of the home page four times a day and one headers-only sweep a
day per site; one 256 KB read and two header requests a week for the scan; one whole-page read a week
for the form look; 24 runner starts a day. Every deploy also spends usage.

**Only you can fix it:** Netlify → Billing / Usage: upgrade the plan or add capacity. I can't.

**Not proven, and what unblocks it**

- **Anything on the live site.** Needs Netlify usage restored, a working Netlify token, the deploy, and
  the finish migration run in Supabase.
- **How Carone and Lincoln are set up in production.** You told me they are free accounts. I can't see
  which plan each one is on or whether both rows exist. If one has no account row, it shows on the roster
  as a site with no account, and reports and lead recording say so instead of running.
- **The failed-payment alert on a real client.** There is no paying client, so it can only be proven on
  the made-up account here or by your real-card test.
- **Money against real Stripe.** Tested with a stand-in. Live, it reads with `STRIPE_SECRET_KEY`.
- **Google reviews and posting a reply.** Needs Google's Business Profile API approval, the three
  Google sign-in values in Netlify and each client's Manager invite.
- **The form test's last leg.** It proves the handler and the mail service accepting the email. It can't
  see Netlify's own form-to-webhook step or which inbox folder the email lands in, and a send-only
  Resend key can't read delivery. One TEST-SWEEP from a phone per site settles it.
- **The recorded answers** are shaped from the Dec 14 live run, not copies of the pages.
- On a page over 256 KB the Google-tag and plain-http checks read only the first 256 KB and say so
  (`scripts/ga4-verify.cjs` settles the tag).
- No "authorized contacts" record exists; the client page shows the account holder only.
- Before section 10 of the migration runs, a *now* item shows as *today* and the Board and review
  drafts say the migration is needed. The checks still run and alert.
- The runner does everything in one pass; it needs splitting at roughly 40 clients.

**Only you can do**

1. **Restore Netlify usage** (above). Everything else waits on it.
2. After the deploy: run the finish migration and paste back its check row (`new_tables_with_rls` = 11,
   `fleet_rules_in_place` = 3). Run the trust proof: 78 rows, all true.
3. Read `docs/gbp-reply-drafts.md`: approve or change the three texts, and decide whether Sunstead
   replies publicly in a client's name at all, and whether a low review goes to the client first.
4. Set `NETLIFY_API_TOKEN` in Netlify for the spam-folder check. If the first live scan lists them as
   unset: `FORM_FORWARD_SECRET`, `STRIPE_WEBHOOK_SECRET`, `PROFILE_WEBHOOK_SECRET`.
5. Press **Drill** once on the live site, see the email arrive, close its item.
6. Have Carone's home page slimmed (photos out of the HTML): it is 6.6 MB before any photo file loads.
7. Save Lincoln's alert address (Owner view → client → Lead forms).
8. Read the alert email and the confirmation sentences once on a phone and say yes or change them.

**Judgment calls to confirm**

- Hourly runner (the spec's "daily" checks stay daily; site health is every 6 hours).
- A site that doesn't answer is never a board finding.
- "Needs you" comes first on the Overview, before the numbers.
- About four TEST-SWEEP emails a week reach the studio inbox, one per form owner.
- A failed payment alerts you and cuts nothing off.
- A free account shows "free account" where a rate would be, and is never in MRR, the plan-mix dollars
  or the billing check.
- Any admin stops or pauses; only the owner resumes.
- A queue item with no account shows no client name.
- Review-reply items are ordinary queue items that need the second press.
- The map gained one station (D0.21, the checks) and marks D0.7 and D11.5 as built in part.

## Phase 11: truth and QA pass (Dec 14, not deployed yet)

**Pushback memo (given before the phase)**
1. *Wrong:* checkout, the webhook and the sign-in link can't be proven live from here. A pass below means
   "passes on this machine against stand-ins"; the live proof is your real-card test (hand-back, part 4).
2. *Overbuilt:* four-width screenshots of every surface is hundreds of images for zero paying clients.
   Every page is measured by script at all four widths; the screens that changed are looked at on sheets.
3. *Cut / reordered:* the text scan first, then the logic, then the design audits, then the widths.
   Nothing in this phase sent a request to any of the three live sites.

### 1. Truth scan

A script reads everything a visitor, a client or a caller can be shown (245 files: the built pages and
their FAQ schema, the portal, the functions, the email pack and Maya's sheet) and lists every match.

| Item | Result | Evidence |
| --- | --- | --- |
| Stale prices | PASS | Every dollar figure shown is a locked price. The old $250 / $500 / $100 / $130 survive only as the text the Terms build replaces, and the build stops if they ever reach the page. |
| Old timelines | PASS | Hits are code comments and the owner's own "open more than 48 hours" count. |
| Texting promises | PASS | The FAQ answers "Does any plan send text messages?" with no. Everything else is a code comment. |
| Lead-generation claims | PASS | The FAQ answers "Can you promise me more leads?" with no; the spam filter's own pattern list. |
| Placeholder numbers | PASS | None on a shipped surface. |
| "every quote request" | PASS, after fixes | The exact phrase was gone, but the audits found near-misses the exact phrase didn't match (table below). Fixed, and the scan widened. |
| Pay before preview | PASS | The only hits are the tattoo page's "deposit policy", which is the shop's own policy, not ours. |
| Maya's live prompt | **FAIL, owner action** | Still says "Every quote request lands in your email the second it comes in" and "first charge 30 days after go-live". The corrected sheet waits for "ship Maya". |

**Near-misses the audits caught, now fixed**

| Where | Was | Now |
| --- | --- | --- |
| Pressure washing page, FAQ and its schema | "every new quote request gets a reply email" | "every new lead gets a reply email" (the plan card's wording) |
| FAQ, "Can you promise me more leads?" | "Autopilot answers and follows up every request" | "Autopilot replies to every new lead and follows up" |
| Plans refund line, FAQ "What if I cancel?", the five local pages | "Cancel before your first monthly charge date, which is within 30 days of your site going live…" | "Cancel within 30 days of your site going live and your build fee is refunded." (the Terms and About wording). The old sentence read as if the charge itself came inside 30 days, and was wrong for Front Desk, whose first charge date is the phone go-live. |
| Contact thank-you page | "Nothing is billed until you choose a build" | "Nothing is charged until you approve your preview"; step 1 now says the free preview comes first |
| St. Pete page and /ig/ steps | "Ask for changes until it sounds like you"; "Nothing is billed until you say yes" | "Tell us what to change and we'll revise it. Two rounds are included."; "Nothing is charged until you approve the preview." |
| /ig/ thank-you page | "replies … at the phone or email you gave" | "replies … by email, or with a call if a phone number is all you left" |
| Welcome pages | "…choose “Forgot your password?”." | "…use “Forgot your password?” to get a new link by email." |
| Footer prices, every page | "$950 one-time", "$1,950 one-time", Front Desk "$550/mo" | "…one-time, with a plan"; "$550/mo + $350 setup" |
| Barbershop page | "the site is what shows up on Google" | "the site is the page you own" (no ranking flavour) |

The scan gained five patterns ("every (new) (quote) request", "follows up every", "billed / charged
until you choose", the old charge-date sentence, "at the phone or email", "changes until" and
"unlimited revisions"). Result: nothing on any page, email or screen; two hits in code comments. Maya's
FAQ fingerprint was updated for the two reworded answers (no fact changed; her prepared sheet already says
both that way).

### 2. Every surface at 3440, 1920, 1440 and 390

**Public pages** (27: the 12 main pages, the 5 local pages, the welcome, files and preview pages), each
measured by script on a local copy: sideways scroll, photos on first paint, 44px targets, the 20px phone
edge, headline line-height, a narrow centre column, broken images and script errors.

| Width | Result |
| --- | --- |
| 390 | 27 of 27 |
| 1440 | 27 of 27 |
| 1920 | 27 of 27 (the 404 page went narrow after its links changed; fixed, re-measured) |
| 3440 | 27 of 27 (same) |

After the last fix, the nine pages that changed most (404, Plans, /ig/, St. Pete, pressure washing, the
contact thank-you, a welcome page, the preview page, contact) were measured again at all four widths: 9 of
9 each. Every request to anything but this machine was refused and counted. Local SEO check on the 14
sitemap pages: unique titles, descriptions, canonicals, one h1, valid JSON-LD, Open Graph, image alt and
sizes, private pages kept out of the index: **no problems**.

**Owner view and client portal** (stand-in data; every request off this machine refused)

| Run | 390 | 1440 | 1920 | 3440 |
| --- | --- | --- | --- | --- |
| Fleet, on the proof's data (proof itself: 38 of 38) | 89 of 89 | 78 of 78 | 49 of 49 | 49 of 49 |
| Autopilot activation test and kill switch | 200 of 200 across the four widths | | | |
| Client portal (plan, cancel, files, emails) | 155 of 155 across the widths | | | |
| Preview bar / owner previews / go-live | 74 of 74 / 54 of 54 / 88 of 88 | | | |
| Earlier phases' screens (three runs) | pass | | | |

Two runs failed on the first pass after the fixes, and both were read before being changed: the Autopilot
run still expected the old alarm sentence for the test's own made-up failure (the screen now labels it as
the test's), and the Fleet run caught a real fault at 390: the new scrolling filter row widened its panel
by 24px. Fixed in the CSS, then both runs passed. Looked at on sheets: the footer at 1440 and 390, the 404
page, the Plans Front Desk block, the St. Pete steps at 1440 and 390, Fleet Overview, the exception queue,
Activity and a client's Fleet page at 390.

### 3. Logic

`npm test`: 492 tests, 491 pass. The one failure is the date-dependent snapshot test reported in earlier
phases ("snapshot: owner-only; "take" writes one row per day…"); it fails on this machine's date, not on
the code. Stripe and email are stand-ins: no Stripe key, mail key or form secret exists in this session.

| Path | Result | Tests that prove it |
| --- | --- | --- |
| Checkout | PASS (stand-ins) | "checkout: one session with the build, the plan, the Terms box and the buyer…"; "checkout: Front Desk adds the $350 setup, yearly is 10x the monthly rate, build-only has no plan"; "checkout: a Stripe price that disagrees with the catalog stops the checkout; nothing is charged" |
| Webhook | PASS (stand-ins) | "a forged event is rejected before anything happens"; "payment on a yearly preview…"; "payment on a build-only preview…"; "a live client, end to end in Stripe events: the reminder once, the cancellation, the refund, then the confirmation" |
| Sign-in link | PASS (stand-ins) | "payment is the signup: … consent and a sign-in link"; "an email that already has an account: no second account…"; the two "separate links" tests |
| Form alerts | PASS (stand-ins) | spam held; 30 an hour per form, 5 an hour per sender; "lead alerts: the "held as spam" notes stop at 10 an hour per form…". **Not proven:** the Netlify-form leg in a real browser (one human submission, owner list item 16). |
| Cancel | PASS | "Cancel plan, before any monthly charge…"; "Cancel plan, with a paid period running…"; "Cancel plan: only the account owner…"; F5-A, F5-B, F5-D and the Front Desk case |
| Refund | PASS | "cancelled inside the first 30 days (F5-B): waits for the refund, then states it, the files offer and the 60-day date"; F5-D |
| Files unlock | PASS | "files on exit: after a paid month the files are unlocked; the offer ends 60 days after the cancellation, read from the record" |
| Annual | PASS | "payment on a yearly preview: billed yearly, the locked rate stays the monthly rate"; "#20 free month ending: … annual is held for the owner" |
| Build-only | PASS | "build-only (design and files only): the build, no plan, and an email that says so"; the checkout and webhook tests above |
| Abuse limits | PASS | "every limit in the list was exercised, and the list is the one the owner sees"; block list; the cancel limit (5 a day, the sixth refused). Thresholds: the table in Phase 7. |

### 4. Design audits: Impeccable polish, Unslop, Web Interface Guidelines

Four read-only audits, none touching a live site: the portal and owner view (Impeccable and Unslop, 17
findings), the local, welcome, thank-you and preview pages (30), the 12 main pages at four widths (16 plus
7 contradictions between pages), and a code audit against the Web Interface Guidelines (40 rule breaks in
19 files, plus 4 bugs). The wording findings are in part 1. The rest:

**Fixed, public site**
- The footer column "Websites by trade and town" is gone from every page (your rule: no city-list
  footers). The footer is three columns; the address is no longer italic.
- 404: six 22px links became a two-column card of 44px links, beside the heading on wide screens.
- St. Pete's steps no longer inherit the running-text indent; three-step rows use three columns.
- FAQ headings on phones and the case-study tags got their missing space.
- Plans: the Front Desk block now reads in the same order as Core and Autopilot.
- Phone: the quote form no longer hangs 4px past the edge; stacked buttons are the same width.
- Place names and units no longer split: "Tampa Bay", "St. Petersburg", "1 hour", "day 7", "build-only",
  "follow-up", "no-shows".
- The pressure washing page's hero is now a worker pressure washing house siding (it was a pool home).
- The tattoo page no longer repeats the barbershop page's "Hours and walk-in policy" bullet.
- An inactive preview link now has a button to ask for a new one, and the page no longer ends short.
- Quote form choices have a hover state; a disabled button looks disabled.
- Preview bar: hover states, left and right safe areas, a focused link never hides under the bar.

**Fixed, owner view and client portal**
- Plan page: a yearly plan says "Billed once a year" and shows $X/yr, not "Month to month" and /mo; a free
  account shows $0 and "Nothing is billed"; "A new rate starts…" only speaks about moving plans.
- Exception queue: Now first, then Today, then Digest, oldest first inside each. A "Checks and other" tab
  makes the tabs add up to All. The filter stays in the address. Each "Mark resolved" says which item, and
  its question now reads "Mark this resolved?".
- Autopilot: when nothing can send, the stop button is grey with a line saying it also holds Autopilot if
  it is switched on later. The test's own made-up failure is labelled as such, not as an alarm. Leaving
  the page during the one-minute test asks first.
- Fleet: the health line links to the queue; the Checks tile says how many checks have no client yet;
  the check list uses the same state words as the rest of the Fleet; a row that "found a problem" no
  longer wears a "Failed" pill.
- Three Fleet tiles opened Clients home instead of their screen (a real bug). Tiles are now links.
- On a phone, "Waiting on you" comes first on a client's Fleet page, and "New accounts to check" first on
  Security when there is one.
- Filter rows scroll sideways on a phone with a fade at the edge, instead of dropping one option onto a
  second line.
- Dialogs keep Tab inside and make the page behind unreachable; Escape or a stray click asks before it
  throws away something typed.
- The Calls search put the typed words into the page unescaped. Escaped now.
- A review reply being edited survives a refresh or a press elsewhere.
- Save errors and confirmations are read out by screen readers; repeated buttons carry the client's name
  for them; the seven "Closed" boxes in the hours form say which day.
- The Google profile form asks before Cancel or closing the tab throws away changes; its Save shows
  "Saving…"; "Copied" is announced.
- Account form: field names, and the empty field gets the focus. "Setup" is "Getting set up", as on Home.
- The closed phone menu is out of the Tab order; left and right safe areas; 44px close buttons.

**Left, and why**
- St. Pete's pelican photo is soft at wide widths: a sharper file is needed; none is on disk.
- Terms and Privacy line length: the legal pages stay as they are until the lawyer review.
- Carone's screenshot narrower than Lincoln's, equal-height cards, Home trades captions, full stops in
  headlines: taste, not rules; your wording stays.
- Privacy says follow-ups stop "when you reply or the job is settled"; the sales pages say "until you mark
  the job won or lost". Both are true; Privacy is legal text, left for the lawyer review.
- "Within 30 days" beside "about day 31": that is the locked rule (refund inside 30 days, charge day 31).
- Code audit items left: filters in the address on four more screens, Intl number and time formats, a
  `<dialog>` rewrite (the current dialog now traps focus), the client-list search rebuilding the list on
  each key, the toast as a button. None breaks a page; each is listed for later.

### 5. Judgment calls to confirm
- The footer's trade-and-town column is removed everywhere. Say so and it comes back.
- The refund sentence everywhere is the Terms one: "Cancel within 30 days of your site going live and
  your build fee is refunded."
- /ig/ keeps one "Phone or email" field; the reply line now says email first. Email-only is your call.
- The pressure washing hero photo changed.
- Autopilot's "Stop for everyone" is grey, not red, while nothing can send.
- The exception queue is ordered by urgency first, age second.

### 6. Skills used
Design: Impeccable polish, Unslop, the Web Interface Guidelines, Emil Kowalski's design engineering (motion
and press states), UI UX Pro Max (targets, phone layout), frontend-design and the taste skill (photo and
layout calls). Copy: the copywriting skill's point-edit rule (change only what breaks a rule, keep your
sentences). SEO: the local check above. Wireflow: not used; no new image was needed (the replacement photo
was already in the site's own folder).


## Hand-back (Dec 14, 2026)

**The state in one paragraph.** Everything in Phases 0 to 11 is built, tested on this machine and pushed
to the branch. **None of it since the Stripe-links deploy is live**, and the three live sites are
**down** (Netlify `503 usage_exceeded`, since about 05:40 UTC Dec 14). Two things only you can do stand
between this and live: restore usage in Netlify → Billing / Usage, and give the environment a working
Netlify token. Then it is one deploy, three SQL files, and the test script in part 4.

### 1. Phase by phase

Each phase's full pushback memo, what shipped, the checks and the judgment calls are in its own section
above. This is the index.

| Phase | The pushback, in a line | What shipped |
|---|---|---|
| 0 Audit | The plan assumed more was live than was | Status table; Carone's form found broken since Dec 3 |
| 1 Site, Terms, Privacy | Legal edits kept to the listed, exact changes | Free-preview order on every page; one charge date; files rule; annual; build-only |
| 2 + 3 Checkout and preview | Yearly billing and per-preview pricing are early for zero paying clients | One checkout made by the site, preview bar, Approve / Request changes, nine after-payment pages, Mark live sets the one date |
| 4 Emails | F7 to F9 and the digests have no reader yet | Pack v3.6, 27 templates, triggers from the record, Cancel plan button |
| 5 Lead alerts | A class for non-quote forms exists only because Lincoln has three forms | One alert standard for Sunstead, Carone, Lincoln; Carone's form fixed and live Dec 13 |
| 6 GA4 | The IDs you sent are tag IDs; the daily pull needs a Google sign-in only you can make | Tags on all three sites (Lincoln's waits for the deploy); real portal numbers; preview page carries no tag |
| 7 Trust and abuse | Fake-account detection while signup is closed is early | Limits on every email-sending endpoint, block list in Owner view, spam scoring, honeypots, data-request limits |
| 8 Google Business Profile | Automatic embeds and photo upload cut | The card in three states; Lincoln and Carone packs |
| 9 Autopilot test | A one-button test for a feature nobody has bought | Activation test on the test business, stop switch, exceptions |
| 10 Fleet | Seven screens and nine checks for two free clients | Fleet on real data, nine checks with schedule, run log, stop switch and alert; tiers; board; money; activity |
| 11 Truth and QA | A local pass is not a live pass | The greps, four-width checks, logic tests and audits in the section above |

**Reordered:** the Checkpoint A deploy moved to the end (the Netlify token stopped working; you said
you'd add a key when needed). **Changed after your correction:** Carone and Lincoln are free accounts,
so every proof and report that showed them paying was redone.

### 2. RUNNING / BUILT-DARK / SPEC / MOCKUP

RUNNING = live and doing its job. BUILT-DARK = built and tested here, not switched on; the last column
is what switches it on. SPEC = written down, not built. MOCKUP = a picture only.

| System | Status | What turns it on, or the evidence |
|---|---|---|
| sunsteadstudio.com, the version deployed with the 8 Stripe links | RUNNING, **down right now** | Netlify usage restored |
| caronecarellc.com: fixed quote form, lead alert, GA4 tag `G-FG87ZVBRTR` | RUNNING, **down right now** | Netlify usage restored |
| lincolnfabfl.com | RUNNING, **down right now**; its forms still reach the studio inbox only | Netlify usage; then the Lincoln patch (tag `G-F8J51JHYLX`, alert route) with the deploy |
| The 8 Stripe Payment Links | RUNNING in Stripe, unproven with a real card | Your real-card test |
| Demo phone line (Maya) | RUNNING, **with two stale sentences** ("every quote request", "30 days after go-live") | Say "ship Maya" and I push the prepared fact sheet |
| This run's public site (prices, Terms and Privacy alignment, wide-screen layouts) | BUILT-DARK | The deploy |
| Checkout made by the site, preview bar and page, Approve / Request changes, after-payment pages | BUILT-DARK | Deploy, `migration-finish-dec13.sql`, real-card test |
| Mark live (one charge date, Stripe set to the same second), hold guard | BUILT-DARK | Deploy; add `customer.subscription.trial_will_end` to the Stripe webhook |
| Annual billing (10x, charged at the same date, locked rate kept) | BUILT-DARK | Deploy; one yearly real-card test |
| Build-only path (no plan, no charge date, files page) | BUILT-DARK | Deploy |
| Email pack v3.6 and its triggers; Cancel plan button | BUILT-DARK | Deploy; Stripe's own trial email off |
| Lead-alert standard on Sunstead's own form | BUILT-DARK | Deploy, `FORM_FORWARD_SECRET`, the form webhook; then switch Netlify's built-in notice off |
| Limits, block list, spam scoring, honeypots, data-request limits | BUILT-DARK | Deploy and the finish migration |
| Two-account trust proof (78 rows) | BUILT-DARK | You run the proof SQL and paste the rows back |
| Google numbers in the portal (GA4 daily pull) | BUILT-DARK | Viewer access, the three `GOOGLE_OAUTH_*` values, each property's number |
| Google Business Profile card and review monitoring | BUILT-DARK | Google's Business Profile API approval, Manager invites, "Confirm manager access" |
| Review replies drafted for approval | BUILT-DARK | You approve the three drafts and decide on replying in a client's name |
| Autopilot | BUILT-DARK, and stays off | `AUTOPILOT_ENABLED`, `AUTOPILOT_LINK_SECRET`, the activation test, your approval of four lead-facing emails, the lawyer's answers |
| Fleet: nine checks, tiers, board, money, activity, Fleet Pause | BUILT-DARK | Deploy and the finish migration; the first hourly tick starts the run log |
| Spam-folder check | BUILT-DARK | `NETLIFY_API_TOKEN` in Netlify |
| Monthly report emails | BUILT-DARK | `REPORTS_EMAIL` and your note on a zero-lead month |
| Admin two-step requirement | BUILT-DARK, by your choice | You enroll, then say switch it on |
| Texting of any kind | Not built, on purpose | Email only |
| A list of other people allowed to act for a client | SPEC | Not built; the Fleet says so on each client page |
| Automatic Google embeds on client sites, photo upload to Google | SPEC | Cut in Phase 8 |
| The Dec 1 Fleet app with made-up clients | MOCKUP, not in this codebase | Replaced by the Fleet above, which shows only real rows |

### 3. Only you can do these

In the order that unblocks the most.

**To get the sites back and this run live**
1. **Netlify → Billing / Usage: restore capacity.** All three sites answer 503 until you do.
2. **A new Netlify personal access token** in the environment's Network secrets (I will show the secure
   form once, when you say the usage is fixed). Never paste it into chat.
3. **Supabase SQL**, in this order, pasting back each last result row: the Dec 6 migrations (autopilot,
   fleet, vendors) if never run, the Dec 12 trust migration, `supabase/migration-finish-dec13.sql`
   (expect `new_tables_with_rls` = 11 and `fleet_rules_in_place` = 3), then the trust proof (78 rows).
4. Supabase → Authentication: "Allow new users to sign up" off; email rate limit low.
5. Netlify environment values, straight into Netlify: `FORM_FORWARD_SECRET`, `STRIPE_WEBHOOK_SECRET`,
   `PROFILE_WEBHOOK_SECRET` (if the scan shows them unset), `NETLIFY_API_TOKEN`, the three
   `GOOGLE_OAUTH_*`, and a Resend key that can read delivery.

**Stripe**
6. Webhook: add `customer.subscription.trial_will_end`. Billing emails: Stripe's own trial-ending email off.
   Public details: Terms and Privacy addresses filled in. Front Desk Payment Link: add the 30-day hold.
7. **One real-card test payment** (part 4), then refund yourself.
8. **Approve deactivating the four old links** after that test passes (keep the $130 price):
   `plink_1UiNfS2OAFCAfHDMIXibTYvx`, `plink_1UiNhU2OAFCAfHDMOwaFGJOM`, `plink_1UiNil2OAFCAfHDMFMHH4ECO`,
   `plink_1UiNdZ2OAFCAfHDMpL36bxQw`.
9. Stripe two-step sign-in migration. Delete the unusable `mk_` key.

**Your clients**
10. **Confirm how Carone and Lincoln are set up in production**: both as complimentary accounts, and
    which plan each is on. If either has no account row, add it with Owner view → Clients → "Add a
    complimentary client".
11. **Carlo's consent and Terms acceptance** (Carone), and the same from Lincoln, recorded in their accounts.
12. Lincoln and Carone **Google verification taps**, Manager invites, then "Confirm manager access".
13. GA4: add the studio account as Viewer on both properties; data retention 14 months.
14. Save Lincoln's alert address (Owner view → client → Lead forms) and settle the crew and
    subcontractor alert wording.
15. Have Carone's 6.6 MB home page slimmed.
16. One TEST-SWEEP form submission per site, from a phone (the browser leg I am not allowed to fake).

**Paper and people**
17. **Mailbox Form 1583** for the Lutz address.
18. **Your admin two-step sign-in enrollment.**
19. **Lawyer review** of the Terms, Privacy, the Autopilot emails and the review-reply question. Nothing
    here is legal approval.
20. Email active clients about the material Terms change 14 days ahead (today that is nobody paying;
    Carone and Lincoln should still be told).
21. Look at the Nov 15 enquiry sitting in Sunstead's Netlify spam folder.
22. "Ship Maya" when you want her two stale sentences fixed.

### 4. Test script: you, as a made-up customer

Do this after the deploy and the SQL. Use a personal email address that has never had a Sunstead
account. Each step says what you should see; if you don't, stop and tell me the step number.

1. **Ask.** On your phone open sunsteadstudio.com → "Get your free site check". Fill it in as a made-up
   business ("TEST Nick's Plumbing"), choose a website with Core. Send.
   *See:* the thank-you page. Within a minute, an alert in the studio inbox from notifications@, reply-to
   your personal address, with "You can reply to this email to reach the customer directly." No card was
   asked for.
2. **Send yourself a preview.** Owner view → Previews → new preview: your personal email, any preview
   address, Website, Core, monthly, ready. Open the send box and copy the client link.
   *See:* the sentences the client will read, with $1,950 and $150/mo, first month free. No price is typed
   by hand anywhere.
3. **Look, then ask for a change.** Open the link on your phone. Press Request changes, write a line, send.
   *See:* an email in the studio inbox, reply-to your personal address. Nothing charged.
4. **Approve and pay.** Press Approve & launch. Tick the Terms box. Pay with your real card.
   *See:* Stripe shows $1,950 today and Core at $150 a month not charged yet. Then the page "You're in."
5. **Sign in.** Open the sign-in link email on your phone.
   *See:* the dashboard. Plan & billing says "First month free: starts the day your site goes live" and
   shows **no charge date**. Owner view → the client says "Paid, not live yet".
6. **Go live.** Owner view → the client → Mark live. Read the question, confirm.
   *See:* one date, 30 days out, the same on the client's Plan & billing, in the "your site is live"
   email, and in Stripe as the subscription's trial end (same second). Press Mark live again: nothing changes.
7. **Lead trace, on a real client's form, as a test.** Your made-up customer has no website, so trace a
   lead where a real form is. On your phone open caronecarellc.com and send the quote form with
   "TEST-SWEEP" in the name.
   *See:* the studio inbox gets "[TEST-SWEEP] Form probe — Carone Care Maintenance", saying it was NOT
   forwarded to the owner. Carlo gets nothing. Owner view → Carone → Leads shows it stored as a test and
   the lead count unchanged. Fleet → Pods → Form test shows the trace. Do the same on lincolnfabfl.com.
8. **Portal numbers.** Sign in as the made-up customer → Home and Analytics.
   *See:* 0 leads and 0 calls, which is the true number, and Google numbers saying "Not connected" until
   the Google sign-in is set. No made-up figure anywhere. (To see a counted lead: put the made-up
   customer's preview site on Netlify with a form, add that form's name under Owner view → the client →
   Lead forms with your personal address as the alert address, and send it once with a normal name. The
   alert reaches that address with reply-to the sender, and Leads shows 1.)
9. **Maya.** Call the demo line from the site header. Ask what a website costs, whether the first month
   is free, whether you text customers, and whether you find leads.
   *See:* $1,950 with a plan, first month free on Core and Autopilot, email only, "we catch leads, we
   don't produce them". The summary and transcript arrive in the studio inbox. (Until you say "ship
   Maya" she still says "every quote request" and "30 days after go-live".)
10. **Cancel inside the 30 days.** Client dashboard → Plan & billing → Cancel plan → confirm it's you.
    *See:* the plan stops today; you (the owner) get an email at once; the client email waits. Refund
    the $1,950 in Stripe.
    *See:* now the client email goes: the refund amount and date, files for one month at $150, the offer
    ending 60 days after the cancellation, the domain stays theirs.
11. **Clean up.** As the made-up customer: Account → Your data → Delete your account. It is removed 60
    days later; there is no one-press delete for an account that has paid, on purpose. Fleet → Activity
    shows every step above, in order, and nothing in it can be edited.

Two more, if you have ten minutes: repeat steps 2 to 5 with **yearly** (Stripe should show $1,500 a
year, not charged yet) and with **build-only** (Approve & pay, $3,350, no plan, no charge date, the
files page).

### 5. Cut, deferred or unverifiable

**Cut (said in each memo)**
- Automatic Google embeds on client sites, photo upload to Google, lead events in GA4, a per-client tag
  field in Owner view, a list of other authorised contacts, any texting.

**Deferred**
- The deploy and all live verification (Netlify usage, then the token).
- Maya's fact sheet (waits for "ship Maya").
- Autopilot for any real client (waits for you).
- Deactivating the four old Stripe links (waits for your OK after the real-card test).
- Carrying the client-site patches into the clients' own source folders.

**Unverifiable from here, and what proves it**
- Anything on the live sites: they are down, and my own rule after the outage is that no test of mine
  touches them. One status check when you say usage is back.
- Stripe end to end (checkout, webhook, trial end, refund): I have no Stripe access by design. Proven by
  stand-ins here and by your real-card test.
- The sign-in link arriving in a real inbox, and any email's delivery: no mail key in this session.
- The Netlify-form leg of a lead alert in a real browser: I was refused permission to disguise a test
  browser past Netlify's spam filter, and I did not work around it. One human submission proves it.
- Google: the daily pull has never talked to Google; reviews need Google's approval.
- The row rules in production: proven on a local Postgres copy; your proof SQL proves the real one.
- A failed payment on a real client: there is no paying client. Proven on a made-up account, removed after.
- Legal: nothing here is approved by a lawyer.
