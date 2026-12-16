# Sunstead Studio — website and client portal

One Netlify project: the marketing site (`index.html`), the client portal (`portal/`), and server functions (`netlify/functions/`).

> **Dec 6, 2026 rebuild.** Read `CLAUDE.md` first: it holds the locked prices, plan rules and deploy rules.
> The public pages are now static pages generated from `site-src/` with `npm run build` (the generated HTML
> is committed and deployed as is; Netlify still runs no build). New since then: Autopilot and Front Desk
> plans, the admin Fleet view with HQ sync and Fleet Pause (`FLEET_SYNC_SECRET`, optional `FLEET_OWNER_EMAIL`),
> and two migrations to run in order: `supabase/migration-plans-dec6.sql`, then `supabase/migration-fleet-dec6.sql`.
> Sections below that describe the old single-page `index.html` are history.
>
> **Dec 16, 2026 offer reset.** The plans are Lead Catch (database key `core`), Front Desk (pilot) and Revenue
> Recovery (limited pilot, ask only, no checkout). Autopilot is no longer sold; its code is kept dark. Every name
> and price lives in `netlify/lib/catalog.js` and nowhere else.

## (a) What was built, and why this backend

**Backend: Supabase (auth, Postgres, storage) + Netlify Functions (Stripe webhook, email, server actions).**
Supabase gives real email/password auth with verification and password reset, a Postgres database with Row Level Security (so a client can only ever read their own data), and private file storage, all on a free tier. Netlify Functions keep the Stripe secret key and the service role key on the server and need no extra hosting. There is no build step, and the functions have no npm dependencies, so there's nothing to install.

**Marketing site** (`index.html`): the existing site with the demo removed. Home, pricing, work, FAQ and the quote form are unchanged apart from the copy noted below. The "Client sign-in" links go to `/portal/`.

**Client portal** (`portal/`):
- `index.html` sign in, with forgot-password
- `signup.html` free sign-up (no card)
- `reset.html` set a password (from the reset or owner-invite link)
- `dashboard.html` the client dashboard: one next action, plan card, website card, business profile, change requests with photo uploads, request history, plans and builds
- `admin.html` owner view: clients grouped by status (Free — no plan, Active, Complimentary, Inactive or pending), Founding Five counter, request queue (Submitted → In progress → Done), unmatched payments, add a complimentary client

**Server** (`netlify/functions/`):
- `stripe-webhook` verifies the Stripe signature, activates the account on a completed payment, records the locked rate, cancels a replaced subscription on upgrade, and marks plans inactive when a subscription ends. Each event is processed once.
- `start-checkout` records that a client started checkout (so an abandoned payment shows as "payment pending"), then returns the Stripe payment link with the client's account attached.
- `billing-portal` opens Stripe's customer billing portal (update card, cancel).
- `submit-request` checks the account has an active plan (on the server, not just in the browser), validates the form, stores the request, and sends the emails.
- `admin-update-request` owner-only status changes; each change emails the client.
- `admin-account` owner-only: comp invites, manual plan/rate changes, linking an unmatched payment.
- `profile-created` sends the free-account welcome email when a profile is created (called by a Supabase database webhook).

Shared code lives in `netlify/lib/`: products and prices (`catalog.js`), the Stripe payment link and price IDs (`stripe-ids.js`, the one place they live), Stripe signature and API (`stripe.js`), Supabase (`supabase.js`), emails (`email.js`), validation (`validate.js`), and checkout activation (`apply.js`, used by both the webhook and the owner's "link payment" action).

**Prices** live in `netlify/lib/catalog.js` and, as a copy for the browser (names and prices only, no payment links), in `portal/app.js` and its inline copies in the portal HTML files. Keep them in step. **Stripe IDs** (payment link URL, `plink_` ID, `price_` ID per product) live only in `netlify/lib/stripe-ids.js`.

**Marketing copy changes.** I corrected the lines that described features the portal doesn't have: the approval step, specials, photo drag-and-drop, and "change it back." The FAQ and chat answer now describe the real dashboard. Founding Five copy is unchanged. Preview Build ($150) is in the portal's build list, but it is not on the public pricing page yet. That's a decision for you (see the end of this README).

**Founding Five counter** is admin-only (shown in `admin.html`). The public site has no live counter.

## (b) Setup checklist (things only the owner can do)

Do these in order. Use Stripe **test mode** and a preview deploy first, then switch to live.

### 1. Create the Supabase project
1. supabase.com → New project. Choose a region near Tampa and save the database password.
2. **SQL Editor → New query** → paste all of `supabase/schema.sql` → **Run**. You should see no errors.

### 2. Connect the browser to Supabase (public keys)
1. Supabase → **Project Settings → API**.
2. Copy **Project URL** and the **anon public** key into `portal/config.js`:
   ```js
   window.SUNSTEAD_CONFIG = { SUPABASE_URL: 'https://xxxx.supabase.co', SUPABASE_ANON_KEY: 'eyJ…' };
   ```
   These two values are safe in the browser. **Never** put the `service_role` key here.

### 3. Auth settings
Supabase → **Authentication → URL Configuration**
- **Site URL:** `https://sunsteadstudio.com`
- **Redirect URLs:** add `https://sunsteadstudio.com/portal/*` and, for previews, your Netlify deploy URL with `/portal/*`.

Supabase → **Authentication → Sign In / Providers → Email**
- Keep **Confirm email** on (verification on sign-up is required).

Supabase → **Authentication → SMTP Settings** (so auth emails come from Sunstead)
- Enable custom SMTP using Resend (see step 6): host `smtp.resend.com`, port `465`, username `resend`, password = your Resend API key, sender `hello@sunsteadstudio.com`, sender name `Sunstead Studio`.

### 4. Make yourself the owner (admin)
1. Sign up at `/portal/signup.html` with your own email, verify it, and sign in once.
2. Supabase → **SQL Editor** → run:
   ```sql
   update public.profiles set is_admin = true where email = 'hello@sunsteadstudio.com';
   ```
3. Visit `/portal/admin.html`.

### 5. Database webhook for the free-account welcome email
Supabase → **Database → Webhooks → Create a new hook**
- Name: `profile-created`. Table: `public.profiles`. Events: **Insert**. Type: HTTP Request, method **POST**.
- URL: `https://sunsteadstudio.com/.netlify/functions/profile-created`
- HTTP headers: `x-webhook-secret` = a long random string you generate (this same value goes into Netlify as `PROFILE_WEBHOOK_SECRET`).

### 6. Resend (transactional email)
1. resend.com → create an account → **Domains → Add domain** → `sunsteadstudio.com`. Add the DNS records it shows at your DNS host, and wait for "Verified".
2. **API Keys → Create API key** (sending access). Copy it. It goes into Netlify as `RESEND_API_KEY`.

### 7. Stripe
1. Confirm the seven payment links in the brief are in **test mode** first, or create test links with the same amounts (see the Test script below). Live links are the ones in the brief.
2. **Each payment link → Settings → After payment → Redirect to a page** → `https://sunsteadstudio.com/portal/dashboard.html?checkout=return`. This makes the dashboard show "Activating…" after payment.
3. **Developers → Webhooks → Add endpoint**
   - URL: `https://sunsteadstudio.com/.netlify/functions/stripe-webhook`
   - Events: `checkout.session.completed`, `customer.subscription.updated`, `customer.subscription.deleted`
   - Copy the **Signing secret** (`whsec_…`). It goes into Netlify as `STRIPE_WEBHOOK_SECRET`.
4. **Settings → Billing → Customer portal** → turn it on. Allow: **update payment method**, **cancel subscriptions** (cancel at period end). Set the business name and support email to hello@sunsteadstudio.com. Plan switching is handled by the Upkeep/Upkeep Large/Managed payment links instead, so leave it off.
5. **Developers → API keys** → copy the **Secret key** (`sk_…`). It goes into Netlify as `STRIPE_SECRET_KEY`. Never put it in the browser.

### 8. Netlify
1. Netlify → **Add new site → Import from Git** (or drag-and-drop deploy of the `sunstead` folder). Publish directory: `.`. The `netlify.toml` already sets the functions folder and Node 20.
2. **Site configuration → Environment variables** → add:

| Variable | Where it comes from |
|---|---|
| `SUPABASE_URL` | Supabase → Project Settings → API → Project URL |
| `SUPABASE_ANON_KEY` | Supabase → Project Settings → API → anon public |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase → Project Settings → API → **service_role** (secret) |
| `STRIPE_SECRET_KEY` | Stripe → Developers → API keys → Secret key |
| `STRIPE_WEBHOOK_SECRET` | Stripe → Webhooks → endpoint → Signing secret |
| `RESEND_API_KEY` | Resend → API Keys |
| `PROFILE_WEBHOOK_SECRET` | The random string from step 5 |
| `SITE_URL` | `https://sunsteadstudio.com` |
| `FLEET_SYNC_SECRET` | A long random string you make; the same value goes into HQ's sync job |
| `FLEET_OWNER_EMAIL` | Optional. The one account that can resume a Fleet Pause (default hello@sunsteadstudio.com) |

3. Trigger a new deploy after adding variables.
4. Point the domain **sunsteadstudio.com** at the Netlify site (Domain management).

### 9. Keep the browser keys in sync
After deploying, confirm `portal/config.js` has the Supabase URL and anon key (step 2). Commit and redeploy.

### 10. Going live
Repeat steps 7 and 8 with **live** Stripe keys and live payment links. Update the webhook endpoint to the live mode and copy its new signing secret into `STRIPE_WEBHOOK_SECRET`.

## (c) End-to-end test script

Run in Stripe **test mode** against a preview deploy first.

1. **Sign up free.** Go to `/portal/signup.html`. Enter a business name, first name, email, password. Expect "Check your email." Open the verification email, click it. You land on the dashboard.
2. **Preview mode.** Expect "You're in preview mode," the empty website state ("Your website will live here once your plan is active"), and "No active plan." Expect the free welcome email in the inbox.
3. **Locked action.** Pick "Fix request," fill it in, click **Send request**. Expect the plan pop-up: "Pick a plan and you're live," with Upkeep, Upkeep Large and Managed.
4. **Activate.** Click **Activate Upkeep**. Expect the browser to go to Stripe. Pay with test card `4242 4242 4242 4242`, any future date, any CVC. Use the same email as the account.
5. **Account goes active.** You return to the dashboard. Expect "Payment received — activating…", then "You're live." The plan card shows Upkeep, locked rate $75/mo, next billing date. The paid welcome email arrives.
6. **Submit a request with a photo.** Choose "Menu update," fill it in, attach a JPG. Click **Send request**. Expect the success message with a reference number. The request appears in history as Submitted. The confirmation email arrives, and a copy arrives at hello@sunsteadstudio.com.
7. **Owner moves it.** Sign in as the owner, open `/portal/admin.html` → Requests. Click **Mark In progress**, then **Mark Done**. Expect the client to get two status emails.
8. **Client sees it.** Back in the client dashboard, refresh. The request shows In progress, then Done with its updated date.
9. **Upgrade.** On the plan card, click **Upgrade to Upkeep Large**. Pay with the test card. Expect the dashboard to show Upkeep Large with the new locked rate ($150). Check in Stripe that the old Upkeep subscription was cancelled, so there's one active subscription.
10. **Cancel from billing.** Click **Manage billing or cancel**. Cancel in Stripe's portal. Expect the subscription deleted webhook to fire, and the dashboard to show "Your plan is inactive" with a **Restart a plan** button. Requests should be blocked again.
11. **Edge cases to try:** sign up twice with the same email (expect "There's already an account"); pay with a different email (it appears under Unmatched payments in admin; link it to the right client); start checkout and close the tab (the dashboard shows "Your payment isn't finished yet" with **Finish checkout**).

Automated checks for the pure logic (signature check, price matching, validation, status rules):
```
npm test
```

## What is not verified here, and open decisions

I could not run this against a live Supabase project, Stripe account, or Resend domain. Those need your accounts. What I did verify:
- The 10 unit tests pass (`npm test`): Stripe signature check, price matching to products, payment links, upgrade ladder, request validation, attachment ownership, status rules, and submit rules.
- Every page loads with no script errors and no sideways scrolling at 390px and 1440px.
- The dashboard in its free and active states, with the locked submit opening the plan pop-up, tested against a stubbed backend. The stub is not in the deliverable.

Known limits and decisions for you:
- **Website thumbnail:** the website card shows the domain and an "Open my website" button. A live thumbnail needs a screenshot service, which I didn't add.
- **Upgrades create a new subscription** through the same payment link, so the client re-enters card details, and the old subscription is cancelled immediately with no proration credit. If you'd rather have Stripe prorate, switch upgrades to the customer portal's plan switching.
- **Purchases are matched by Stripe ID, never by amount.** The webhook recognises a purchase by the Payment Link used, then by the Price bought, using `netlify/lib/stripe-ids.js`. A payment whose link and price aren't listed there lands in Unmatched payments for you to link (once its IDs are added, "Link" works for it). Existing subscriptions keep their own Price, so a price change never moves a grandfathered client; their locked rate is never rewritten unless their subscription moves to a listed Price.
- **Preview Build** ($150) appears in the portal's build list but not on the public pricing page. Should it go on the public pricing page?
- **Founding Five counter:** the admin counts paid Founding Five builds and comped accounts marked Founding Five.
- **Sign-up email verification** is required. The free welcome comes from the database webhook, so it depends on step 5.
