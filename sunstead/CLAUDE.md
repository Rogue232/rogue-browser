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
- Tampa Bay appears as **home base** ("I run Sunstead Studio from Tampa Bay", the footer's "Tampa Bay,
  Florida") and in the **five local SEO pages** (Tampa barbershop, Tampa tattoo, Tampa Bay pressure washing,
  St. Petersburg small business, Tampa website management). Those five are search assets: leave them as they are.
- In `site-src/lib.mjs`, `page({ local: true })` (used only by those five) keeps their Tampa Bay footer line
  and LocalBusiness city list; every other page gets the nationwide footer line and `areaServed: United States`.

## Locked facts (change only when the owner says so)

**Builds (one-time):**
- One-pager: **$250 one-time, then your plan.**
- Website: **$500 one-time, then your plan.** Up to 6 pages: Home, Services, Gallery, About, Contact, and one service-area page.
- Extra pages: **$100 each.**
- Client portal: not sold on the public site. The only wording is "Need a client portal? Ask us."
- Public pages never say "launch fee". Say "$250 one-time" / "$500 one-time".
- Every build runs on a plan. Plans are never bought on their own, and plan cards never link to checkout.

**Plans (monthly).** Headline: "Three plans. Each one includes everything in the plan before it."
- **Core, $150/mo.** "Built to be found." Daily automatic site check; technical SEO built in (titles and
  descriptions for each service and town, LocalBusiness schema, sitemap submitted); Google Business
  Profile set up correctly; an instant email alert for every quote request; a monthly lead count (real
  requests only); up to 2 small updates a month; hosting included.
- **Autopilot, $250/mo.** Everything in Core, plus: an instant reply email to every new lead, in the
  owner's name, within a minute; two automatic quote follow-ups (day 2 and day 7) that stop when the job
  is marked won or lost; an automatic review request when a job is marked done; won/lost counts in the
  monthly report; a chat assistant on the website. **Email only.**
- **Front Desk, $500/mo.** "Never miss a lead." Everything in Autopilot, plus an AI phone line that
  answers missed calls (after hours, busy, no answer) and an email summary of every call. The owner keeps
  their number (call forwarding). The tagline is about answering calls, nothing more.
- Annual Core ($1,500/yr) appears only in the FAQ.

**Free month and setup fee:**
- Core and Autopilot: first month free; the first charge is 30 days after the site goes live.
  (The Terms say "First month free, then $150/mo starting 31 days after your site goes live." Leave the Terms wording as is.)
- Front Desk: **no free month.** $500/mo starts the day the phone line goes live.
- Front Desk phone setup: **$350 one-time**, charged at signup with the build fee. It covers the number,
  the agent built on the business's details, call forwarding set up with the carrier, and live test calls.

**Ownership and refunds:** build fee refunded if they cancel within 30 days of go-live; the domain is
always theirs; the site files are theirs after the first paid month; files-only handover is "ask us".

**Plan changes:** a new rate starts on the next billing cycle. Moving down from Front Desk ends phone
answering at the end of the paid period.

## Lead counting

- A **lead** is a form submission from the client's website.
- A **phone lead** is an answered Front Desk call tagged "New lead".
- They are always counted and reported **separately**. Never add them into one number.
- Counts are real requests only: no spam, no tests, no estimates.

## Never

- Never promise texting or SMS. No plan sends text messages. (The Terms and Privacy pages still carry
  the live site's SMS wording word for word; that is the owner's decision to change, not ours.)
- Never promise lead volume, rankings or "more calls".
- Never invent testimonials, results, review scores or client counts. Real clients may be named only for
  facts: Lincoln Welding & Fabrication, Carone Care Maintenance.
- Never use the word "agency" anywhere (copy, code comments, alt text).
- Never print "ADA compliant". Build to WCAG AA and don't claim it.
- No hype, urgency, countdowns or discounts. No talking down a visitor's current site.
- Secrets and API keys live in environment variables only: never in code, commits, logs or reports.

## Existing behaviour that must not change

Carone Care's lead alerts and form forwarding (`netlify/functions/form-forward.js`) keep working
exactly as they do today. Lead alerts send from the alerts address and are never held by Fleet Pause.

## Where things live

- **Prices and plans:** `netlify/lib/catalog.js` (source of truth). Browser copies: `portal/app.js`,
  `portal/lib/admin-core.js`, `portal/lib/plan-core.js`. A test checks they agree.
- **Stripe IDs:** only `netlify/lib/stripe-ids.js`.
- **Front Desk "Call us and try it" number:** `netlify/lib/site-config.js` (`SALES_PHONE`). Empty means
  the block is not on the page at all. After changing it, run `npm run build`.
- **Public pages:** generated from `site-src/` by `npm run build` (writes the HTML, `sitemap.xml`, and
  re-inlines the portal scripts and CSS into `portal/*.html`). Edit `site-src/`, never the generated
  HTML. Styles: `assets/site.css`; script: `assets/site.js`.
- **Terms and Privacy:** `site-src/legal/*.live.html` are the live text word for word; `site-src/legal.mjs`
  applies the few agreed edits. Don't rewrite them.
- **Quote form:** Netlify Forms, form name `sunstead-inquiry`. Keep the form name and every field name.
  A hidden copy of the form with every field is on each page so Netlify keeps all fields.
  `assets/site.js` sends each visible form with a POST to `/` and then opens the form's own `action`
  page (`/contact/thanks/` or `/ig/thanks/`): a plain POST on this site shows Netlify's generic
  "Thank you!" page instead.
- **Fleet:** HQ pushes to `/.netlify/functions/fleet-sync` (signed with `FLEET_SYNC_SECRET`; contract in
  `scripts/hq-sync.mjs`). The admin Fleet view reads it. Fleet Pause: any admin pauses, only the owner
  (`FLEET_OWNER_EMAIL`, default hello@) resumes; outbound email is held in `outbox` while paused.
- **Database changes:** `supabase/migration-*.sql` (run in the Supabase SQL editor) and `supabase/schema.sql`.

## Brand

Cream `#faf3e3` / `#f4ead3`, card `#fffdf7`, ink `#292420`, muted `#6b655d`, teal action `#1d7f71`
(hover `#165f55`), the four-colour stripe, Hanken Grotesk. Real photos in plain `<img>` tags. Every page
and portal view carries "Site by Sunstead Studio" linking to https://sunsteadstudio.com. GA tag
`G-FQL6ZLLMZ0` on every public page.

## Before you call it done

- `npm test`: everything passes except one known date-dependent admin snapshot test
  ("snapshot: owner-only; 'take' writes one row per day…"). Don't chase it; don't break anything else.
- Read your code back and test the logic: navigation, form wiring, every outbound link, portal flows.
- Look at every page you touched at phone width (390px) and desktop width (1440px).

## Deploy rules

- Deploy **once**, to the existing Netlify site for sunsteadstudio.com. No test deploys.
- Manual deploys replace the whole site. Upload **one zip with every file at the zip root**: all pages,
  `assets/`, `img/`, `portal/`, favicons, `og-image.png`, `robots.txt`, `sitemap.xml`, `_redirects`,
  `netlify.toml`, `package.json` and the `netlify/` folder. Never upload `index.html` alone.
- Run `npm run build` and `npm test` before zipping.
- The site uses Netlify Drop's build mode ("Build from drop deployment"): Netlify builds the zip, which
  is what bundles `netlify/functions` and registers the schedules. Dropping the zip on the site's Deploys
  page does this; so does `POST https://api.netlify.com/api/v1/sites/<site_id>/builds` with the zip as
  the raw body and `Content-Type: application/zip` (no branch = production). After a deploy, check that
  the deploy lists every function (23 as of Dec 6, 2026), including `form-forward`.
- Environment variables (set in Netlify, never in code): `SUPABASE_URL`, `SUPABASE_ANON_KEY`,
  `SUPABASE_SERVICE_ROLE_KEY`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `RESEND_API_KEY`,
  `PROFILE_WEBHOOK_SECRET`, `FORM_FORWARD_SECRET`, `SITE_URL`, `FLEET_SYNC_SECRET`, `FLEET_OWNER_EMAIL` (optional).
