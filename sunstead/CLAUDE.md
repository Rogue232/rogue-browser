# Sunstead Studio: rules for anyone (person or AI) working in this codebase

Sunstead Studio builds and runs websites for service businesses anywhere in the United States, from a
home base in Tampa Bay. This folder is one Netlify
site: the public pages, the client portal (`portal/`), and server functions (`netlify/functions/`),
with Supabase for accounts and data, Stripe for payments, and Resend for email.

Read this before changing copy, prices, plans, emails or the deploy.

## Rule Zero

Everything Sunstead sells is software, set up once and then left to run. Never add a feature, plan
line or promise that needs someone to do hand work every month (writing posts, running ads, making
calls, editing photos on a schedule). If it can't be built once and run by itself, it doesn't go in.

## Framing: nationwide, Tampa Bay is home base

- Sunstead builds for service businesses **anywhere in the United States**. No main page (Home, Plans,
  How it works, FAQ, About, Contact) reads as Tampa-only, in its headline, title, meta description or copy.
- Named trades are **examples, never the limit**. The real qualifier is a business that runs on calls and
  quote requests. Pattern: "HVAC, plumbing, roofing, barbers, tattoo shops, detailers, and any service
  business that runs on quote requests."
- The concept-template grid ("Built for businesses customers find online first") was taken off the site in the Dec 16,
  2026 offer reset: Home's "Sites we built" is two cards, Lincoln and Carone, one line each. The `.ind-*` styles are
  still in `assets/site.css`, unused. If the grid ever comes back, a concept card must never read as a client.
- Tampa Bay appears as **home base** ("I run Sunstead Studio from Tampa Bay", the footer's "Tampa Bay,
  Florida") and in the **five local SEO pages** (Tampa barbershop, Tampa tattoo, Tampa Bay pressure washing,
  St. Petersburg small business, Tampa website management). Those five are search assets: leave them as they are. No page body carries a trade-and-town link block (owner, Dec 14, 2026):
  four of them are reached from the footer's "Websites by trade" list, the St. Petersburg page from search and the sitemap.
- In `site-src/lib.mjs`, `page({ local: true })` (used only by those five) keeps their Tampa Bay footer line
  and LocalBusiness city list; every other page gets the nationwide footer line and `areaServed: United States`.

## Locked facts (change only when the owner says so)

**The order of events (owner, Dec 13, 2026).** The preview is free: built first, $0, no card. Nothing is
charged until the client approves it; on approval they pay the build fee and start their plan (or pay the
build-only fee). Requesting changes or walking away before approval costs nothing. The finished site is
ready for review within 5 business days (one-pager) or 10 (website) once everything is in. The owner's
sentences for this live once, in `site-src/lib.mjs` (`FREE_PREVIEW`, `FIRST_CHARGE`, `FILES_RULE`, `ANNUAL`,
`LEADS_FORWARD`, `BUILD_ONLY`, `CANCEL_RULE`): pages and the FAQ use those constants, never a rewording. The Terms,
Privacy Policy and cancellation page have their own source, `netlify/lib/legal-text.js` (see "Terms, Privacy and cancelling").
The public mailing address is `ADDRESS` in the same file: Sunstead Studio, 26246 Wesley Chapel Blvd,
Unit #270, Lutz, FL 33559. No personal name sits beside it in a footer or an email.

**Builds (one-time):**
- One-pager: **$950 one-time, then your plan.**
- Website: **$1,950 one-time, then your plan.** Up to 6 pages: Home, Services, Gallery, About, Contact, and one service-area page.
- Extra pages: **$200 each.**
- Without a plan (design and files only): **$1,950** for the one-pager, **$3,350** for the website (owner, Dec 11, 2026).
  Shown on Plans, in the FAQ, and on Home **with the builds, never with the monthly plans** (owner, Dec 18,
  2026): each Home build card shows the with-a-plan price, "One-time, with a plan", then "or $1,950 without a plan,
  design and files only" in small print, and three small-print lines directly under the build cards give the files-only prices and the extra-page price, the files balance with the owner's worked
  example (a $950 one-pager on Lead Catch, 3 paid months: $1,400 paid, $550 takes the files; worked from
  `catalog.filesBalance`, never typed), and "Your domain is always yours." The plan price stays the headline price.
- **Ambitious Build:** custom scope (10 or more pages, custom animation, more than one location,
  integrations). No fixed price and no Stripe product: Nick quotes it free from the form
  (`need=build-ambitious`), then invoices it. CTA: "Fill out the form for a free quote". It runs on a plan.
- The ladder ends in 50 on purpose, and the math checks: $950 + 5 pages × $200 = $1,950. Features live in
  the plans; never stack them into a build price and never add a bundle or package build (a test checks).
- Client portal: not sold on the public site. The only wording is "Need a client portal? Ask us."
- Public pages never say "launch fee". Say "$950 one-time" / "$1,950 one-time".
- Every build runs on a plan. Plans are never bought on their own, and plan cards never link to checkout.
- **A button under every price (owner, Dec 18, 2026: "like previous version").** On Home and on Plans each build
  and each plan has its own quiet (outlined) button under the price, and every one opens the quote form, never a
  checkout: builds keep "Start your one-pager" / "Start your website" / "Fill out the form for a free quote"
  (`buildCta`), Lead Catch and Front Desk say "Start with <plan>" and go to `/contact/?need=preview&plan=<id>`
  (`planCta`), Revenue Recovery says "Ask us". The form has an optional "Which plan are you looking at?" picker
  (field `plan`, also in `FORM_FIELDS`), filled in from the link by `assets/site.js`. A test checks all six
  buttons on both pages.

**The offer (owner, Dec 16, 2026: "the offer reset").** Every name and price is in ONE file,
`netlify/lib/catalog.js`, and read everywhere. No price is typed into a page, a portal script, a function or an
email (`tests/offer.test.js` fails if one is). To change a price or a name: change the catalog, run `npm run build`.
- **Lead Catch, $150/mo or $1,500/yr, first month free.** Renamed from Core; **the database key stays `core`**.
  It is a website that catches people already trying to reach the business. It is not phone answering, and every
  page that shows $150 says so by what it lists: daily automatic site check; technical SEO built in; Google Business
  Profile set up correctly; quote requests forwarded to the owner's email as they come in (never "every quote
  request"); a monthly lead count (real requests only); up to 2 small updates a month; hosting included.
- **Front Desk, $550/mo + $350 one-time setup, no free month. Label: "Pilot".** Lead Catch plus Maya answering
  missed and after-hours calls, and an email summary of each call. Tagline "Answers the calls you miss." The only
  plan with call answering. The owner keeps their number (call forwarding). **No urgent-call flag and no emergency
  alert email**: it isn't built, so nothing claims it (owner, Dec 16). It no longer includes follow-up emails.
- **Revenue Recovery, $1,050 a month while in pilot, plus $750 setup. Label: "Limited pilot".**
  `REVENUE_RECOVERY_MONTHLY = 1050`, `REVENUE_RECOVERY_SETUP = 750`. Email only. Card line, exact: "Chase the quotes
  you already gave, bring past customers back, and turn one-time jobs into yearly plans." Price line, exact (owner,
  Dec 17, 2026): "$1,050 a month while in pilot, plus $750 setup. Ask us." **Never "from"** (a test checks). What it
  reports, exact: "a monthly report of jobs you mark as won from those emails". **No buy button, no Stripe ID, no checkout, not an account plan**: its only link is
  "Ask us" to the form (`need=revenue-recovery`). The features behind it are not built yet.
- **Never say or imply Front Desk or Revenue Recovery is running for clients.** Both are pilots.
- **Autopilot is not sold.** It is off Home, Plans, the FAQ, checkout and every order path. Its code is kept dark,
  not deleted: the key stays in the catalog (`offered: false, shown: false, dark: true`), the engine and its tests
  stay, its old Stripe link is in `retired` so a purchase in flight is still recognised. Don't put it back on a page.
- **Email only.** No plan sends text messages. (No chat assistant either: cut Dec 7, 2026.)
- Annual billing: Lead Catch only, 10× the monthly rate (`ANNUAL_MULTIPLE`), first charged on the day the free
  month ends, then yearly. Front Desk and Revenue Recovery are monthly only. Never "two months free", never "save".
- Plans shows a one-line "Pick this if…" under each plan, so a reader on a phone knows which fits in ten seconds.

**Free month and setup fee:**
- Lead Catch: first month free. One timestamp, `trial_ends_at`, set at go-live, is both the first
  monthly charge and the refund deadline. In plain words: "about day 31 after your site goes live", always
  with the exact date emailed a few days before. Code reads the date from `trial_ends_at` and never does
  its own day math. Never write "30 days after" or "day 30" for the charge. (Whether a plan has a free month is
  `freeMonth` in the catalog; code asks the catalog, never a list of plan names.)
- Where the date comes from (Dec 13, 2026): the owner pressing **Mark live** on a client (Owner view →
  client → Setup) writes `go_live_at` and `trial_ends_at` (go-live plus 30 days) once, and sets the Stripe
  subscription's `trial_end` to the same second (`netlify/lib/go-live.js`). **Mark live is a money action**:
  it asks first, says what it will do, and pressing it again changes nothing. The trial Stripe starts at
  checkout is only a hold: before go-live `trial_ends_at` is empty, the portal shows no charge date, and
  `billing-guard` (the `customer.subscription.trial_will_end` event plus a daily run) pushes a hold that is
  about to end out 30 days, logs it, flags it and emails the owner. No client is ever charged a monthly
  fee before their site is live. A Stripe event never writes a charge date for a client who isn't live.
- Front Desk: **no free month.** Its monthly rate starts the day the phone line goes live.
- Front Desk phone setup: one-time, charged with the build fee when the client approves their
  preview; not refundable once the line is set up. It covers the number,
  the agent built on the business's details, call forwarding set up with the carrier, and live test calls.

**Ownership and refunds:** build fee refunded if they cancel before `trial_ends_at` (within 30 days of
go-live; on Front Desk, within 30 days of the website going live); the domain is always theirs (registered
in their name, transferred back free if they leave, never held).

**Files unlock (owner, Dec 16, 2026; replaces the old "first paid month / one month at the plan rate" rule
everywhere).** The site files unlock when the client has paid the **build-only price in total**. The build fee and
paid plan months count. Free months and setup fees do not. An extra page adds $200 to both sides. Leaving sooner
means paying the remaining balance. After cancelling, the client has **60 days** to pay it and take the files;
after that we may delete them. The domain is theirs no matter what. In paid months: Lead Catch 7 (one-pager) or 10
(website); Front Desk 2 or 3; Revenue Recovery 1 or 2. A year of Lead Catch counts in full the day it is paid.
The arithmetic is `catalog.filesBalance()` / `filesTable()` and `FILES_WINDOW_DAYS`; the sentences are `FILES_RULE`
and `FILES_RULE_SHORT` in `site-src/lib.mjs` and `filesLine()` in the email pack. The cancellation email states the
client's own remaining balance, worked out from their payments (`cancelFacts` in `netlify/lib/email-triggers.js`);
if the build or the payments aren't on record the email is held and flagged, never sent with a guess.
The Terms say the same since the Dec 17, 2026 legal rebuild. **The offer reset, the Stripe wiring and the legal
rebuild ship as ONE production deploy**, so the FAQ and the Terms never disagree on the live site.

**Cancelling, yearly billing and unpaid invoices (owner, Dec 17, 2026).** Cancelling is **two taps** in Plan &
billing (no "Confirm it's you" for this one action) or an email to hello@; the dialog shows the date service ends
and the client's own files balance before the second tap. Inside the free month the plan ends that day; after it,
at the end of the paid period. The site stays up to the end of the paid period, then goes offline; the domain
stays theirs; the files are kept 60 days. No refunds for partial months. Yearly Lead Catch: no refund of unused
months, it runs to the end of the paid year, and the whole year counts toward the files balance when paid. Front
Desk: the $350 setup is billed with the build fee at approval and $550/mo starts the day the line goes live.
**Unpaid invoice:** at 14 days plan services pause by themselves (small updates, the monthly report, and on Front
Desk call answering; **the site and form alerts stay on**) and the client gets one email; at 30 days the owner
gets one item and cancels with one confirmed press. **No machine ever cancels for non-payment**, and the Terms say
"may be cancelled". A complimentary account is never touched. (`netlify/lib/dunning.js`, run daily by
`billing-guard-run`; paying lifts the pause. A Front Desk line is paused by hand from an owner item.)

**Plan changes:** a new rate starts on the next billing cycle. Moving down from Front Desk ends phone
answering at the end of the paid period.

## Lead counting

- A **lead** is a form submission from the client's website.
- A **phone lead** is an answered Front Desk call tagged "New lead".
- They are always counted and reported **separately**. Never add them into one number.
- Counts are real requests only: no spam, no tests, no estimates.
- Every submission is stored in `leads` and classified once (`real`, `test`, `spam`, `duplicate`) by
  `netlify/lib/stations/product/lead-record.js`, after the alert email has gone. Only `real` is counted.
  Answered calls are stored in `calls`; only "New lead" calls are phone leads.
- Google numbers (visitors, calls from Google, reviews) come only from a client's own GA4 and Business
  Profile. Not connected means the portal says "Google access not connected yet"; access that worked and
  then stopped says "Google access stopped working" and puts one item in the owner's exception queue
  (raised by the daily pull, closed by the next pull that works). A real zero shows as 0. Nothing is estimated.
- The monthly report never shows revenue: we don't track the client's revenue and don't claim to.

## Never

- Never promise texting or SMS. No plan sends text messages. (The owner removed the SMS wording from the
  Terms and Privacy pages on Dec 12, 2026; accurate wording comes back only when texting is built.)
- Never promise lead volume, rankings or "more calls".
- Never invent testimonials, results, review scores or client counts. Real clients may be named only for
  facts: Lincoln Welding & Fabrication, Carone Care Maintenance.
- **Lincoln and Carone are free accounts, not paying subscribers** (owner, Dec 14, 2026). The owner gives
  them their plan through Owner view → Clients → "Add a complimentary client" (`account_type: 'comp'`).
  There were zero paying clients on that date. A free account is never billed, never counted in MRR or
  revenue, never shown with a rate or a charge date, and never sent a charge, trial or payment email.
  Never write, test or report them as paying; a failed-payment proof uses a made-up account and says so.
- Never use the word "agency" anywhere (copy, code comments, alt text). The About page's old "Built by someone who knows both sides of the job" intro (with "No agency bloat") was removed on
  Dec 15, 2026 at the owner's request. About's order (owner, Dec 15, 2026): the two photos with their captions
  ("I build commercial metal roofs by day." / "Sunstead builds the websites at night."), the story (h1 "A Little About Me"),
  "Sites we built" (the same cards as Home's), "What you can count on" (prices, domain, refund window), then one button,
  "Get your free preview" (`/contact/?need=preview`). No hero and no closing band; don't add sections unasked.
  Owner-approved exception (Dec 15, 2026): About's "A Little About Me" story (h1 id `story`, under the two photos)
  is the owner's exact text, including "I'm not an agency with a sales team…": never reword it. Home's "Read my story"
  links to `/about/#story`. Home's industry-grid subcopy is also the owner's exact text ("Card shops, lawn care, roofing,
  HVAC, tattoo shops, med spas — …"); keep its trade list in step with the grid's cards.
- Never print "ADA compliant". Build to WCAG AA and don't claim it.
- No hype, urgency, countdowns or discounts. No talking down a visitor's current site.
- Secrets and API keys live in environment variables only: never in code, commits, logs or reports.

## Existing behaviour that must not change

Carone Care's lead alerts and form forwarding (`netlify/functions/form-forward.js`) keep working.
The standard for every lead alert (owner, Dec 13, 2026): at once to the owner's email, from the alerts
address, reply-to the customer, a copy to hello@, the line "You can reply to this email to reach the
customer directly." and the mailing address. Carone's form has one "contact" box, so reply-to is the
email typed into it; when a customer leaves no email, the alert says a reply won't reach them (it never
promises one will) and a reply comes to hello@. Sunstead's own form (`sunstead-inquiry`) sends one email
to hello@ with reply-to the sender. Lincoln's three forms are in `netlify/lib/form-owners.js` with no
alert address until the owner saves one (Owner view → client → Lead form routes); its crew and
subcontractor forms are forwarded but stored as `other`, never counted as leads. A submission with
TEST-SWEEP in it goes to hello@ only and is never counted. Lead alerts send from the alerts address and are never held by Fleet Pause.
Lead Catch clients' alerts are unchanged: the WON / LOST / JOB DONE links appear only for a business with
the dark Autopilot engine switched on (today, the test business only). (Autopilot's own emails to leads are held by Fleet Pause like any client email.)

## Where things live

- **Prices and plans:** `netlify/lib/catalog.js`, the only place a name or a price lives. The portal runs in the
  browser and can't read it, so `portal/app.js`, `portal/lib/admin-core.js` and `portal/lib/plan-core.js` carry a
  copy between `offer:start` / `offer:end` markers that is **generated, never typed**: `site-src/offer-sync.mjs`
  writes it on every `npm run build`, and `tests/offer.test.js` fails if a copy is stale or a price is typed anywhere.
- **Stripe IDs:** only `netlify/lib/stripe-ids.js`. An entry's `url`/`linkId`/`priceId` are what is sold now;
  its `retired` list keeps earlier links and prices (the first build prices, the first Lead Catch price, the
  Autopilot link) recognised for any purchase still in flight. Revenue Recovery has no entry at all. Only `url` is ever handed out. A blank `url` means checkout isn't open yet.
  The Stripe webhook endpoint is `https://sunsteadstudio.com/.netlify/functions/stripe-webhook`, never
  another host, and must be subscribed to `customer.subscription.trial_will_end` as well as the checkout,
  subscription and invoice events. Stripe's own trial-ending email stays off (ours carries the exact date).
- **Free previews and their checkout (Dec 13, 2026):** a preview is a row in `previews` made in Owner view →
  Previews (`portal/admin-previews.js`, actions `preview_create` / `preview_update` in `admin-client`). It
  holds the client's email, the preview's address, the build, the plan (Lead Catch, Front Desk or none: a plan without a checkout is refused), extra pages, monthly or
  yearly, and whether it is **ready** (live within 1 hour of payment) or a **mockup** (5 or 10 business
  days). It never holds a price: `netlify/lib/previews.js` reads the catalog and writes the client's
  sentences. The client sees the bar (`preview-bar.js`, one script tag on the preview, shadow DOM) or the
  same thing at `/preview/?p=TOKEN`. **Approve** calls `netlify/functions/preview.js`, which opens one
  Stripe Checkout Session (`netlify/lib/checkout.js`): the build fee, extra pages, the Front Desk setup,
  the plan, the Terms box required, the optional portfolio question, the client's email filled in, no
  signup first. It uses the same price IDs as the hand-made links and refuses to open if a Stripe price
  disagrees with the catalog. **Request changes** emails the studio inbox with reply-to the client. The
  webhook finds the preview by the session's `sunstead_preview` id, makes the account, records consent
  with the address that pressed Approve, and marks the preview paid. After payment the client lands on
  `/welcome/` (ready), `/welcome/build/…` (mockup) or `/welcome/files/…` (build-only). The tag and its
  notes for a client's preview are in `client-site-kit/preview-bar/`.
- **Client emails (pack v3.8, Dec 17, 2026):** the approved texts are `netlify/lib/email-pack.js`, word for
  word from `docs/email-pack-v3.8.md` (its changelog lists what the legal rebuild changed; v3.7 and v3.6 are kept
  beside it as history). Every account email's footer carries the address and the Terms, Privacy and Cancelling
  links (the lead alert keeps its short footer: owners reply to it and forward it). Two new ones wait for the
  owner's approval of their wording: H1 `servicesPaused` and H2 `legalNotice` (a draft until the owner sends it). Plan names in an email come from the catalog. Never reword one in code: change the pack, then the file. Every
  pack email goes through `netlify/lib/mailer.js`: one send per event (`email_sends`, unique on template
  and event key), and an email with a missing field is **held and flagged, never sent with a blank**. A
  send cut off mid-way is never re-sent by a machine. `netlify/lib/email-triggers.js` decides when each
  goes (payment, Mark live, Stripe's trial-ending event, cancellation) and `email-run` (every 3 hours) is
  the clock: reminders, the backup for the trial-ending email, the owner's daily digest. **The trial-ending
  email is a gate:** a charge within 2 days with no reminder sent flags and emails the owner. Prices and
  dates in an email come from the account's fields, never typed. No code path issues a refund or writes
  free text to a client about price, refunds or cancelling. Clients cancel in Plan & billing → Cancel plan
  (`plan-cancel`, two taps, no step-up; the shared logic is `netlify/lib/cancel.js`): inside the free month it
  stops today, after it at the end of the paid period. An emailed cancellation is recorded by the owner (Owner view
  → client → Legal and cancelling), which runs the same code and logs it as an email reply. The owner sees each client's emails in Owner view → client → Emails.
- **Limits (abuse protection, Dec 13, 2026):** every action that sends email or files a request is
  limited, and the whole list is one object, `LIMITS` in `netlify/lib/abuse.js` (counted in `rate_events`
  by `netlify/lib/rate-limit.js`; the owner's block list is `ip_blocks`). A function calls
  `abuse.gate(event, bucket, {email|user|key}, {db})` and returns what it gives back: nothing, 429 with
  the wait and `Retry-After`, 403 for a blocked connection, or 503. Change a number there and nowhere
  else; `tests/abuse.test.js` generates a test for every threshold and fails if a function that can send
  email is neither limited, admin-only, signed, secret-checked nor scheduled. The numbers are in
  `FINISH-RUN-DEC13.md` (Phase 7) and on screen in Owner view → Security → Limits → "Every limit".
  Preview link: looking 300 an hour per connection; approving 10 an hour per link and 20 per connection;
  change requests 5 an hour and 15 a day per link, 10 an hour per connection.
  **Fail modes, on purpose:** public senders (password reset, signup, preview) send nothing if the limits
  can't be read; signed-in actions carry on; lead alerts carry on. Password reset alone still works
  while the table doesn't exist yet (before the finish migration), so a pending update locks nobody out.
  Supabase's own signup and reset addresses take the public key, so "Allow new users to sign up" must
  stay off in the Supabase dashboard and its email rate limit low: our limits don't cover a direct call.
- **Spam and floods on forms:** `netlify/lib/spam-score.js` scores every public form submission the same
  way for the alert and for the stored row (60 or more is spam: hidden field, 3 or more links, spam
  wording, throwaway address, noise). Spam is stored as `spam`, the owner is not emailed, and the studio
  inbox gets a "Held as spam" note (10 an hour per form). Past 30 alerts an hour to one owner the alerts
  pause and the studio is told once. **A submission is always stored**: a limit holds an email, never a lead.
- **Accounts not made by checkout:** `netlify/lib/fake-account.js`. The Stripe webhook and the owner's
  own tools leave a 15-minute marker when they make an account; `profile-created` scores any account
  without one (50 or more is suspect: signup closed, throwaway domain, noise or links in the names, a
  burst of new accounts). A suspect account gets no welcome email, one note to the studio inbox, and a
  `risk_flags` row (`fake:<id>`) shown in Owner view → Security → "New accounts to check", where the
  owner answers **It's real** (the held welcome goes once) or **Remove** (the address is retyped; an
  account with a plan, a Stripe customer or admin rights is refused).
- **Demo line number (header "Call the demo line" button, "Hear the line live" on Plans, and on Home the hero's
  "Hear our AI front desk demo" link and "Hear the demo" inside the Front Desk price card, both from `demoLink()`):**
  `netlify/lib/site-config.js` (`SALES_PHONE`). Never type a number there: it reads `DEMO_LINE_NUMBER`
  from the environment or the local, git-ignored `.env`, and it is used only while
  `scripts/demo-line/test-log.json` has `critical_pass: true` or `scripts/demo-line/signoff.json` has
  `live: true` (Nick's own sign-off after calling the line himself). No number, or neither of those,
  means neither the button nor the block is on any page. After any of them changes, run `npm run build`.
- **Public pages:** generated from `site-src/` by `npm run build` (writes the HTML, `sitemap.xml`, and
  re-inlines the portal scripts and CSS into `portal/*.html`). Edit `site-src/`, never the generated
  HTML. Styles: `assets/site.css`; script: `assets/site.js`.
- **Terms, Privacy and cancelling (legal rebuild, Dec 17, 2026):** three pages, `/terms/`, `/privacy/` and
  `/cancel/`, written from the owner's plain-language source. **The text lives once**, in
  `netlify/lib/legal-text.js` (blocks tagged with the source line they came from); `site-src/legal.mjs` only
  renders it; prices and the worked examples come from the catalog. Both files start with
  `// PENDING ATTORNEY REVIEW before first paying client`: **a lawyer has not reviewed them; never say or imply
  they are legally approved.** Keep the owner's wording and meaning: never add a promise or a clause the owner did
  not give. A new gap is a visible `TODO` box on the page, not a guess (none are open: the owner settled the
  build-only, acceptable-use and "as is" wording on Dec 17, 2026, each taken from the Dec 13 Terms; there is no
  indemnity clause, left to the attorney). The owner is a **sole proprietor, no LLC**, and **no personal name is
  printed in the Terms, Privacy Policy or cancellation page** (owner, Dec 17, 2026): the business is named
  "Sunstead Studio, a Florida business" (`ENTITY`), and refunds are made "by the owner". Never add a legal name.
  Governing law and venue: Florida, Hillsborough County.
  **Versions:** `netlify/lib/legal.js` (`VERSION`, `PREVIOUS`, `LEGAL`) and the generated
  `netlify/lib/legal-versions.json` (document, version, number, effective date, SHA-256 of the text, path). After
  any change to the text run `npm run legal:publish`: it writes the fingerprints and the `legal_documents` rows in
  `supabase/migration-legal-dec17.sql` and `supabase/schema.sql`. The version and effective date sit at the top of
  each page with a link to the one before; the Dec 13 pages are kept word for word at `/terms/2026-12-13/` and
  `/privacy/2026-12-13/` (`site-src/legal/*-2026-12-13.html`, noindex). `/terms.html` and `/privacy.html` redirect.
  **Agreement log:** `netlify/lib/agreements.js` writes one append-only row per document to `agreements` (client,
  document, version, hash, time, method, IP, user agent, checkout session id) from the checkout checkbox, the
  portal and a cancellation. Methods: `checkout checkbox`, `portal`, `email reply`, and `owner action` (only when
  the owner cancels for non-payment). It never throws: a missing table must not break a payment. Owner view →
  client → Legal and cancelling → **Agreement history (PDF)** exports one client's full record
  (`netlify/lib/legal-pdf.js`).
  **Material change:** bump `lastMaterial`; Owner view → Security → Terms change notice shows who is waiting, the
  exact draft, and sends only on the owner's confirmed press (`netlify/lib/legal-notice.js`, table
  `legal_notices`). A client is held to new terms 30 days after **their own** notice; with no notice sent they see
  the banner and are never blocked.
  **Before production:** `npm run ship:check` fails while a placeholder or TODO remains, a fingerprint is stale, or
  a `VERSION` that hasn't shipped yet is not dated the deploy date (set `VERSION` to the deploy date, then
  `npm run legal:publish` and build). The version production serves is `LIVE_VERSION` in `netlify/lib/legal.js`
  (2026-12-17, shipped that day): while `VERSION` equals it, later deploys keep that effective date. After a new
  version ships, set `LIVE_VERSION` to it.
  `npm run legal:export` writes one PDF for the lawyer into `legal-export/` (git-ignored): every current document,
  the open TODOs, the log schema, Maya's greeting, a sample recovery email marked "DRAFT, not in use" and the
  retention schedule. The exact checkbox wording also lives in `netlify/lib/legal.js`.
- **Quote form:** Netlify Forms, form name `sunstead-inquiry`. Keep the form name and every field name.
  A hidden copy of the form with every field is on each page so Netlify keeps all fields.
  `assets/site.js` sends each visible form with a POST to `/` and then opens the form's own `action`
  page (`/contact/thanks/` or `/ig/thanks/`): a plain POST on this site shows Netlify's generic
  "Thank you!" page instead.
- **Fleet (real data, Dec 14, 2026):** Owner view → Fleet (`portal/admin-fleet.js`, function
  `fleet-admin`, reads in `netlify/lib/fleet-view.js`). Seven screens: Overview, Clients (each client's
  page has five locked details, its checks and its history), Pods, Exceptions, Activity, Money, Board.
  Every number is read at that moment from the accounts, the run log, Stripe and the audit log. Nothing
  is stored for the screen, nothing is made up: a figure that can't be read says "Not connected" and a
  real zero shows as 0. The roster is `netlify/lib/fleet-roster.js`: accounts in `profiles`, the three
  sites in `client-sites.js`, the test business. Sunstead's own site and the test business are never
  counted as clients. Internal tooling, never client-visible.
  **The nine checks ("pods")** are `netlify/lib/pods/*.js`, run by one runner, `netlify/lib/fleet-pods.js`
  (`fleet-pods-run`, once an hour; the run log `pod_runs` is the clock, so a check is due when its last
  run is older than its schedule allows). Each has the same four things: a schedule, a run log, a stop
  switch (`pod_switches`: any admin stops, only the owner resumes) and an alert. A problem is one item
  in the exception queue (`risk_flags`, source `pod:<check>:<client>`) that closes itself when the next
  run passes. Tiers (`netlify/lib/tiers.js`): **Now** is emailed to the studio inbox at once, **Today**
  goes in the daily digest, **Digest** in Monday's list. A drill is a made-up failure that runs the
  alert path for real, marked "[Drill]" everywhere, and never counts toward a check's health.
  **A check costs the site it checks.** A check reads at most 256 KB of a page (`get` in
  `pods/_util.js`), asks only for headers where it can (`answers`), reads a whole page once a week at
  most, and a site that doesn't answer (a 5xx, no connection) is "could not be checked", never a
  finding. **Tests, proofs and browser runs never load a client's live site:**
  `node scripts/fleet-proof.cjs` runs on recorded answers; `--live` asks the real sites, once, and only
  when the owner asks. (Dec 14, 2026: repeated proof runs against the live sites most likely helped
  push the Netlify account over its usage limit, and all three sites went down. Don't repeat it.)
  **Second press:** money, legal, refund and launch actions answer `409 { needs_confirm, restate,
  token }` first (`netlify/lib/confirm.js`); the screen shows that sentence and sends the token back.
  One-tap close in the exception queue is for low-stakes items only (`tiers.careful` decides).
  **Vulnerability board:** `netlify/lib/vulns.js`, table `vulnerabilities`. A scan finding closes only
  when a later scan no longer finds it; one filed by hand closes only with what was checked written
  down; the database refuses "verified" without it. There is no plain "done".
  **Google review replies** are drafted from the three texts in `docs/gbp-reply-drafts.md` (waiting for
  the owner's approval; a test fails if the code and that file differ), posted only on the owner's
  confirmed press, and never while Fleet Pause is on or the check is stopped.
  **Activity** is `audit_log`, read only: no edit or delete anywhere in the Fleet.
  **Fleet Pause:** any admin pauses, only the owner (`FLEET_OWNER_EMAIL`, default hello@) resumes, after
  the screen restates how many held emails will go; outbound email is held in `outbox` while paused.
  The older HQ push (`fleet-sync`, `scripts/hq-sync.mjs`) is still deployed, and nothing on the screen
  reads it any more.
- **Demo phone line (Retell):** `scripts/demo-line/`. `setup.mjs` (the agent's name is the first setting
  at the top) builds the prompt from the locked lineup in `agent.mjs` plus the live FAQ, and creates or
  updates the LLM, the agent and the one 813 number; `test-calls.mjs` places the scripted test calls
  (`scenarios.mjs`) and writes `test-log.md`/`test-log.json`. Ids live in `scripts/demo-line/.state.json`
  (git-ignored). After each call Retell posts to `netlify/functions/retell-webhook.js` (signed with the
  API key; unsigned or forged posts get 401), which emails hello@ the summary. Its inbound hook counts
  repeat callers. Sunstead's own Retell items carry "[house]" in their name so the cost audit skips them.
  The demo line uses ElevenLabs "Grace" on the Flash model `eleven_flash_v2` (the owner's pick, Dec 7;
  about $0.04/min of voice, against $0.015 for Cartesia), on GPT-4.1 at the fast tier. ElevenLabs runs on
  a Flash model only, never Multilingual v2 or v3: `setup.mjs` refuses any other ElevenLabs model.
  The opening (`OPENING_REST` in `agent.mjs`) is Nick's text, said word for word on every call; it asks
  only for the caller's name, and the prompt asks every other detail once, in order (phone, email,
  website or lead services, the intake questions, the job value). The facts sit in the prompt as a
  condensed sheet (`LINEUP`), rewritten for the Dec 16 offer in the repo only: **the live line keeps its old sheet
  until the owner says "ship Maya"**, and nobody runs `setup.mjs` before that. `setup.mjs` stops if the live FAQ no longer matches `FAQ_FINGERPRINT`, so
  update the sheet when the FAQ changes. Keep the prompt under 16,000 characters (a test checks): Retell
  bills extra when a call's average request passes 4,000 tokens. Cost guardrails on the agent: calls cut
  off at five minutes; silence gets a check-in at about 15 s and 30 s and a goodbye and hang-up at about
  45 s; only US callers reach the number. Retell has no per-caller rate limit (the repeat-caller rule
  above stands in) and the account's concurrency limit is 20 calls with burst off. Every completed call
  emails hello@ the summary and full transcript.
  Callback numbers: the prompt reads the caller ID from `{{user_number}}` (Retell's variable for the
  caller's number on inbound calls; `{{from_number}}` is not a Retell variable and would reach the model
  as raw text). She offers the caller ID first, takes any other number in chunks (area code, next three,
  last four), and may never say a number that is neither the caller ID nor digits the caller spoke. Keep
  phone-number-shaped examples out of the prompt: she once read back the example digits as a caller's
  number. A test and the test-call grader both check this.
- **Google profile (Dec 14, 2026):** every client with an active plan has a "Google profile" card on Home
  with three steps: **Confirm your details**, **Verify with Google**, **Done, we're managing it**
  (`portal/views/google.js`; the wording, the rules and the pack are `portal/lib/gbp-core.js`, shared by
  the browser and `netlify/lib/gbp.js`; the form is `portal/lib/gbp-form.js`). The record is one
  `gbp_profiles` row per business, written only by the server (`gbp-profile` for the client,
  `admin-client` actions `gbp_details` / `gbp_links` / `gbp_manager` / `gbp_on_site` for the owner).
  The rules: the client makes and verifies the profile on **their own** Google account (Google requires
  it; never say or imply Sunstead verified it); the studio account is added as **Manager, never Owner**
  (`gbp_manager` refuses an Owner role and logs it); the card says "Done" only after the owner presses
  **Confirm manager access** on Sunstead's end (or a daily Business Profile pull works). A client can
  never mark it themselves. A service-area business is never asked for and never stores a street address;
  town lists in the name or description are refused; no fake reviews, ever. The expectation sentence
  (first 30 to 60 days) is `EXPECT` in `gbp-core.js`. Lincoln's and Carone's packs are
  `netlify/lib/gbp-packs.js` (site facts only, unknowns asked, never invented) and
  `node scripts/gbp-pack.cjs` writes the pages to send them into `client-site-kit/gbp/` (a test fails if
  the committed pages differ from the generator). The review button, map and `sameAs` go on a client's
  site by hand, then the owner marks "Website links to it now". Limit: `client.gbp`, 15 an hour and 40 a
  day per account.
- **Autopilot engine (built dark, not sold since Dec 16, 2026):** `netlify/lib/autopilot.js` with `autopilot-tap` (signed WON / LOST /
  JOB DONE links in lead alerts), `autopilot-run` (day 2 and day 7, every 15 minutes) and
  `autopilot-reply` (a lead's reply stops the sequence). It runs only when `AUTOPILOT_ENABLED=on` and
  `AUTOPILOT_LINK_SECRET` are set in Netlify AND the business's row in `netlify/lib/form-owners.js` has
  `autopilot: true`. Today only the test business has it. Never switch it on for a real client without
  the owner's say-so. Email only: there is no SMS code path, and none may be added.
- **Autopilot's switches and its gate (Dec 14, 2026):** Owner view → Fleet → Autopilot
  (`portal/admin-autopilot.js`, function `autopilot-admin`).
  **Stop** is one press, for everyone or one business, with no deploy: any admin stops, only the owner
  resumes (`pod_switches`, read through `netlify/lib/pods.js`). The engine reads the switch before
  every email and **sends nothing when it can't read it**. Stopped means: a new lead gets the plain
  alert and no sequence, due follow-ups wait, a review request is not sent.
  **The activation test** (`netlify/lib/autopilot-activation.js`; the same routine locally with
  `node scripts/autopilot-activation.cjs`) runs made-up leads through the real form handler, engine
  and tap function on the test business, 31 checks and 8 emails, every one to the studio inbox, and
  leaves one made-up failure in the exception queue on purpose. **It is the gate in code:** a business
  that isn't the test business sends nothing unless the *latest* run on this site passed (an unfinished
  run counts as not passed), and held follow-ups put one item a day in the owner's queue. Not sellable
  until it has passed on the live site.
  **Late steps are skipped, never sent late:** the instant reply after 1 day, a follow-up after 3 days
  (`LATE_MS`). **Every follow-up carries the lead's own signed stop link**, which works even while
  Autopilot is stopped or off. **Problems are never silent:** a send that fails three times, a send cut
  off part-way (marked `unknown`, never re-sent by a machine), a missing review link, an unreadable
  switch and a closed gate each put one `risk_flags` item (`autopilot:…`) in the exception queue and
  email the studio inbox once. The four emails a lead receives are in `docs/autopilot-emails.md`,
  waiting for the owner's approval; a test fails if the code and that file differ. The run log is
  `pod_runs`; `pod_switches` and `pod_runs` are shared with the Fleet pods.
- **Per-client vendor costs:** `netlify/lib/vendors.js`. When a Front Desk subscription ends (or moves
  to a lower plan), `stripe-webhook` releases the client's Retell number, agent and LLM in the same run,
  retries once, and flags an orphan-number risk in the admin view and by email if it still fails. Each
  client's Retell items must be recorded in `vendor_resources` when their line is set up. Once a month
  the admin snapshot run audits Retell and Porkbun against active clients and emails hello@ only when
  something doesn't match. Netlify, Google Workspace and Claude are fixed costs and never in this audit.
- **Client portal (`portal/dashboard.html`):** Home (with the setup checklist), Leads, Calls (Front Desk
  only), Changes, Reports, Analytics, Messages, Plan & billing, Account. Every number comes from
  `portal-data`, which gates by plan (`portal/lib/plan-core.js`, shared by the browser and the server
  functions, and `netlify/lib/client-numbers.js`): a client never sees a view,
  button or number their plan doesn't include. Change requests: up to 2 small updates a month on every
  plan, fixes never count, a third waits for next month and the client is told (`submit-request`).
  Status words are the backend's: Received, In progress, Preview ready, Approved, Live.
  Account holds the trust panels: two-step sign-in, password and email changes, and Your data (CSV
  export of leads and calls, account deletion).
- **Owner view (`portal/admin.html`):** Clients (home), Previews, Exceptions (one queue, oldest first), Change
  requests, Messages, Billing, Security, Fleet. Reads come from `admin-console`; every change goes through
  `admin-client` or `admin-account` and is written to `audit_log` (append-only). Plan and entitlement
  changes, goodwill extras, onboarding steps, the Front Desk line state, Google IDs and pulls, lead form
  routes (`form_routes`), welcome and report emails all live there: nothing needed to run a client's plan
  needs code or a database console. Fleet is internal tooling and is never client-visible. Security
  (`portal/admin-security.js`) shows sign-in pauses (and clears them), who still has to accept the
  Terms, the admin two-step requirement, new accounts to check, blocked connections (block, lift; it
  refuses the owner's own connection) and the limits with what hit them in the last 24 hours.
- **Trust (Dec 12, 2026):** sign-in goes through `auth-login`, never straight to Supabase from the page.
  Cooldowns (`netlify/lib/auth-guard.js`): 5 misses pause an account 15 minutes, then 1 hour, then 4 hours;
  30 misses from one IP pause that IP; the owner of the account is emailed; an admin can clear a pause.
  "Forgot your password?" goes through `auth-recover` (limited, same answer for any address), never
  straight to Supabase. Signup is `portal-signup` (closed since payment became signup; the Terms box is
  required server-side; the optional box is portfolio permission only). Every acceptance is a row in `consent_records` (versions, wording, time, surface, IP,
  user agent), written only by the server and append-only. Two-step sign-in is Supabase TOTP
  (`auth-mfa`, `netlify/lib/mfa.js`): 10 backup codes, hashed; using one removes the authenticator and asks
  for a new one. Email change, password change, billing, export and deletion need a step-up (10 minutes).
  `account-security`, `account-export`, `account-delete` (cancel at period end, export for 30 days,
  deleted by day 60 except billing and tax records). `privacy-run` (daily) keeps the retention promises:
  sign-in records 30 days, call recordings and transcripts 90 days, due deletions. Leads stay for the
  account's life plus 60 days, billing 7 years, GA4 14 months (set in GA4 itself). Every Front Desk
  greeting must say the call is recorded. The admin two-step requirement is `app_settings.admin_mfa_required`:
  it stays `off` until the owner says they have enrolled and saved their backup codes. (Since Dec 17 each
  acceptance is also a row in `agreements`, with the document's fingerprint.) Every public table
  sits behind `mfa_ok()`: after creating a table, run `select public.enforce_mfa_policies();`.
  The two-account proof is in `supabase/proof-trust-dec12/` (README first; 78 isolation rows since the Fleet checks of Dec 14); the snippet and privacy page
  template for a client's own site are in `client-site-kit/` (never in the deploy zip).
- **Monthly report:** `report-run` on the 1st builds every active client's report for the month that
  ended (`netlify/lib/stations/retention/value-report.js`); the portal shows it and offers the PDF
  (`report-download`). Report emails go out only when `REPORTS_EMAIL=on`. An honest zero month waits for
  Nick's note in the exception queue before it goes out.
- **Database changes:** `supabase/migration-*.sql` (run in the Supabase SQL editor) and `supabase/schema.sql`.
  The Dec 7 portal build needs `supabase/migration-orchestra-portal-dec7.sql` run once before its deploy;
  the Dec 12 trust build needs `supabase/migration-trust-dec12.sql` run once before its deploy;
  the Dec 13 finish run needs `supabase/migration-finish-dec13.sql` run once (after the trust one). Until
  it has run, Mark live answers with a clear 409, the Previews view shows a notice, the daily billing
  guard skips, and hand-made payment links behave as before. Payment and cancellation emails still go
  (unlogged), the email clock skips and the Emails panel says the migration is needed. It also closes a hole: clients could edit
  their own `trial_ends_at`; the profile guard is now an allowlist (business name, first name, phone, domain).
  Its section 10 (the Fleet) makes `fleet_controls`, `outbox`, `vulnerabilities` and `gbp_reviews` and adds
  `risk_flags.tier`; its check row should read `new_tables_with_rls` = 11 and `fleet_rules_in_place` = 3.
  Until then the checks still run and alert, a "now" item shows as "today", and the Board and the review
  drafts say the migration is needed.
  The Dec 17 legal rebuild needs `supabase/migration-legal-dec17.sql` run once (after the finish one): it makes
  `legal_documents`, `agreements` and `legal_notices` (append-only, row-level security on, no client write policy)
  and adds `profiles.services_paused_at` / `services_paused_invoice`. Its check row should read
  `new_tables_with_rls` 3, `legal_versions` 5, `append_only_triggers` 3, `profile_columns_added` 2,
  `client_write_policies` 0, `public_tables_without_rls` 0. Until it has run: payments and cancelling still work
  (the agreement is not logged and the gap is flagged), the unpaid-invoice clock skips, the notice can't be sent
  and nobody is held to the new terms.
  As of Dec 12, 2026 production has never run `migration-fleet-dec6.sql`, `migration-autopilot-dec6.sql`
  or `migration-vendors-dec6.sql` (no HQ Fleet, Autopilot or vendor tables). Code that touches them
  must carry on without them; after running any of them, run `select public.enforce_mfa_policies();`.
- **The client kit (Dec 18, 2026; Lead Catch only):** a client's site is built from ONE file,
  `clients/<slug>/client.json`, the only place that client's facts live (`photos/` beside it, and
  `changes.md`, a dated log that only grows). `templates/<trade>/` is the look (`hvac` = NorthPeak,
  `roofing` = Ridgeline; no facts in a template), `modules/<plan>/` is what a plan adds (`lead_catch`
  built; `front_desk` and `revenue_recovery` are a README each, and a client set to one stops the
  build with "… module not built yet (prompt 8 / 9)"). Commands: `npm run client:new <slug> <trade>`,
  `client:check`, `client:build` (writes `dist/<slug>/` and a ZIP with every file at its root, only
  if every check passes), `client:deploy` (the client's own Netlify site, `sunstead-<slug>`; a live
  site asks first), `client:log`. The plain-words guide is `docs/client-kit.md`.
  The Netlify account protects every deploy of a NEW site with the team login (measured Dec 18, 2026:
  the sample preview answers 401). `client:deploy` reports it as `Access  LOCKED` and never changes an
  access setting itself; the owner sets the site to protect non-production deploys only (done for the
  sample on the owner's say-so, Dec 19, 2026: a PUT of `sso_login_context: non_production`). Form detection
  on a new site is switched on with PUT (POST and PATCH are ignored without an error).
  **The facts rule:** a page shows only what is in `client.json`. A missing required fact stops the
  build and is listed in `clients/<slug>/todo.md` (written by the checker, never by hand); a missing
  optional fact leaves its section off. An empty value counts as not given. No invented years,
  reviews, counts, awards or licences, and no price: `plan.monthly_price` and friends are refused,
  the money is read from the catalog by `tier`. Wording lives under `copy` and starts unconfirmed
  (`copy.confirmed: false`): fine in a preview, a live build waits for it.
  **Preview and live:** `"stage"` is the only switch. Preview: noindex, robots disallow, no Google
  tag, the banner "Preview for <business>", the form reaches hello@ only, stand-in images allowed
  (`approved:` from `templates/_approved-heroes/`, `standin:` from the template). Live: the client's
  own photos only, their own GA4 tag, no two clients sharing a hero photo or signature move.
  **Sunstead's side:** `netlify/lib/clients.generated.json` is written from every `client.json` by
  `npm run build` and `client:build` (a test fails when it is stale); `netlify/lib/kit-clients.js`
  turns it into rows that `form-owners.js` and `client-sites.js` add to their own. A typed row always
  wins. A kit client's alert subject is "New quote request: <service> - <name>" (the body is the
  approved lead alert); a preview or sample row has no alert address and is stored as a test. A
  TEST-SWEEP probe on a kit form sends the owner's alert itself to hello@ only, reply-to the person
  who filled it. So putting a kit client live includes one production deploy of Sunstead's own site.
  The 22 checks are in `scripts/client-kit/lib/checks.mjs`; the checker never sends an email or loads
  a live site. Photos are shrunk by `scripts/client-kit/shrink.py` (Python with Pillow, on the
  builder's machine only). `clients/`, `templates/`, `modules/` and `dist/` never go in Sunstead's
  own deploy zip. Carone and Lincoln are not on the kit: `docs/client-kit-moving-existing-sites.md`.
- **Orchestra (the automation map):** `ORCHESTRA.md` lists every process in the business as a station
  (trigger, inputs, task, self-check, output, gate, next), the seven owner exceptions, the deploy rails
  and the open decisions. The stations built so far are listed in `netlify/lib/orchestra/registry.js`
  (as of Dec 14, 2026: D0.7 in part, D0.21, D4.13 in part, D6.3, D7.3 to D7.6 in part, D8.0, D8.1, D11.2 to D11.4, D11.5 in part); everything still marked
  "to build" doesn't exist. `ORCHESTRA.md` and the registry must agree (`tests/orchestra-registry.test.js`);
  when they disagree, the map is wrong and is fixed in the same commit.

## Google tags (GA4)

- One GA4 property per site, never shared. The three tags, their pages and forms are in
  `netlify/lib/client-sites.js`: Sunstead `G-FQL6ZLLMZ0`, Carone `G-FG87ZVBRTR`, Lincoln `G-F8J51JHYLX`.
  The patches in `client-site-kit/` and `site-src/lib.mjs` must name the same IDs (a test checks).
- A tag ID (G-…) goes on the website. The daily pull needs the property's **number**, saved per client in
  Owner view → client → Google; the form refuses a tag ID typed there.
- **A page whose address carries a private token gets no Google tag at all** (`page({ tokenInUrl: true })`,
  today only `/preview/`). The tag reports the query string whatever `page_location` it is given
  (measured Dec 14, 2026). It does not report the part after `#`.
- `node scripts/ga4-verify.cjs <sunstead|carone|lincoln|all> [--dir <local copy>]` proves each page fires
  its own tag and only its own. It answers the hits itself, so nothing is added to a property. Run it
  after any deploy of a site, and before one with `--dir`.

## Brand

Cream `#faf3e3` / `#f4ead3`, card `#fffdf7`, ink `#292420`, muted `#6b655d`, teal action `#1d7f71`
(hover `#165f55`), the four-colour stripe, Hanken Grotesk. The logo is the half-sun mark from the Dec 14, 2026 logo kit: `LOGO` in
`site-src/lib.mjs` (header and footer), the same paths in the five portal pages, and the favicons rendered from
the kit's SVG. The sun-over-roofline mark is retired; don't bring it back. The share card is `og-image.jpg`. Real photos in plain `<img>` tags. About's day/night pair (`img/nick-about-*-dec14`, Dec 14, 2026) is the owner's own photos: never swap
them for stock or an AI person. The same pair sits side by side on Home in the founder section (owner's
exact note, ending at "not a sales team.": no call-answering promise there, only Front Desk answers calls; signed "Nick", captions "7 AM, Tampa" and "11 PM, same day"; no heading on screen, no frames, badges or icons; "Read my story" links to About).
The desk shot carries a shadow-only lift (screens stay the light source); don't brighten it further or retouch either
photo. Lincoln Welding appears only as a client: never say Nick works there. Alt text names Nick without pronouns. Every client site Sunstead
builds (and the preview bar on it) carries "Site by Sunstead Studio" linking to https://sunsteadstudio.com.
sunsteadstudio.com itself is the one exception (owner, Dec 15, 2026): its own footer has no credit and says "Based in
Tampa Bay, building for businesses across the US." instead (the five local pages keep their Tampa Bay line). The portal
pages on sunsteadstudio.com still show the credit; that's allowed, not required. GA tag
`G-FQL6ZLLMZ0` on every public page.

**Home ("two-tone dawn", owner, Dec 15, 2026; conversion pass Dec 16, 2026).** Reader: a trade owner on a phone in
the truck, who scrolls once and taps "See your free preview". **The hero is the owner's and is not to be changed.**
Everything below it is short except the prices: **about 820 words below the hero** (a test holds it under 880). Order:
hero; three pain cards (headline + one sentence each, the owner's copy); How it works (three short steps, one row on
desktop, a compact list with small inline numbers on a phone); pricing as paper cards in two rows (owner, Dec 18,
2026: the single white "receipt" panel is gone for good): "Build it" (One-pager, Website, Ambitious Build) and
"Run it" (Lead Catch, Front Desk with "Pilot" and "Hear the demo", Revenue Recovery with "Limited pilot"). **Every
card lists everything its build or plan includes** (the catalog's full list, with the teal check marks Plans uses,
never a shortened list: owner, Dec 18, 2026) and carries the brand stripe across its top: sky for Lead Catch, sky
and sun for Front Desk, sky, sun and orange for Revenue Recovery, teal for the builds. A teal-outlined button
(`.btn--brand`) sits at the foot of every card, then "See full plans"; "Sites we built" (Lincoln and Carone, one line each); the founder photos and note; three short
FAQs (the rest live on the FAQ page); the closing band. Build-only prices, annual billing, the files table, setup
details and the compare table are on Plans, not Home. No Autopilot.
- **One call to action, the same words everywhere: "See your free preview"** (`previewCta(location)` in
  `site-src/lib.mjs`, to `/contact/?need=preview`): in the hero, after the pain cards, after How it works, after
  pricing, in the closing band. **On a phone a sticky bar** carries the same button: it appears once the hero has
  scrolled away, sits above the safe area, and hides while any inline button, the preview form or the footer is on
  screen (`.sticky-cta`, `assets/site.js`). It stays the only filled button below the hero: the buttons under the
  prices are outlined, and the sticky bar hides while one of them is on screen.
- **Analytics (GA4, `assets/site.js`):** `cta_click` (`location`: hero / pain / steps / pricing / sticky, plus
  `close` and `plans`; a button under a price reports `location: card` with `item`: the build or plan), `scroll_depth` at 25/50/75/90 with `device`, `preview_form_start`, `demo_call_click`, and
  `generate_lead` on a real form send, reported from the thanks page (a session flag carries it across the page
  change; a TEST-SWEEP submission never reports one). `generate_lead` must be marked a key event in GA4 Admin by
  hand. `?ga_debug=1` on any page marks that visit's events for GA4 DebugView.
- The headline is the owner's: "Your site built right. Your leads sent straight to you. One guy from the trades
  keeping it running." Any $950 or $150 near the hero says "with a plan".
- **The sun** is `LOGO` itself (paths and colours untouched; only classes are added in `home()`), rising once in about
  2 seconds: the bands light blue → teal-green → gold → orange, the chrome line draws across, the night lifts off.
  Inline SVG and CSS only, `transform` and `opacity` only, no video, canvas or library. The finished state is the default
  style and the animation runs only under `prefers-reduced-motion: no-preference`, so reduced motion and no-CSS-animation
  both get the still sun. The dark dawn panel sits behind the sun only and warms to sand as it rises; the words are
  ink on cream below the chrome line from the first paint, never on the sky. On a phone the panel is a short band
  across the top with the text below. The page closes at dusk: the sun still on an ink panel, the words on cream.
- **The horizon** (owner, Dec 15, 2026): along the chrome line, a low flat ink silhouette (`site-src/skyline.mjs`): a
  small-town main street (houses, a sawtooth workshop, storefronts, a water tower, power lines) and one early-80s
  regular-cab, short-bed pickup, kept up like a restored work truck (boxy cab, flat hood, square headlight, a chrome line
  on the bumpers, a slight lift on chunky tires), parked facing the sun. An original silhouette: no badge, grille emblem,
  maker's or model's name or lettering, and no vehicle brand or model word anywhere on the page or in the code.
  Two SVG pieces sized in the logo's own units, one each side of the sun; they never overlap it.
- **After the sunrise** the scene stays alive, slowly: soft, uneven light shafts behind the sun turn once a minute (never
  even, bold wedges: they must not read as a flag emblem), the glow breathes on a 6-second cycle, a highlight runs along
  the chrome line every 7 seconds, and the pickup's headlights flick on at the start of the sunrise and fade as day breaks.
  On a desktop with a mouse the sun drifts about 4px and the street about 8px with the pointer; scrolling away sinks the
  sun a little (CSS scroll-driven animation, skipped where a browser lacks it). The loops pause off screen. All of it is
  CSS `transform`/`opacity` plus a few lines in `assets/site.js` (the off-screen pause and the pointer drift); none of it
  runs under reduced motion, which gets the finished still scene.
- **The panel** takes at least half the hero from tablet up (two equal grid rows around the chrome line), and the hero
  fills the first screen with the headline, subline and button on it, short laptop screens included. On a phone it stays
  a short band. The day sky is deeper at the top, with a faint still paper grain (an SVG noise tile), never VHS grain.
- **The chrome line** splits the hero and the closing band, and returns quietly only at sections marked `has-chrome`
  (Prices and the founder section today). Not on every section.
- **Home-only look:** Archivo Expanded 800 (`assets/fonts/archivo-expanded-800-latin.woff2`, self-hosted, OFL in
  `archivo-OFL.txt`) for h1/h2 and prices, and the chrome line as the section divider. Never a vehicle maker's logo,
  badge or model name, no neon, VHS grain, chrome text or purple. No stat grids, icon-feature grids, chips or "Why choose us".
- **Ownership FAQ:** Home's "Do I own my website?" now carries the short files rule (`FILES_RULE_SHORT`, Dec 16,
  2026): the domain is theirs from day one, the files unlock at the build-only price, 60 days after cancelling. The
  full rule and its table are on Plans and in the FAQ.

## Before you call it done

- `npm test`: everything passes except one known date-dependent admin snapshot test
  ("snapshot: owner-only; 'take' writes one row per day…"). Don't chase it; don't break anything else.
- Read your code back and test the logic: navigation, form wiring, every outbound link, portal flows.
- Look at every page you touched at 3440, 1920, 1440 and 390px (owner's rule, Dec 13, 2026): no narrow
  centre column, header pinned near the edges, about 20px padding on a phone, no sideways scroll, 44px tap
  targets. `assets/site.css` and `portal/portal.css` are in rem on purpose: from 1600px up the root size
  grows with the window, so write new sizes in rem (hairlines under 4px stay px), never px. That goes for
  inline styles in the portal scripts too.
- Do that looking on a local copy or on stand-in data. Never screenshot, crawl or test against the three
  live sites in a loop: one request when it is really needed, no more.

## Deploy rules

- Deploy **once**, to the existing Netlify site for sunsteadstudio.com. No test deploys.
- Manual deploys replace the whole site. Upload **one zip with every file at the zip root**: all pages,
  `assets/`, `img/`, `portal/`, `preview/`, `preview-bar.js`, `welcome/`, `terms/`, `privacy/`, `cancel/`, favicons, `og-image.jpg`, `robots.txt`,
  `sitemap.xml`, `_redirects`, `netlify.toml`, `package.json` and the `netlify/` folder. Never upload `index.html` alone.
- Run `npm run build`, `npm test` and `npm run ship:check` before zipping. A failed ship check stops the deploy.
- The site uses Netlify Drop's build mode ("Build from drop deployment"): Netlify builds the zip, which
  is what bundles `netlify/functions` and registers the schedules. Dropping the zip on the site's Deploys
  page does this; so does `POST https://api.netlify.com/api/v1/sites/<site_id>/builds` with the zip as
  the raw body and `Content-Type: application/zip` (no branch = production). After a deploy, check that
  the deploy lists every function (50 after the Dec 13 finish run: `preview`, `billing-guard-run`,
  `plan-cancel`, `email-run`, `auth-recover`, `gbp-profile`, `autopilot-admin`, `fleet-admin` and
  `fleet-pods-run` are new), including `form-forward` and `retell-webhook`.
- Every deploy and every request spends the Netlify account's usage allowance. When it runs out Netlify
  answers `503 usage_exceeded` for every page and function on every site in the account (it happened on
  Dec 14, 2026). Deploy as few times as possible, and never point a loop, a test or a proof at a live site.
- Never put `.env`, `scripts/`, `tests/`, `supabase/` or `client-site-kit/` in the zip: the zip is built from an allowlist of site files.
- Environment variables (set in Netlify, never in code): `SUPABASE_URL`, `SUPABASE_ANON_KEY`,
  `SUPABASE_SERVICE_ROLE_KEY`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `RESEND_API_KEY`,
  `PROFILE_WEBHOOK_SECRET`, `FORM_FORWARD_SECRET`, `SITE_URL`, `FLEET_SYNC_SECRET`, `FLEET_OWNER_EMAIL` (optional),
  `RETELL_API_KEY` (demo line webhook, Front Desk teardown, cost audit), `DEMO_LINE_TEST_CALLERS` (optional),
  `PORKBUN_API_KEY` and `PORKBUN_SECRET_API_KEY` (cost audit), `NETLIFY_API_TOKEN` (optional: lets the
  weekly spam-folder check read the form host's own spam folder; unset, that part says so and is skipped), `PORKBUN_HOUSE_DOMAINS` (optional, default
  sunsteadstudio.com), `REPORTS_EMAIL` (`on` sends the monthly report emails; unset, reports are only
  stored for the portal), `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET` and
  `GOOGLE_OAUTH_REFRESH_TOKEN` (the daily GA4 and Business Profile pull; unset, it calls nothing), and,
  only when the owner switches Autopilot on: `AUTOPILOT_ENABLED`,
  `AUTOPILOT_LINK_SECRET`, `AUTOPILOT_REPLY_DOMAIN`, `AUTOPILOT_INBOUND_SECRET`.
