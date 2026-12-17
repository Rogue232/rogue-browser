# SUNSTEAD EMAIL TEMPLATES — APPROVAL PACK **v3.8**

For: Nick · Dec 17, 2026 (the legal rebuild; v3.7 was Dec 16, 2026) · **This file supersedes
all earlier packs (v2, v3, v3.1, v3.2, v3.3, v3.4, v3.5, v3.6, v3.7) in full. Approval applies to the exact texts in THIS
file — if a copy differs from this file, this file governs.**
Policy: Email Automation Policy (Claude memo, Nick-approved Dec 2, 2026),
plus the fact-notice rule below.

**What you're approving — the full scope:** 19 live templates (§A, with
revisions as shown), 1 new template (#20, §C), 3 amendments (§D), and 16
new trigger texts (§F: F1–F4, F5-A–F5-D, F6–F12, plus F3's 48h reminder),
and 3 build-only templates (§G: B1–B3), and 2 notices new in v3.8
(§H: H1 plan services paused, H2 terms change notice). Approving this
pack approves ALL of it, §F and §H included. Fields in braces are filled by
code. Nothing else varies. Any later change to a template needs your
approval again.

**Class 1 / Class 2 — the fact-notice rule (new, written per the Dec 2
review):** Class 1 (automatic) includes after-the-fact factual notices
about money and cancellation: the trial-ending reminder for an
already-agreed plan (#20), the site-live email stating the first monthly
charge (F4), the annual renewal notice (F9), and the cancellation
confirmation (F5-A–F5-D). What makes them Class 1 is that they only STATE facts
about something already agreed or already done. Anything that opens a
conversation or a decision about price, a refund, or a cancellation is
Class 2 — Nick approves it. F5-A–F5-D are the model: the cancellation
conversation is Class 2; the confirmation afterward only states facts.

**Standing facts every template obeys:**
- **One timestamp governs Lead Catch money dates:
  `trial_ends_at`, set at go-live.** The free month starts at
  GO-LIVE, not at checkout or signup. The refund window is: cancel
  **before `trial_ends_at`** for a build-fee refund. The first
  monthly charge lands **at `trial_ends_at`**. Both read from that
  one timestamp — code never does independent day math, so there is
  no gap day with neither refund nor charge, and no overlap.
  Customer-facing wording may say "day 31" only as a plain-language
  approximation, always tied to the exact date shown to the client
  via {trial_end_date}. A client is never burning their free month
  while waiting on us or on their own info.
- **Front Desk has no trial.** Its billing anchor is the
  phone-service go-live date: monthly billing and the setup fee run
  from go-live, stated separately wherever it matters. The 30-day
  build-fee refund window still applies to the build fee; it does
  not make Front Desk monthly charges or the setup fee refundable
  (see {charge_status_line}).
- **F1 finished-site promise: your finished site for review within
  5 business days for a one-pager / within 10 business days for a
  website**, once we have everything needed. Each client sees only
  their own deadline via {build_type} and {review_days} (see Fields
  Glossary). This is NOT the free sales preview — the client
  already approved that before paying (see Terminology).
- **Previews are free (Nick's ruling, Dec 13, 2026).** The free
  sales preview is built first at $0 with no card. Nothing is
  charged until the client approves the preview; on approval they
  pay the build fee and start their plan (or pay the build-only
  fee). Requesting changes or walking away before approval costs
  nothing and owes nothing. Site and Terms are being aligned to
  this order (see site-terms-alignment-dec13.md).
- **Annual billing exists.** Lead Catch clients may elect
  annual billing: 10× {monthly_rate}, charged
  at `trial_ends_at` (about day 31 after go-live) for the first
  year, then yearly on that anniversary. The rate is the client's
  locked/grandfathered rate. F9 is the ACTIVE annual renewal
  notice, not dormant.
- **Site files on exit (owner's rule, Dec 16, 2026).** Files unlock
  once the client has paid the build-only price in total. The build
  fee and paid plan months count toward it; free months and setup
  fees don't; an extra page adds its price to both sides. Leaving
  sooner, the client can pay the remaining balance and take the
  files, within 60 days of cancelling; after that we may delete
  them. The domain is always the client's and is never held. No
  template promises unconditional free files (legacy F5-C excepted,
  for the pre-fix promise window only).
---

## A. CLIENT-FACING — CLASS 1 (automatic)

### 1. Welcome (free / preview mode) — `welcomeFree`
Subject: **Your Sunstead account is ready**
> Hi {first},
>
> Thanks for signing up{business_suffix}. Your account is ready.
>
> Right now you're in preview mode. You can look around your dashboard,
> edit your business details, and see exactly what the Lead Catch plan
> includes. Sending change requests unlocks once you start Lead Catch.
>
> Your preview is free. If you like it, you'll see the exact price
> before you pay anything. Nothing is charged until you approve it.
>
> Open your dashboard: https://sunsteadstudio.com/portal/dashboard.html
>
> When your site goes live, your first month of Lead Catch is free. The free
> month starts then, not before. Your plan is month-to-month and
> you can cancel anytime from your dashboard or by replying to this
> email. Your domain and your content always stay yours.
>
> Cancelling stops the next charge, and your site files unlock once
> you've paid the build-only price in total. How it works:
> https://sunsteadstudio.com/cancel/
>
> Questions? Reply to this email or write to hello@sunsteadstudio.com.
>
> — Sunstead Studio
> 26246 Wesley Chapel Blvd, Unit #270, Lutz, FL 33559
> Terms: https://sunsteadstudio.com/terms/
> Privacy: https://sunsteadstudio.com/privacy/
> Cancelling: https://sunsteadstudio.com/cancel/

### 2. Welcome (paid) — `welcomePaid` — LEGACY ONLY
For new clients this template is RETIRED: the build-fee payment fires F1,
and go-live fires F4 (which carries the how-to-request steps and the
free-month line). welcomePaid survives only for activating an
already-live site (e.g. a grandfathered or comped activation).
**Build rule (verified Dec 2): the live webhook still sends welcomePaid
on EVERY paid activation. When the §F triggers are built, welcomePaid
must be suppressed for launch clients — a new launch client never
receives it.**
Subject: **Your plan is active**
> Hi {first},
>
> Your {plan} plan is active. Thanks for trusting us with your website.
>
> Your first request takes about a minute:
> 1. Sign in at https://sunsteadstudio.com/portal/
> 2. Pick a request type (hours, prices, photos, a fix, or something
>    else)
> 3. Fill in the short form, attach a photo if it helps, and send it
>
> You'll get an email when we start on it, when a preview is ready for
> your OK, and again when it's done.
>
> Questions? Reply to this email or write to hello@sunsteadstudio.com.
>
> — Sunstead Studio
> 26246 Wesley Chapel Blvd, Unit #270, Lutz, FL 33559
> Terms: https://sunsteadstudio.com/terms/
> Privacy: https://sunsteadstudio.com/privacy/
> Cancelling: https://sunsteadstudio.com/cancel/

### 3. Request received — `requestConfirmation`
Subject: **Got it: {title}**
> Hi {first},
>
> We received your request and it's in your queue as Submitted.
>
> Request: {title}
> Reference: {id}
>
> You can follow it in your dashboard:
> https://sunsteadstudio.com/portal/dashboard.html
> We'll email you when it moves to In progress, when a preview is ready
> for your OK, and when it's Done.
>
> — Sunstead Studio
> 26246 Wesley Chapel Blvd, Unit #270, Lutz, FL 33559
> Terms: https://sunsteadstudio.com/terms/
> Privacy: https://sunsteadstudio.com/privacy/
> Cancelling: https://sunsteadstudio.com/cancel/

### 4. Request status change — `statusChange`
Subject: **{status}: {title}**
All five status lines, exactly as sent (verified in the live code
Dec 2 — v2 of this pack printed only the Done line; all five are
approved here):
> Hi {first},
>
> About your request "{title}":
> {status_line}
> - Submitted: "It's back in the queue."
> - In progress: "We've started working on it."
> - Preview ready: "Your preview is ready. Open your dashboard to look
>   it over, then approve it or ask for tweaks."
> - Approved: "It's approved, and we're putting it live."
> - Done: "It's done and live on your site."
>
> Open the request: https://sunsteadstudio.com/portal/dashboard.html#/requests/{id}
>
> — Sunstead Studio
> 26246 Wesley Chapel Blvd, Unit #270, Lutz, FL 33559
> Terms: https://sunsteadstudio.com/terms/
> Privacy: https://sunsteadstudio.com/privacy/
> Cancelling: https://sunsteadstudio.com/cancel/

### 5. Sunstead replied to your request — `clientRequestReply`
Subject: **Sunstead replied: {title}**
> Hi {first},
>
> We left a note on your request "{title}":
>
> {quoted_reply_text}
>
> Reply from your dashboard: https://sunsteadstudio.com/portal/dashboard.html#/requests/{id}
>
> — Sunstead Studio
> 26246 Wesley Chapel Blvd, Unit #270, Lutz, FL 33559
> Terms: https://sunsteadstudio.com/terms/
> Privacy: https://sunsteadstudio.com/privacy/
> Cancelling: https://sunsteadstudio.com/cancel/

Note: the SHELL is Class 1. The quoted reply text inside it is written
by a human (or drafted by AI) and follows the Class 2 approval rule for
replies.

### 6. New message from Sunstead — `clientNewMessage`
Subject: **New message from Sunstead**
> Hi {first},
>
> {quoted_message_text}
>
> Reply from your dashboard: https://sunsteadstudio.com/portal/dashboard.html#/messages
>
> — Sunstead Studio
> 26246 Wesley Chapel Blvd, Unit #270, Lutz, FL 33559
> Terms: https://sunsteadstudio.com/terms/
> Privacy: https://sunsteadstudio.com/privacy/
> Cancelling: https://sunsteadstudio.com/cancel/

Same note as #5: shell Class 1, quoted content follows Class 2.

### 7. Files shared — `clientNewFiles`
Subject: **New file from Sunstead: {name}** (or "{n} new files from Sunstead")
> Hi {first},
>
> We added {file_count_phrase} to your Files:
> {file_list}
>
> Open them in your dashboard: https://sunsteadstudio.com/portal/dashboard.html#/files
>
> — Sunstead Studio
> 26246 Wesley Chapel Blvd, Unit #270, Lutz, FL 33559
> Terms: https://sunsteadstudio.com/terms/
> Privacy: https://sunsteadstudio.com/privacy/
> Cancelling: https://sunsteadstudio.com/cancel/

### 8. Portal Management add-on active — `addonActive`
Subject: **Portal Management is active**
> Hi {first},
>
> Thanks. Your Portal Management add-on is active. We'll be in touch
> to start building your client portal, and we'll host and run it for
> you from there.
>
> You can see it on the Billing page of your dashboard:
> https://sunsteadstudio.com/portal/dashboard.html#/billing
>
> — Sunstead Studio
> 26246 Wesley Chapel Blvd, Unit #270, Lutz, FL 33559
> Terms: https://sunsteadstudio.com/terms/
> Privacy: https://sunsteadstudio.com/privacy/
> Cancelling: https://sunsteadstudio.com/cancel/

Note: dormant — the portal product is quoted-only and off the public
page until the restore + RLS tests pass (Dec 2 pricing memo). Template
stays approved for when it sells again.

### 9. Lead alert to the client (their website form) — `formLeadOwner`
Subject: **New quote request from your website{submitter_name}**
> A new request just came in from the quote form on your website.
>
> {submitted_fields}
>
> You can reply to this email to reach the customer directly.
>
> — Sunstead Studio (we keep your website working; this alert is part of it)
> 26246 Wesley Chapel Blvd, Unit #270, Lutz, FL 33559

Already live (form-forward, Dec 2). Runs even during Fleet Pause — it's
a client promise.

SPAM (confirmed Dec 2): spam-flagged submissions are quarantined by
Netlify's filter in its Spam folder and never reach the webhook, so
they're never forwarded and never counted; TEST-SWEEP probes are
excluded by tag; §15.14 counts exclude spam and tests by rule. Honest
limit: the guarantee comes from Netlify's filter in front of the
webhook — form-forward itself has no second spam check, so a spam
submission Netlify's filter misses would forward like a real one.

---

## B. OWNER NOTICES — CLASS 1 (to hello@, internal)

### 10. New portal request — `ownerNewRequest`
Subject: **New request from {business}: {title}** — body: business,
email, type, title, reference, admin link.

### 11. New signup — `ownerNewSignup`
Subject: **New signup: {business}** — body: business, name, email,
phone, domain, account type, admin link.

### 12. Client commented on a request — `ownerRequestComment`
Subject: **{business} commented: {title}** — body quotes the comment;
reply-to is the client.

### 13. Client approved a preview — `ownerPreviewApproved`
Subject: **Approved by {business}: {title}** — body quotes their note
if any; "Put it live, then mark it Done" + admin link.

### 14. Client requested tweaks — `ownerPreviewTweaks`
Subject: **Tweaks requested by {business}: {title}** — body quotes the
note.

### 15. New message from a client — `ownerNewMessage`
Subject: **New message from {business}** — body quotes the message;
reply-to is the client.

### 16. Unmatched Stripe payment — `ownerPaymentUnmatched`
Subject: **Payment needs matching to an account** — body: mode,
amount, email, admin link.

### 17. Owner snapshot (on demand) — `ownerSnapshot`
Subject: **Sunstead snapshot — {day}** — body: key numbers + "Needs
attention" list + admin link.

### 18. Form-forward copy to hello@ — `formLeadCopy`
Subject: **Form forward copy: {business} ({form})** — body: the full
submission, marked forwarded or NOT forwarded (no owner configured).

### 19. Form health probe — `formLeadCopy` (test variant)
Subject: **[TEST-SWEEP] Form probe — {business}** — body: probe fields;
explicitly NOT sent to the owner. The Sweep verifies arrival within the
hour.

---

## C. NEW TEMPLATE — NEEDS YOUR APPROVAL (the missing V10)

### 20. Trial-ending reminder — sends ~3 days before the first monthly charge
**Every date in this email comes from one field — the client's
trial_ends_at (set at go-live), shown as {trial_end_date}. The
refund window (cancel before trial_ends_at) and the first monthly
charge (at trial_ends_at) read from that same timestamp, so the
subject and body can never disagree with the actual charge or
with the refund deadline.**
Subject: **Your free month ends {trial_end_date}. First monthly charge the same day**
> Hi {first},
>
> Your free first month ends on {trial_end_date}. Starting that
> day, your plan bills {monthly_rate}/mo to the card on file, that's
> the first monthly charge. Nothing about your site or your plan
> changes.
>
> If you'd rather cancel before it, you can do that from your dashboard
> or by replying to this email. Your domain and your content stay yours
> either way.
>
> — Sunstead Studio
> 26246 Wesley Chapel Blvd, Unit #270, Lutz, FL 33559
> Terms: https://sunsteadstudio.com/terms/
> Privacy: https://sunsteadstudio.com/privacy/
> Cancelling: https://sunsteadstudio.com/cancel/

Transactional only, no selling — per the policy's CAN-SPAM guardrail.
Building it (the send trigger off profiles.trial_ends_at) is a small
job that runs AFTER you approve this text; it is a hard gate before the
first trial signup.

STRIPE CHECK (Dec 2): Stripe has a native version — a Dashboard setting
("Send a reminder email 7 days before a free trial ends," Settings >
Billing > Subscriptions and emails). Pick ONE sender, not both:
Codsworth's recommendation is OUR template, fired off Stripe's
customer.subscription.trial_will_end webhook (3 days before) — our
wording, our cancel-by-reply path — with Stripe's native email left
OFF. (If the trial is NOT implemented as a Stripe subscription trial,
our template fires off profiles.trial_ends_at as drafted.)

---

## D. AMENDMENTS — STATUS

1. **welcomeFree:** APPLIED in §A #1 above (subject "Your Sunstead
   account is ready"; one plain line that the preview is free and
   nothing is charged until approval, with the exact price shown
   before payment; free month starts when the site goes live).
2. **welcomePaid free-month line:** SUPERSEDED. The charge wording
   lives in F4 as {first_charge_line}, in plain language with the
   exact date: "Your first month is free. Your first charge of
   {monthly_rate} is on {trial_end_date}, and we'll email you a few
   days before. Month-to-month, cancel anytime." {trial_end_date}
   is the date of trial_ends_at, set when the site goes live. No
   "day 31" or "go-live" jargon in the F4 body.
3. **Terms + price line** (site pass, Claude's coding list — public
   list-price copy, not a client template): "$950 to build a
   one-pager, $1,950 to build a website with a plan. First month
   free on Lead Catch — cancel before your trial end date
   for a build-fee refund; your first monthly charge lands on that
   same date, about day 31 after your site goes live, and we email
   you the exact date." Front Desk: "no free month; billing starts
   when phone service goes live."

---

## F. NEW CLASS 1 TRIGGERS (Claude list, Dec 2 — drafted by Codsworth)

Rules applied to every draft below: template + data fields only; rates
come from the client's locked rate ({monthly_rate}), never hardcoded;
no promotional content; a referral ask is Class 2 and never appears
inside a transactional email. Each trigger also needs a small code hook
(webhook event, 48-hour timer, or monitor event) — those build AFTER
you approve the texts. The 48-hour timers can ride the Sweep.

### NOW — build before the first paying client (F1–F6)

#### F1. Build fee paid → what we need from you
Trigger: build-fee checkout completes (client approved, then paid
the build fee). F1 promises a finished site for review.
Subject: **You're in. Here's what we need to build your site**
> Hi {first},
>
> Your build-fee payment is in. Thank you. Stripe emails your receipt
> separately. We need a few things from you to build your site:
>
> - Your logo, if you have one
> - Photos of your work. Send us job photos by reply or through your
>   dashboard
> - Your services list and the areas you serve
> - Your domain: [if we register it: "we'll register {desired_domain}
>   for you, registered in your name"] / [if they own one: "you
>   already own {domain}. When your site is ready, we'll send you one
>   simple step to connect it"]
>
> Send what you have; it doesn't need to be perfect. Once we have it
> all, your finished {build_type} site is ready for your review
> within {review_days} business days, and we'll email you the
> moment it's ready to look at.
>
> {free_month_line}
>
> Cancelling stops the next charge, and your site files unlock once
> you've paid the build-only price in total. How it works:
> https://sunsteadstudio.com/cancel/
>
> Your dashboard: https://sunsteadstudio.com/portal/dashboard.html
>
> — Sunstead Studio
> 26246 Wesley Chapel Blvd, Unit #270, Lutz, FL 33559
> Terms: https://sunsteadstudio.com/terms/
> Privacy: https://sunsteadstudio.com/privacy/
> Cancelling: https://sunsteadstudio.com/cancel/

#### F2. Missing-info reminder (48h after F1, if items are still missing)
Subject: **Still need a couple of things for your site**
> Hi {first},
>
> We're still missing:
>
> {missing_items}
>
> The clock on your finished site for review starts once we have
> these, so send whatever
> you've got, it doesn't need to be perfect, and we'll work with it.
> Reply to this email or add them in your dashboard:
> https://sunsteadstudio.com/portal/dashboard.html
>
> — Sunstead Studio
> 26246 Wesley Chapel Blvd, Unit #270, Lutz, FL 33559
> Terms: https://sunsteadstudio.com/terms/
> Privacy: https://sunsteadstudio.com/privacy/
> Cancelling: https://sunsteadstudio.com/cancel/

#### F3. Domain action needed (client owns their domain) + 48h reminder
Trigger: the site is APPROVED and ready (not launch start — so "your
site is built" is true when this sends), AND the DNS snapshot gate has
passed: the client's existing records (especially MX/email) are
captured and replicated in our zone BEFORE this email goes out. No
nameserver/transfer email until then — moving a domain without its
email records copied would break the client's email. (The snapshot
tooling is a build item before the first BYO-domain client.)
Subject: **One step for your domain, {domain}**
> Hi {first},
>
> Your site is built on our side. To connect your domain, there's one
> step only you can do. It takes about five minutes:
>
> {domain_step}
>
> Step-by-step guide: {guide_link}
>
> We check on our side automatically, so there's nothing to confirm.
> If you get stuck, reply and we'll walk you through it.
>
> — Sunstead Studio
> 26246 Wesley Chapel Blvd, Unit #270, Lutz, FL 33559
> Terms: https://sunsteadstudio.com/terms/
> Privacy: https://sunsteadstudio.com/privacy/
> Cancelling: https://sunsteadstudio.com/cancel/

48h reminder variant — subject: **Your domain step is the only thing left**
> Hi {first},
>
> Your site is ready on our side, and the domain step
> from our last email is the only thing between it and going live. The
> guide is here: {guide_link}. Reply if anything's unclear and we'll
> help.
>
> — Sunstead Studio
> 26246 Wesley Chapel Blvd, Unit #270, Lutz, FL 33559
> Terms: https://sunsteadstudio.com/terms/
> Privacy: https://sunsteadstudio.com/privacy/
> Cancelling: https://sunsteadstudio.com/cancel/

#### F4. Site live (distinct from the request status emails)
Trigger: the site goes live on the client's domain.
Subject: **{business} is live: {site_address}**
> Hi {first},
>
> Congrats. Your website is live: {site_address}
>
> What happens now:
> - We keep an eye on it. If it goes down or something breaks, we fix
>   it and you'll hear about it from us.
> - Quote requests from your site are forwarded to your email as
>   they come in, as an alert you can reply to directly.
> - Each month you'll get a short report of how many quote requests
>   your site brought in.
>
> {first_charge_line}
>
> Need a change? It takes about a minute:
> 1. Sign in at https://sunsteadstudio.com/portal/
> 2. Pick a request type (hours, prices, photos, a fix, or something
>    else)
> 3. Fill in the short form, attach a photo if it helps, and send it
>
> You'll get an email when we start on it, when a preview is ready for
> your OK, and again when it's done.
>
> Your domain and content are always yours.
>
> — Sunstead Studio
> 26246 Wesley Chapel Blvd, Unit #270, Lutz, FL 33559
> Terms: https://sunsteadstudio.com/terms/
> Privacy: https://sunsteadstudio.com/privacy/
> Cancelling: https://sunsteadstudio.com/cancel/

#### F5-A. Cancellation confirmed — standard (outside the window, paid period running)
Trigger: a cancellation is processed outside the 30-day refund window
(the conversation itself is Class 2 — this template only confirms the
facts afterward, per the fact-notice rule in the header).
Subject: **Your Sunstead plan is cancelled. What happens next**
> Hi {first},
>
> Confirming your plan is cancelled. Here is what happens next:
>
> - Your site stays live until {end_date} (the end of your paid
>   period). After {end_date} the site goes offline unless you've
>   moved it.
> - {files_line}
> - {domain_line}
> - {balance_line}
>
> If anything above looks wrong, reply to this email.
>
> — Sunstead Studio
> 26246 Wesley Chapel Blvd, Unit #270, Lutz, FL 33559
> Terms: https://sunsteadstudio.com/terms/
> Privacy: https://sunsteadstudio.com/privacy/
> Cancelling: https://sunsteadstudio.com/cancel/

#### F5-B. Cancellation confirmed — inside the 30-day window (includes every free-month cancel)
Trigger: cancellation inside the refund window (Lead Catch:
before trial_ends_at; Front Desk: within 30 days of go-live for
the build fee). Money facts differ by plan — Front Desk bills
from go-live with no free month — so the charge sentence is the
conditional field {charge_status_line}, never a fixed claim.
Subject: **Your Sunstead plan is cancelled. Your refund is on its way**
> Hi {first},
>
> Your {refund_amount} build fee was refunded on {refund_date}. Since
> you cancelled in your first 30 days, {charge_status_line}
>
> {files_line}
>
> {domain_line}
>
> If anything above looks wrong, reply to this email.
>
> — Sunstead Studio
> 26246 Wesley Chapel Blvd, Unit #270, Lutz, FL 33559
> Terms: https://sunsteadstudio.com/terms/
> Privacy: https://sunsteadstudio.com/privacy/
> Cancelling: https://sunsteadstudio.com/cancel/

#### F5-C. Cancellation confirmed — inside the window, LEGACY PROMISE (files ARE sent)
Applies ONLY to a client who signed up while the pre-fix site copy
("cancel within 30 days… and you keep your site files") was live —
Dec 2, 2026, ~12:07 PM ET until the fix deploy. They signed up on that
promise, so they get what it said (Nick's ruling, Dec 2). As of the
ruling, NO client had signed up in that window (Carlo predates it) —
the version exists so the promise is honored if one surfaces.
Subject: **Your Sunstead plan is cancelled. Your refund and files**
> Hi {first},
>
> Confirming your plan is cancelled. Here is what happens next:
>
> - Your {refund_amount} build-fee refund was issued on {refund_date}.
> - {charge_status_line}
> - We'll send you your complete site files within 7 days. The offer
>   you signed up under promised them, so they're yours.
> - {domain_line}
>
> If anything above looks wrong, reply to this email.
>
> — Sunstead Studio
> 26246 Wesley Chapel Blvd, Unit #270, Lutz, FL 33559
> Terms: https://sunsteadstudio.com/terms/
> Privacy: https://sunsteadstudio.com/privacy/
> Cancelling: https://sunsteadstudio.com/cancel/

#### F5-D. Cancellation confirmed — before go-live
Subject: **Your Sunstead plan is cancelled. Nothing further owed**
> Hi {first},
>
> Confirming your plan is cancelled before your site went live, so
> there's no site to take down and no free month was used.
> {refund_line}{no_refund_line}
> {domain_line}
>
> If anything above looks wrong, reply to this email.
>
> — Sunstead Studio
> 26246 Wesley Chapel Blvd, Unit #270, Lutz, FL 33559
> Terms: https://sunsteadstudio.com/terms/
> Privacy: https://sunsteadstudio.com/privacy/
> Cancelling: https://sunsteadstudio.com/cancel/

#### F6. "We fixed something" (monitoring catch) — MOVED INTO THE NOW BATCH
Trigger: the site-health monitor finds a problem and it's resolved.
BATCHING RULE: fixes queue and go out at most ONE email per week per
client, so a run of minor fixes isn't spam. One email may cover
several fixes — {issue_list} carries one line per fix, and the
wording below works for one fix or many.
Subject: **We caught and fixed a problem on your site**
> Hi {first},
>
> Our regular checks caught the following on your site, and it's
> all fixed. No action needed from you:
>
> {issue_list}
>
> — Sunstead Studio
> 26246 Wesley Chapel Blvd, Unit #270, Lutz, FL 33559
> Terms: https://sunsteadstudio.com/terms/
> Privacy: https://sunsteadstudio.com/privacy/
> Cancelling: https://sunsteadstudio.com/cancel/

### NEXT — build after the NOW set

#### F7. Change preview awaiting your OK (48h reminder)
Subject: **Your preview is waiting: {request_title}**
> Hi {first},
>
> The preview for "{request_title}" has been ready since {date}. It's
> waiting on your OK before it goes live. Take a look in your
> dashboard, then approve it or tell us what to tweak:
> https://sunsteadstudio.com/portal/dashboard.html
>
> — Sunstead Studio
> 26246 Wesley Chapel Blvd, Unit #270, Lutz, FL 33559
> Terms: https://sunsteadstudio.com/terms/
> Privacy: https://sunsteadstudio.com/privacy/
> Cancelling: https://sunsteadstudio.com/cancel/

#### F8. Domain renewal notice (Sunstead-managed domains)
Subject: **{domain} renews on {date}**
> Hi {first},
>
> Your domain {domain} renews on {renewal_date}. It's covered while
> your plan is active, so there's nothing to pay and nothing to do.
> This is just so it's never a surprise. The domain stays registered
> in your name.
>
> — Sunstead Studio
> 26246 Wesley Chapel Blvd, Unit #270, Lutz, FL 33559
> Terms: https://sunsteadstudio.com/terms/
> Privacy: https://sunsteadstudio.com/privacy/
> Cancelling: https://sunsteadstudio.com/cancel/

#### F9. Annual renewal notice — ACTIVE
Trigger: ~30 days before the yearly charge. Annual billing is live: 10× {monthly_rate} at the client's locked rate, first annual charge at trial_ends_at for Lead Catch annual elections, renewing yearly on that anniversary. FLORIDA CHECK (Dec 2):
Fla. Stat. §501.165 requires notice no less than 30 and no more than
60 days before the cancellation deadline for service contracts with a
term of 12+ months that auto-renew — so ~30 days sits inside the legal
window. (The statute speaks to consumers/individuals; Sunstead's
clients are businesses, but we follow the standard anyway. Not legal
advice — the attorney pass stays parked until revenue.)
Subject: **Your Sunstead year renews on {date}**
> Hi {first},
>
> Your annual plan renews on {renewal_date} at {annual_amount} for the
> next year. That's 10× your locked rate of
> {monthly_rate}/mo, same as your first year. If you'd like to switch to monthly or cancel before then,
> you can do it from your dashboard or by replying to this email.
>
> — Sunstead Studio
> 26246 Wesley Chapel Blvd, Unit #270, Lutz, FL 33559
> Terms: https://sunsteadstudio.com/terms/
> Privacy: https://sunsteadstudio.com/privacy/
> Cancelling: https://sunsteadstudio.com/cancel/

### INTERNAL — to hello@ / the digest (never to clients)

#### F10. Onboarding stalled
Subject (digest line): **Onboarding stalled: {business}**
> {business} signed up {date} and has been stuck at {stage} for {days_stalled}
> days. Missing: {missing_items}. Nudge ladder: day 3 / 7 / 14 touches,
> then Nick decides.

#### F11. No leads in 60 days
Subject (digest line): **No leads in 60 days: {business}**
> {business} has had no quote requests in 60 days. Last lead: {last_lead_date}. Form probe status: {form_probe_status}. Flagged for the
> monthly report, reported honestly, with what we're changing.

#### F12. Cancellation reply — URGENT
Subject (Now-tier): **URGENT — cancellation reply from {business}**
> {business} replied about cancelling. Nothing auto-replies to this.
> It's with Nick now. (Class 2: price/refund/cancellation
> conversations are always Nick's.)

---

## G. BUILD-ONLY CLIENTS — design and files only, no plan (Class 1)

For clients who bought a build-only site (public list prices,
pre-signup marketing copy: one-pager $1,950, website $3,350).
Same free-preview order: preview free, nothing charged until
approval. No plan means no hosting, no updates, no lead alerts,
and no phone answering are included — stated plainly in every
template. Files are the client's on delivery.

#### B1. Build-only welcome / order confirmation
Trigger: client approves the free sales preview and pays the
build-only fee.
Subject: **Your build-only site is confirmed. What happens next**
> Hi {first},
>
> Thanks for approving your preview. Your build-only {build_type}
> is confirmed at {build_only_fee}, paid in full.
>
> What happens next: we finish your site and send you the
> finished site for review within {review_days} business days
> once we have everything we need from you. Two revision rounds
> are included.
>
> What's included: the design and the complete site files,
> delivered to you. What's not included: hosting, updates, lead
> alerts, and phone answering, those come with a monthly plan,
> which you haven't bought. Your domain and content are yours.
>
> — Sunstead Studio
> 26246 Wesley Chapel Blvd, Unit #270, Lutz, FL 33559
> Terms: https://sunsteadstudio.com/terms/
> Privacy: https://sunsteadstudio.com/privacy/
> Cancelling: https://sunsteadstudio.com/cancel/

#### B2. Build-only finished site for review + files delivery
Trigger: finished site ready for client review.
Subject: **Your finished site is ready for review**
> Hi {first},
>
> Your finished {build_type} site is ready for your review:
> {review_link}
>
> Take a look and reply with any changes. Two revision rounds
> are included. When you approve the final version, your
> complete site files are delivered here: {files_delivery_link}
>
> Reminder: this is a design-and-files build. Hosting, updates,
> lead alerts, and phone answering aren't included without a
> monthly plan.
>
> — Sunstead Studio
> 26246 Wesley Chapel Blvd, Unit #270, Lutz, FL 33559
> Terms: https://sunsteadstudio.com/terms/
> Privacy: https://sunsteadstudio.com/privacy/
> Cancelling: https://sunsteadstudio.com/cancel/

#### B3. Build-only completion / closeout
Trigger: final approval and files delivered.
Subject: **Your site files are yours. Build complete**
> Hi {first},
>
> Your build is complete and your complete site files are
> delivered: {files_delivery_link}
>
> Included in what you bought: the design and files for your
> {build_type}, two revision rounds, and your domain registered
> in your name. Not included: hosting, updates, lead alerts, or
> phone answering.
>
> If you'd like us to host it, keep it updated, and forward
> quote requests to your email as they come in, a monthly plan
> can be added. Reply and we'll set it up. No pressure either
> way; the files are yours regardless.
>
> — Sunstead Studio
> 26246 Wesley Chapel Blvd, Unit #270, Lutz, FL 33559
> Terms: https://sunsteadstudio.com/terms/
> Privacy: https://sunsteadstudio.com/privacy/
> Cancelling: https://sunsteadstudio.com/cancel/


---

## H. LEGAL AND BILLING NOTICES — NEW IN V3.8, NEED YOUR APPROVAL (Class 1 fact notices)

Both only state facts about something the Terms already say. Neither
opens a conversation about price, a refund or cancelling.

### H1. Plan services paused (invoice unpaid 14 days) — `servicesPaused`
Trigger: the daily billing run finds an invoice still unpaid 14 days
after Stripe first reported it failed. Sent once per invoice. Never
sent to a complimentary account (it has no invoices).
Subject: **Your plan services are paused until your invoice is paid**
> Hi {first},
>
> Your invoice of {amount} from {invoice_date} is still unpaid after
> 14 days, so your plan services are paused as of today. Your website
> stays online and your form alerts keep coming to your email.
>
> Paused until the invoice is paid: {paused_list}.
>
> To pay it, open Plan & billing in your dashboard:
> https://sunsteadstudio.com/portal/dashboard.html
> Services come back on once the payment goes through.
>
> If the invoice is still unpaid on {cancel_date}, 30 days after it
> first failed, your plan may be cancelled.
>
> If anything above looks wrong, reply to this email.
>
> — Sunstead Studio
> 26246 Wesley Chapel Blvd, Unit #270, Lutz, FL 33559
> Terms: https://sunsteadstudio.com/terms/
> Privacy: https://sunsteadstudio.com/privacy/
> Cancelling: https://sunsteadstudio.com/cancel/

### H2. Terms change notice (30 days before new terms apply) — `legalNotice`
Trigger: none by itself. Owner view → Legal → "Send the notice",
one confirmed press, sends it once to every active client and logs
who was sent which notice. **DRAFT: not sent to anyone until you
approve this text and press Send.**
Subject: **Our terms are changing on {effective_date}**
> Hi {first},
>
> We rewrote our Terms, Privacy Policy and cancellation page in plain
> language. They apply to your account from {effective_date}, 30 days
> from today. Until then your current terms stay in force.
>
> What changed:
>
> - Site files. They now unlock once you've paid the build-only price
>   in total (your build fee plus paid plan months), and you have 60
>   days after cancelling to pay any balance and take them. This
>   replaces the old rule tied to one month of your plan fee.
> - Cancelling. You can cancel in your account in two taps, or by
>   email. Your site stays up to the end of the period you paid for,
>   then goes offline. Your domain stays yours.
> - Unpaid invoices. After 14 days unpaid, plan services pause while
>   your site and form alerts stay on. After 30 days the plan may be
>   cancelled.
> - Yearly billing. A paid year runs to its end, and unused months
>   are not refunded.
> - Plan names. Core is now called Lead Catch. The service is the
>   same.
> - Privacy. The policy now lists every provider we use and how long
>   we keep each kind of record.
>
> {comp_line}
>
> Read the new versions:
> https://sunsteadstudio.com/terms/
> https://sunsteadstudio.com/privacy/
> https://sunsteadstudio.com/cancel/
> The version you agreed to stays at
> https://sunsteadstudio.com/terms/2026-12-13/
>
> The next time you sign in, your account asks you to accept the new
> terms. If you don't want to continue under them, you can cancel
> before {effective_date}: https://sunsteadstudio.com/cancel/
>
> Questions? Reply to this email.
>
> — Sunstead Studio
> 26246 Wesley Chapel Blvd, Unit #270, Lutz, FL 33559
> Terms: https://sunsteadstudio.com/terms/
> Privacy: https://sunsteadstudio.com/privacy/
> Cancelling: https://sunsteadstudio.com/cancel/


---

## E. NOT TEMPLATES — STRIPE'S OWN EMAIL
Receipts and failed-payment emails are Stripe's, per the policy. In
your Stripe session, confirm: customer emails ON for receipts and
failed payments (Stripe's Smart Retries / revenue recovery does the
dunning), and Stripe's native trial-ending email OFF (ours, #20, is
the sender). No portal template needed.

---

---

## V3.8 FIELDS (added to the glossary below)

- {amount}, {invoice_date} (H1) — the unpaid invoice's amount and the
  date Stripe first reported it failed, from the account's payment
  record. Missing either: held and flagged, never sent.
- {cancel_date} (H1) — {invoice_date} plus 30 days.
- {paused_list} (H1) — exactly one of:
  - Lead Catch: "small updates and your monthly report"
  - Front Desk: "small updates, your monthly report and call answering"
- {effective_date} (H2) — the day the notice is sent plus 30 days.
- {comp_line} (H2) — exactly one of:
  - complimentary account: "Your account is complimentary, so nothing
    here changes what you pay: nothing is billed to you."
  - any other account: "Your plan and your price stay the same."

---

## FIELDS GLOSSARY — every field in this pack, defined

No field may be sent undefined. If a value is missing, the send is
held and flagged, never sent with a blank or a guess.

- {first} — client's first name.
- {business} — client's business name.
- {business_suffix} — either " for {business}" or empty string.
- {plan} — exactly one of: Lead Catch, Front Desk.
- {monthly_rate} — client's locked monthly rate with dollar sign,
  filled from the client's record. Never hardcoded in template
  text, so a grandfathered or locked rate always displays
  correctly.
- {setup_fee} — client's one-time setup fee with dollar sign
  (Front Desk), filled from the client's record, never hardcoded.
- {build_type} — exactly one of: one-pager, website.
- {review_days} — 5 if {build_type} is one-pager; 10 if website.
  The client sees only their own deadline for their finished site
  for review.
- {title} — change-request title as submitted.
- {id} — change-request reference ID.
- {status} — exactly one of: Submitted, In progress, Preview ready,
  Approved, Done.
- {status_line} — the matching line from the five printed in §A #4,
  verbatim.
- {quoted_reply_text} / {quoted_message_text} — human-approved reply
  or message text (Class 2 content inside a Class 1 shell).
- {name} — shared file name. {n} — count of shared files.
  {file_count_phrase} — "a file" or "{n} files".
  {file_list} — one "- filename" line per shared file.
- {submitter_name} — name from the client's website form, prefixed
  with " — " when present, empty string when absent.
- {submitted_fields} — every submitted form field, one
  "Label: value" line each, in form order.
- {business} / {form} (§B #18) — business name / form name.
- {day} — date of the owner snapshot.
- {date} — context date named in the template (change-request
  preview-ready date in F7, renewal date in F8/F9 subject lines).
- {trial_end_date} — the calendar date of the client's
  trial_ends_at timestamp, set at go-live (Lead Catch only;
  Front Desk has no trial). It is BOTH the refund deadline (cancel
  before trial_ends_at) and the first monthly charge date (at
  trial_ends_at). "Day 31" in customer copy is only the
  plain-language approximation of this exact date.
- {desired_domain} — domain the client asked Sunstead to register.
- {domain} — client's domain.
- {missing_items} — one missing onboarding item per line.
- {domain_step} — exactly one of, matching how the domain is held:
  - Client-owned (registered in the client's own account):
    "Point your domain's nameservers to the values in the guide —
    the domain stays registered in your account; nothing transfers."
  - Sunstead-registered (registered by Sunstead in the client's
    name): "Approve the transfer in the email from the registrar —
    it moves {domain} into your own account, registered in your
    name."
  - Transferred-in (client transferred the domain into Sunstead's
    management): "Approve the transfer-back in the email from the
    registrar — it returns {domain} to an account you control,
    registered in your name."
  The step-by-step detail comes from the matching registrar guide
  via {guide_link}.
- {guide_link} — URL of the matching registrar guide.
- {site_address} — live site URL.
- {free_month_line} (F1 only) — exactly one of, matching {plan}:
  - Lead Catch: "One less thing to count: your free month
    doesn't start until your site is live, so none of this waiting
    uses it up."
  - Front Desk: "Front Desk has no free month. Billing starts when
    your phone service goes live, and we'll confirm that date with
    you."
- {first_charge_line} (F4 only) — exactly one of, matching {plan}
  and billing election:
  - Lead Catch monthly: "Your first month is free. Your first
    charge of {monthly_rate} is on {trial_end_date}, and we'll
    email you a few days before. Month-to-month, cancel anytime."
  - Lead Catch annual: "Your first month is free. Your first
    annual charge of {annual_amount} is on {trial_end_date}, and
    we'll email you a few days before. It renews yearly, and you
    can cancel anytime before renewal."
  - Front Desk: "Front Desk has no free month. You're billed
    {monthly_rate}/mo from when your phone service went live, and
    your {setup_fee} setup fee is paid. Your next charge is on
    {next_charge_date}. Month-to-month, cancel anytime."
- {next_charge_date} — date of the client's next scheduled charge
  (Front Desk F4 wording; from the billing record).
- {end_date} — end of the client's paid period.
- {refund_amount} — build-fee refund amount with dollar sign.
- {refund_date} — date the refund was issued.
- {refund_line} (F5-D only) — either "Your {refund_amount} build-fee
  refund was issued on {refund_date}." as decided in the Class 2
  cancellation conversation, or empty string. Exactly one of
  {refund_line} / {no_refund_line} is non-empty — the client always
  gets a sentence about their money.
- {no_refund_line} (F5-D only, when {refund_line} is empty) —
  exactly: "Your {build_fee_amount} build fee was paid on
  {build_fee_date}. Under the terms you agreed to, it isn't
  refunded in this case, and nothing further is owed by either
  side."
- {build_fee_amount} / {build_fee_date} — build fee paid, with
  dollar sign / date it was paid.
- {charge_status_line} (F5-B/F5-C only) — exactly one of, matching
  {plan}. In F5-B it follows "Since you cancelled in your first
  30 days," so each value is written to complete that sentence. In
  F5-C it stands as its own bullet, so the same facts are stated
  as a full sentence there; the build uses the F5-C wording below
  for that template only:
  - Lead Catch in F5-B: "your site comes down today. No
    monthly charge has landed yet, so there is no paid period to
    run out."
  - Front Desk in F5-B: "your phone service and site run until
    {end_date}, the end of your current paid period, then come
    down. Front Desk has no free month, so the charges already
    paid stand as paid, and the {setup_fee} setup fee is
    non-refundable once your line was provisioned."
  - Lead Catch in F5-C: "No monthly charge has landed yet, so
    there is no paid period to run out. Your site comes down
    today."
  - Front Desk in F5-C: "Front Desk has no free month. Charges
    already paid stand as paid, and the {setup_fee} setup fee is
    non-refundable once your line was provisioned. Your phone
    service and site run until {end_date}, then come down."
- {domain_line} — exactly one of, matching how the domain is held
  (the same three cases as {domain_step}; never claim a domain
  "stays where it is" unless the client holds it):
  - Sunstead-registered: "Your domain {domain} is yours: we'll
    transfer it to you free and send the simple steps when you
    tell us where it's going."
  - Client-owned: "Your domain {domain} is registered in your own
    account, so there's nothing to transfer — it stays exactly
    where it is."
  - Transferred-in to Sunstead management: "Your domain {domain}
    was transferred into our management, so we'll transfer it back
    free to a registrar account you control and send the simple
    steps when you tell us where it's going. It stays registered
    in your name throughout."
  - F5-D, registered but never live: "Your domain {domain} is
    registered in your name; we'll send the simple steps to move it
    wherever you like."
  - No domain involved: empty string.
- {balance_line} (F5-A only) — exactly one of:
  - Invoice unpaid: "One invoice is still open: {amount} from
    {invoice_date}. That's the only amount outstanding."
  - Otherwise: "Nothing else is owed and there are no further
    charges."
- {amount} / {invoice_date} — open invoice amount / its date.
- {files_line} (F5-A/F5-B only) — exactly one of, matching where
  the client's payments stand against the build-only price:
  - Paid in full (build fee plus paid plan months have reached the
    build-only price): "Your complete site files are unlocked —
    we'll send them within 7 days of your reply telling us where
    to send them. Reply within 60 days of cancelling (by
    {files_offer_expiry_date}); after that date we may delete
    them."
  - A balance remains: "Your site files unlock once you've paid
    the build-only price in total. Your remaining balance is
    {files_balance}. Pay it within 60 days of cancelling (by
    {files_offer_expiry_date}) and the files are yours; after
    that date we may delete them. Your domain stays yours either
    way."
- {files_balance} — the build-only price for the client's build
  (an extra page adds its price) minus the build fee kept and the
  plan charges paid, with dollar sign. Free months and setup fees
  never count. Computed from the record and the catalog, never
  typed.
- {files_offer_expiry_date} — 60 days after the cancellation date.
- {build_only_fee} — client's build-only fee with dollar sign,
  from their record, never hardcoded in template bodies.
- {files_delivery_link} — download link for delivered site files (B2/B3).
- {review_link} — link to the finished site for review (B2).
- {issue_list} (F6 only) — one line per fix, format exactly
  "- {plain-words issue}: found {date_found}, fixed {date_fixed}".
  Plain-words issue examples: "your site was unreachable", "a
  broken link on your contact page", "an expired security
  certificate". One line for one fix; several lines when the
  weekly batch covers several fixes.
- {date_found} / {date_fixed} — monitor found / fix confirmed
  dates, used inside each {issue_list} line.
- {request_title} — change-request title (F7).
- {renewal_date} — domain or annual-plan renewal date.
- {annual_amount} — annual charge amount with dollar sign; always 10× the client's locked {monthly_rate}, computed from the record, never typed.
- {stage} / {days_stalled} — onboarding stage / days stuck (F10).
- {last_lead_date} — date of last quote request, or "none yet" (F11).
- {form_probe_status} — exactly one of: ok, failed (F11).

---

## TERMINOLOGY — four different things, four different names

"Preview" alone is banned in client copy. Use exactly these terms:

- **Dashboard preview mode** — the free look-around state of the
  portal before a plan starts (welcomeFree). Not a website.
- **Free sales preview** — the pre-payment mockup a prospect
  approves before paying the build fee. Ends at approval; F1
  never promises another one.
- **Finished site for review** — the built site F1 promises after
  the build fee is paid, ready within {review_days} business days
  once everything is received.
- **Change-request preview** — a requested change staged for the
  client's OK before it goes live (§A #2–#4, F7: "preview ready"
  status). Always qualified as a change/request preview in copy
  where confusion is possible.

---

## BUILD NOTES FOR CLAUDE (not client text — build after approval)

1. **trial_ends_at is the single source of truth.** Set it once at
   go-live (Lead Catch). Refund eligibility = cancel before
   trial_ends_at; first monthly charge = at trial_ends_at; #20 and
   F4 display {trial_end_date} from it. Code reads both from that
   timestamp and never does independent day math — "day 31" is
   customer-facing approximation only, never a computed deadline.
   In Phase 1 Stripe wiring, set the trial so Stripe's trial_end
   equals trial_ends_at (create the subscription at go-live or
   extend its trial then; never a trial started at build-fee
   checkout). profiles.trial_ends_at mirrors Stripe's trial_end.
   Front Desk has no trial: billing anchors to the phone-service
   go-live date, stated separately.
2. **Dashboard cancel button is a verification gate.** welcomeFree
   and #20 (and F9) say clients can cancel "from your dashboard."
   Verify the dashboard actually has a working cancel button in the
   finish run BEFORE these templates send. If it does not exist,
   build it, or the wording changes to email-to-cancel and this pack
   re-opens for that line. Do not assume it exists.
3. **Weekly spam-folder check is a Fleet pod task.** F4 says quote
   requests are forwarded as they come in, but a real lead wrongly
   flagged by Netlify's spam filter never reaches the webhook. A client site/data pod
   must check each client form's spam folder weekly, rescue real
   leads, and alert on anything found. Until that pod runs, the
   honest limit in §A #9 stands.
4. welcomePaid suppression for launch clients (see §A #2) ships with
   the F1/F4 triggers.
5. F6's hook reads the existing site-health monitor — Carlo's site is
   already on it.
6. The F3 DNS snapshot tooling must exist before the first
   BYO-domain client.
7. The monthly report (F4's promise — how many quote requests the
   site brought in, a lead count, never revenue) is manual until
   ~10 sends, then graduates to Class 1 with its own template
   approval.
8. Public-copy alignment: finished-site-for-review promise
   everywhere = 5 business days one-pager / 10 business days
   website once everything is received. Site FAQ, F1, and any
   sales copy use that one framing and the Terminology names
   above; approval and the BYO-domain step sit between the free
   sales preview and live and are not promised a date.
9. Every client email footer: Sunstead Studio, 26246 Wesley Chapel
   Blvd, Unit #270, Lutz, FL 33559. No personal name. No texting/SMS
   promises anywhere — every plan is email only. Lead language is catch-not-produce: Sunstead catches
   and forwards quote requests; it never claims to generate leads.
10. #20 sender: our template off Stripe's
    customer.subscription.trial_will_end webhook (3 days before
    trial_ends_at), Stripe's native trial-ending email OFF. One sender,
    not both.

---

## APPENDIX — SUBSCRIBER DEFINITION (carried from v3.2; governs counting, not a template)

The ladder counts PAYING subscribers only — at least one
monthly/annual charge cleared. Report three numbers: trials (build
fee paid, inside the free month), paying subscribers, retained
subscribers (active after the second charge). Build fees never count
as monthly revenue; in-window refunds never count; comped clients
never count. A rung is reached only after paying subscribers hold
at/above it for 30 straight days.

---

## V3.8 CHANGELOG (Dec 17, 2026, the legal rebuild)

The Terms, Privacy Policy and cancellation page were rebuilt. Every
changed or added text, old then new. Nothing else in the pack changed.

1. **Footer, every account email** (all templates except #9, the lead
   alert, whose footer is unchanged because the business owner replies
   to it and forwards it to customers). After the address line, three
   new lines: "Terms: https://sunsteadstudio.com/terms/", "Privacy:
   https://sunsteadstudio.com/privacy/", "Cancelling:
   https://sunsteadstudio.com/cancel/".
2. **#1 Welcome and F1.** One new paragraph: "Cancelling stops the
   next charge, and your site files unlock once you've paid the
   build-only price in total. How it works:
   https://sunsteadstudio.com/cancel/"
3. **New H1, plan services paused** (§H). Needs your approval.
4. **New H2, terms change notice** (§H). Needs your approval. A draft:
   nothing sends it until you press Send in Owner view → Legal.
5. **New fields** {amount}, {invoice_date}, {cancel_date},
   {paused_list}, {effective_date}, {comp_line}.
6. **§E.** Stripe still sends receipts and failed-payment emails. H1
   is ours because Stripe doesn't know about the 14-day pause.

## PRIOR CHANGELOG, V3.7 (Dec 16, 2026, the offer reset)

The offer changed: Core is now **Lead Catch**, Autopilot is no longer
sold, and the files rule is the owner's Dec 16 rule. Every changed
sentence, old then new. Nothing else in the pack changed.

1. **#1 Welcome.** "see exactly what the Core plan includes. Sending
   change requests unlocks once you start Core." is now "see exactly
   what the Lead Catch plan includes. Sending change requests unlocks
   once you start Lead Catch."
2. **#1 Welcome.** "your first month of Core is free" is now "your
   first month of Lead Catch is free".
3. **F9 Annual renewal.** "That's 10 months at your locked rate of
   {monthly_rate}/mo, two months free, same as your first year." is
   now "That's 10× your locked rate of {monthly_rate}/mo, same as
   your first year." (No "months free" wording anywhere.)
4. **{files_line}, paid in full (F5-A, F5-B).** "This offer expires
   60 days after cancellation, on {files_offer_expiry_date}." is now
   "Reply within 60 days of cancelling (by
   {files_offer_expiry_date}); after that date we may delete them."
   It applies when the build fee plus paid plan months have reached
   the build-only price, not after one paid month.
5. **{files_line}, balance remains (F5-A, F5-B).** "Your site files
   unlock for one month at your plan rate of {monthly_rate}. Reply
   within 60 days of cancellation (by {files_offer_expiry_date}) if
   you'd like them; after that date the offer expires. Your domain
   stays yours either way." is now "Your site files unlock once
   you've paid the build-only price in total. Your remaining balance
   is {files_balance}. Pay it within 60 days of cancelling (by
   {files_offer_expiry_date}) and the files are yours; after that
   date we may delete them. Your domain stays yours either way."
6. **New field {files_balance}** (glossary). The email is held and
   flagged, never sent, when the balance can't be worked out from
   the record.
7. **{plan}** is one of Lead Catch or Front Desk. Wherever a rule,
   trigger note or glossary line said "Core/Autopilot" or "Core and
   Autopilot" it now says "Lead Catch" (the sentences clients read in
   {free_month_line}, {first_charge_line} and {charge_status_line}
   are unchanged; only the plan they apply to is renamed). The older
   changelogs below were renamed the same way.
8. **Standing facts.** "Annual billing … 10× {monthly_rate} (two
   months free)" is now "10× {monthly_rate}", for Lead Catch only.
   "Site files on exit" is rewritten to the Dec 16 rule.
9. **Build note 9.** "Autopilot follow-up and review requests are
   email only." is now "every plan is email only."

Not in this pack: Revenue Recovery has no client templates yet (it
is a limited pilot with no checkout). Its follow-up and reminder
emails need their own approval before anything is sent.

## PRIOR CHANGELOG, V3.6 (Dec 13, 2026, Claude copy audit)

1. welcomeFree: subject is now "Your Sunstead account is ready."
   The five-price paragraph is cut to one line: "Your preview is
   free. If you like it, you'll see the exact price before you pay
   anything." Nothing is charged until approval. "Go-live" jargon
   replaced with "when your site goes live" in client copy.
2. F4 opens with a short congrats. The {billing_terms} line and the
   duplicate free-month line are gone, replaced by the conditional
   {first_charge_line} in plain language with the exact date and
   field-based amounts, including annual and Front Desk variants.
   {billing_terms} is removed from the glossary (no template uses
   it now). No "day 31" or "go-live" in the F4 body.
3. F5-B is simpler: refund sentence first, then the per-plan
   {charge_status_line}, then {files_line}, then {domain_line}
   mentioned once. Front Desk money truth kept: setup fee
   non-refundable after provisioning, charges already paid stand,
   service runs to {end_date}.
4. Status emails no longer say the same thing twice. The "is now
   {status}" line is removed; the single {status_line} sentence
   carries it.
5. Em dashes and stock phrases thinned across the pack (the
   stock opener lines Claude flagged are gone). Meaning,
   fields, and money facts unchanged.
6. The possessive business-name site phrasing is replaced with
   "your site" everywhere, so
   names like "Jones Bros." cannot break the grammar.

All v3.5 rules kept: every field defined with exact conditional
values, prices from fields, Lutz footer on all 27 templates, no
personal name, no texting/SMS, catch-not-produce, annual billing,
build-only B1-B3, files-unlock rule, trial_ends_at as the single
source of truth. Render check still owed: this audit judged text
only, so a test send screenshot on a phone is needed before these
send for real.

## PRIOR CHANGELOG, V3.4 (Dec 13, 2026, Claude second-audit fixes)

1. F5-B/F5-C money sentence is now the conditional
   {charge_status_line}: Lead Catch state no monthly charge
   yet and no paid period; Front Desk states billing from go-live,
   charges already paid stand, service runs to {end_date}, setup
   fee non-refundable after provisioning. No template states false
   money facts for any plan.
2. {billing_terms} strings use {monthly_rate} (and {setup_fee})
   fields, never typed plan prices, so grandfathered/locked rates
   display correctly. The only hard-coded prices left in a template
   body are welcomeFree's public list prices, marked as pre-signup
   marketing copy.
3. F6 uses list field {issue_list} (one "- issue: found X, fixed
   Y" line per fix); wording works for one fix or a weekly batch.
4. F4 no longer claims every request arrives instantly: "Quote
   requests from your site are forwarded to your email as they
   come in." Weekly spam-folder pod note kept (Build Note 3).
5. F5-D always carries a money sentence: {refund_line} or the
   defined {no_refund_line} stating the build fee paid, that it
   isn't refunded under the agreed terms, and nothing further
   owed either way.
6. Domain cases are three defined variants everywhere
   ({domain_step} and {domain_line}): client-owned,
   Sunstead-registered, and transferred-in to Sunstead management
   (transfer-back). No false "stays exactly where it is" for
   transferred domains.
7. "Preview" disambiguated (Terminology section): dashboard
   preview mode, free sales preview, finished site for review
   (F1, renamed throughout), change-request preview. F1 never
   promises a preview to a client who just approved the sales
   preview.
8. Day-count ambiguity removed: trial_ends_at, set at go-live, is
   the single source of truth — refund window = cancel before it,
   first monthly charge = at it, {trial_end_date} shown in emails,
   "day 31" only as plain-language approximation. Front Desk has
   no trial; its anchor is the phone-service go-live date.

All v3.3 decisions kept: Lutz footer on every client template, no
personal name, no texting/SMS promises, catch-not-produce lead
language, dashboard-cancel verification gate (Build Note 2),
complete Fields Glossary with exact allowed values for every
conditional field.
