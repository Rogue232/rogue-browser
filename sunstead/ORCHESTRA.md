# ORCHESTRA: Sunstead Studio's process registry

Map version 2, December 8, 2026. Step 1 (Dec 7) was the map only. The Dec 7 portal and admin build
added the stations listed in `netlify/lib/orchestra/registry.js` (D6.3, D7.3 to D7.6 in part, D8.0,
D8.1, D11.2, D11.4), and the Dec 14 finish run added D4.13 in part, D0.21 (the Fleet's checks), D0.7 and D11.5 in part, and moved D11.3 onto the same runner; their headings below are tagged `[exists`. Everything still tagged `[to build]`
does not exist yet.

Sunstead runs as a company of stations. Every point in every process is a station: something wakes it
(its trigger), it does one task, checks its own work, hands its output to the next station, and goes
back to waiting. Nothing is passed by memory or by hand between stations. The only things that reach
the owner (Nick) are the owner exceptions in section 3 and one daily digest (section 6).

**The rule for this file.** Once a station is built, the code is the truth. If this map and the code
ever disagree, the map is wrong and is fixed in the same commit as the code. A test (phase 1) parses
the station headings here (`### D5.3 · triage`) and fails when they don't match the code's registry
(`netlify/lib/orchestra/registry.js`), in either direction (`tests/orchestra-registry.test.js`).

Contents
1. How the system runs
2. Item states
3. Gates and the owner exceptions
4. The outbound door: pause, dry-run, audit log
5. Staging, client approval and deploys
6. What reaches Nick: QUICK BREAKDOWNs and the daily digest
7. Honest data
8. Where config lives
9. The registry: departments 0 to 12
10. External interfaces (what runs outside this codebase)
11. Cross-audits: who checks whom
12. Data: tables
13. Spend: checks that cost money (listed, capped, waiting for approval)
14. Decisions needed from Nick before or during the build
15. Broken or missing in the live system today (found while mapping)
16. Build phases, tests and the FIX-IT runbook

How to read a station:

| Field | Meaning |
|---|---|
| Trigger | The event (or schedule) that wakes it. Events are named `noun.past_verb`. |
| Inputs | What it reads. |
| Task | The one job it does. |
| Self-check | What it verifies before handing on. A failed self-check never hands on: the item goes back a step or to `stuck`. |
| Output | What it writes, and the event it emits. |
| Gate | `automatic`, or `OWNER` (one of the exceptions in section 3). |
| Next | The station(s) its output wakes. |
| Code | Where it lives. Status tag: `[exists]`, `[exists, changes]`, `[to build]`, `[external]`. |

---

## 1. How the system runs

```
  TRIGGERS                         THE CONDUCTOR                      STATIONS
  Stripe, Retell, Resend,   ──►   orchestra_events (one row    ──►   each station: task, self-check,
  Netlify Forms webhooks           per trigger)                       output, next event
  portal actions                   D0.1 dispatch: every 5 min         │
  signed outside callers           and inline after a webhook         ▼
  (research fleet, sender,         looks up the stations for     every action that leaves the
  builder, HQ)                     the event in the registry      system goes through ONE DOOR:
  schedules (ticks)                                               outbound.act()  (section 4)
                                                                   pause → gate → dry-run → audit
```

- **Events.** Every trigger writes one row to `orchestra_events` (type, payload, item). Webhooks also run
  their instant stations inline (an acknowledgement never waits for the next tick). Everything else is
  picked up by D0.1 dispatch, which runs every 5 minutes.
- **Items.** Each unit of work (a prospect, an inquiry, a preview, an onboarding, a client request, a
  billing problem, a report, a content piece, a research brief) is one row in `orchestra_items`, with
  exactly one visible state (section 2).
- **Stations** are small modules, one file each, named for what they do:
  `netlify/lib/stations/<department>/<station>.js`. Each exports `{ id, trigger, gate, run(item, ctx) }`.
  `run` never calls the outside world directly: actions go through `ctx.act(...)` (the outbound door) and
  reads (fetching a site, reading Stripe or Retell) through `ctx.read(...)`, so tests swap every vendor
  for a fake and nothing in a test can spend money.
- **Schedules** (Netlify scheduled functions, UTC cron): `orchestra-run` every 5 minutes (dispatch and
  due wake-ups), `orchestra-tick` hourly (daily, weekly and monthly jobs fire once when their local time
  in America/New_York passes; a tick that misses is caught up by the next). The existing schedules stay:
  analytics-rollup hourly, health-check-run every 6 hours, admin-snapshot-run daily, autopilot-run every
  15 minutes, fleet-outbox-run every 10 minutes.
- **One door.** `netlify/lib/orchestra/outbound.js` is the only code that sends an email, publishes a
  deploy, writes to a vendor (Retell, Porkbun, Netlify site settings) or writes to Stripe. Section 4.
  Today's senders (`sendEmail` in `netlify/lib/email.js`, the Front Desk teardown in `vendors.js`,
  `cancelPreviousSubscription` in `apply.js`) move behind it in phase 1; until then `sendEmail` keeps
  its own pause check, as it does now.

## 2. Item states

Every in-flight item is in exactly one of five states. The admin board and the digest show them.

| State | Meaning | Who moves it on |
|---|---|---|
| `running` | A station is working on it, or it is queued for the next tick. | The conductor. |
| `waiting_on_client` | A preview, a question or a payment is with the client. | The client's answer (portal, email reply, payment). |
| `waiting_on_owner` | One of the owner exceptions. Shown as a QUICK BREAKDOWN. | Nick's tap. |
| `deployed` | The client-approved build is live and its post-deploy checks passed. | Closes after completion (D5.10). |
| `stuck` | A station failed 3 times, ran past its time limit, or an event has no station. | The cause is fixed; D0.2 re-queues it. |

When an item finishes it **closes** (`closed_at` and an `outcome`: done, declined, suppressed, no
answer, cancelled, refunded) and leaves the board. Closed items stay in the database for reports.
Time limits per station live in `netlify/lib/orchestra/settings.js`. Waiting states have their own
reminder rules (D5.11), so a client who doesn't answer is reminded, not marked stuck.

## 3. Gates and the owner exceptions

Every station has a gate: `automatic` or `owner`.

**The owner exceptions: the complete list of what stops for Nick.**

| # | Exception | Where it enters |
|---|---|---|
| X1 | Outbound sales sends and campaign launches | D2.1, D2.3, D2.4, D2.7, D3.3 (proposed, decision 9), D3.7, D3.9, D8.5 |
| X2 | Front Desk activations | D6.2 |
| X3 | Refunds and money movements | D4.2 (amount mismatch), D6.2 (buying a number), D7.5, D7.6, D7.8 (unidentified payments), D12.3 (buying a domain) |
| X4 | Structural or out-of-capability client requests | D3.1 (a client portal: not sold publicly), D5.3, D12.7 |
| X5 | First use of any brand-new client-facing template | D0.4, through the door (section 4) |
| X6 | Content publishing | D9.3, D9.4 |
| X7 | Any request that failed two client-feedback rounds | D4.9, D5.8 |

Everything not on this list runs automatically. Decision memos (D10.2) wait on Nick by their nature:
they are his decisions, not actions. Decision 9 in section 14 lists exceptions that standing rules
already imply (for example CLAUDE.md: Autopilot is never switched on for a real client without the
owner's say-so) and asks Nick to confirm each.

**How gates are set (rule 3: one config change flips any station).**
- Defaults: `netlify/lib/orchestra/gates.js`, one line per station id and one per category (for
  example `client-service`). Changing `automatic` to `owner` is a one-line change.
- Instant switch without a deploy: a row in `gate_overrides` (from the admin view). An override can only
  **tighten** (automatic to owner), never loosen.
- The seven exceptions are `LOCKED` in `gates.js`. No config or override can make them automatic, and a
  test fails if anyone tries.

## 4. The outbound door: pause, dry-run, audit log

`outbound.act(kind, payload, { station, item })` is the only path out. Kinds:

| Kind | Examples |
|---|---|
| `email.client` | Acknowledgements, previews, completion, check-ins, reports, dunning |
| `email.lead` | Autopilot replies and follow-ups to a client's own leads |
| `email.prospect` | Outreach, preview delivery, site-check findings, sales replies |
| `email.owner` | The digest, urgent alerts, decisions |
| `email.lead_alert` | A client's own lead alert (form-forward) |
| `deploy.publish`, `deploy.rollback` | Client-site production deploys |
| `vendor.write` | Retell (agent, number), Porkbun (DNS, auto-renew), Netlify (site, form hooks) |
| `stripe.write` | Start a subscription, refund, credit |
| `outreach.queue` | Hand an approved send to the sending inbox (section 10) |

In order, every call:
1. **Pause.** Reads the Fleet Pause state fresh (no cache) and refuses every kind except `email.owner`
   and `email.lead_alert` (decision 8: CLAUDE.md says a client's lead alerts keep working exactly as
   today and are never held). Held emails go to the existing `outbox` and are sent in order on resume.
   Held deploys and vendor or Stripe writes stay queued on their item (state `running`, note "held by
   pause"). On resume each held action is checked again (suppression, approval still valid, build
   version unchanged) before it goes.
2. **Gate.** If the station's gate is `owner` and this exact payload (its hash) has no recorded
   decision, the door doesn't act: it raises a decision (D0.4).
3. **Template approval (X5).** A client-facing email must name a template id and version whose content
   hash is approved in `template_approvals`. The first send of a new or changed template becomes a
   decision showing the rendered email. After the tap, later sends of that version go automatically.
4. **Dry-run.** `ORCHESTRA_MODE=dry-run` (or a station marked dry-run in `settings.js`) records what
   would have happened and does nothing. Tests always run with fake vendors injected; there is no code
   path from a test to a real vendor.
5. **Audit.** Every call writes one `audit_log` row, whatever happened: time, station, item, kind,
   target (an address or a site id, never a secret), outcome (`done`, `held`, `gated`, `dry_run`,
   `refused`, `failed`), the payload hash and a short detail. Append-only: no code updates or deletes
   audit rows.

## 5. Staging, client approval and deploys

Rule 3 in practice. Production is touched only by D4.10 (first go-live) and D5.9 (every change after),
and only after a client approval.

1. **Staging = Netlify draft deploys** on the client's own Netlify site. A draft has its own URL and is
   never production.
2. **Build record.** Every preview or fix is a row in `builds`: client, site id, deploy id, a digest
   (SHA-256 over the sorted list of path and SHA-1 pairs that Netlify reports for the deploy's files),
   the QA report, and the round number.
3. **Approval binds a version.** When the client approves, the approval stores the build id, the deploy
   id and the digest the client was shown.
4. **Deploy = publish that exact deploy.** D5.9 re-reads the draft's file list, recomputes the digest and
   compares. Equal: it records the current production deploy id (the rollback point) and publishes the
   approved deploy as-is (Netlify's publish-deploy call; nothing is rebuilt). Different: nothing
   deploys and the build goes back to the client for approval as a new version (not counted as a failed
   round).
5. **Post-deploy checks.** The live pages must serve the approved files (digest of fetched pages), the
   form must pass a probe (D0.7), the footer credit and tracker must be present. Pass: `deployed`.
   Fail: one-step rollback (publish the recorded previous deploy id) and an urgent alert. Decision 18
   asks Nick to confirm automatic rollback; the alternative is hold and alert without rollback.
6. **Never forced.** A deploy that fails a pre-check holds and alerts. No code path skips a check.
7. **Pause holds deploys** like any other outbound action.
8. Sunstead's own site (sunsteadstudio.com) is not deployed by the orchestra. Its rules stay in
   CLAUDE.md (one zip, once per run, Nick's say-so).

## 6. What reaches Nick: QUICK BREAKDOWNs and the daily digest

**QUICK BREAKDOWN** (every owner decision, at most five lines):

```
WHO:    <Example Roofing Co.> (Core), client since <month>
ASKED:  "<the client's request, in their own words>"
MADE:   <what changed, and that nothing else did> · https://<draft-url>
ASK:    This is a new client-facing template (fix preview email). Send it?
        [Approve]  [Change wording]  [Don't send]
```

- WHO, what they ASKED in their own words, what we MADE with the preview link, THE ASK as one
  question. Each option is a signed link (HMAC with `ORCHESTRA_LINK_SECRET`). The link opens a page with
  one button; only the button's POST acts (email scanners open every link, so a GET never changes
  anything; same pattern as `autopilot-tap`). The tap acts on exactly the payload shown (its hash).
- Open decisions are also listed in the admin view (`/portal/admin.html#/decisions`).

**The daily digest** (D0.5): one email a day, at about 6:45 in the morning, Tampa time.
1. Decisions waiting on Nick: every open QUICK BREAKDOWN.
2. What broke: stuck items, failed checks, rollbacks, dead webhooks. "None" when none.
3. Waiting on clients: who, what, since when.
4. What ran by itself: counts per department, with the real numbers (zero shown as 0).
5. What it cost: yesterday and month to date, per vendor and per client (D7.11).

Urgent breakage (D0.6) is the one thing that may arrive between digests (decision 7).

## 7. Honest data

- A **lead** is a form submission from a client's website. A **phone lead** is an answered Front Desk
  call tagged "New lead". They are counted and reported separately, never added together.
- Every submission is recorded and classified once (D11.2): `real`, `test` (TEST-SWEEP probes, QA
  probes, the test business), `spam` (honeypot, the form host's spam flag, the rules in D11.2) or
  `duplicate` (same person, same form, within 24 hours). Only `real` counts.
- Self-tests never count. The tracker (`/ss.js`) drops headless browsers. QA runs block the GA4 hit in
  the browser after checking it fired, so nothing reaches Google.
- A zero is reported as 0. A number that couldn't be read is reported as "not available" with the
  reason, never estimated.
- D0.15 recounts every report number from raw rows before the report leaves.

## 8. Where config lives

| What | Where |
|---|---|
| Prices, plans, builds, extras, perks | `netlify/lib/catalog.js` (final; never changed by the orchestra) |
| Stripe IDs | `netlify/lib/stripe-ids.js` |
| Email templates (each with an id and version) | `netlify/lib/email.js` (existing) and `netlify/lib/templates/<department>.js`, re-exported by `email.js` |
| Client form routing | `form_routes` table, written by D4.11. `netlify/lib/form-owners.js` stays as the seed and fallback, so Carone Care's row and behaviour are untouched |
| Gates | `netlify/lib/orchestra/gates.js`, tightened by `gate_overrides` rows |
| Schedules, time limits, thresholds, reminder days | `netlify/lib/orchestra/settings.js` (numbers here are operational, not prices) |
| Frozen Front Desk template | `scripts/demo-line/agent.mjs` structure, frozen into `netlify/lib/front-desk/template.js` (D6.1) |
| Secrets | Netlify environment only. Never in code, logs, commits or reports. |

New environment variables (names only; Nick sets the values in Netlify): `ORCHESTRA_LINK_SECRET`,
`ORCHESTRA_MODE` (optional; `dry-run`), `LEAD_INTAKE_SECRET`, `OUTREACH_SECRET`, `BUILDER_SECRET`,
`NETLIFY_AUTH_TOKEN` (client-site drafts and publishes), `CLIENT_INBOUND_SECRET` (client request
emails). Existing ones are listed in CLAUDE.md.

---

## 9. The registry

Thirteen departments, 117 stations. Department 0 runs the others. Departments 11 and 12 were missing
from the brief: they hold what clients already pay for (lead alerts, site checks, analytics,
Autopilot) and the account, domain and cancellation processes.

### Department 0: The Conductor

### D0.1 · dispatch
- **Trigger:** schedule, every 5 minutes (`orchestra-run`); also inline right after a webhook writes an event.
- **Inputs:** unclaimed `orchestra_events`; items whose `next_wake_at` has passed.
- **Task:** claim each event (one claimer), find its stations in the registry, run them with the item, record results, emit the next events.
- **Self-check:** every event type has at least one station (otherwise the item goes `stuck`: "no station for <type>"); a claim not finished in 15 minutes is released; 3 failed attempts send the item to `stuck`.
- **Output:** station results; next events; item state changes.
- **Gate:** automatic (it routes; each station applies its own gate).
- **Next:** whatever the stations emit.
- **Code:** `netlify/functions/orchestra-run.js`, `netlify/lib/orchestra/dispatch.js` `[to build]`

### D0.2 · stuck-watch
- **Trigger:** every dispatch run.
- **Inputs:** open items; per-station time limits in `settings.js`.
- **Task:** move an item past its time limit or attempts to `stuck`, with the station and the last error; re-queue a stuck item once its cause is marked fixed.
- **Self-check:** a stuck item always names its station and reason; waiting states are left to their reminder stations.
- **Output:** `item.stuck`.
- **Gate:** automatic.
- **Next:** D0.5 (digest, "What broke"); D0.6 when the item is client-visible.
- **Code:** `netlify/lib/orchestra/stuck.js` `[to build]`

### D0.3 · fleet-pause
- **Trigger:** an admin pauses, or the owner resumes (admin Fleet view).
- **Inputs:** `fleet_controls`.
- **Task:** set the pause; the outbound door then refuses every outbound kind except owner emails and client lead alerts; on resume, release held actions in order, each re-checked.
- **Self-check:** the door reads the state fresh on every call (today's 15-second cache goes); resume is owner-only (`FLEET_OWNER_EMAIL`).
- **Output:** pause state; held and released counts in the audit log.
- **Gate:** pause, any admin; resume, the owner (exists).
- **Next:** D0.17 (outbox flush) and every held item on resume.
- **Code:** `netlify/functions/fleet-control.js`, `netlify/lib/fleet.js` `[exists, changes: fresh read; holds deploys and vendor and Stripe writes too]`

### D0.4 · owner-decisions
- **Trigger:** any station reaching an `owner` gate (`decision.needed`), including a first-use template.
- **Inputs:** the item; the exact proposed action (rendered email, deploy id, amount); the options.
- **Task:** write the QUICK BREAKDOWN, sign one link per option, store it in `owner_decisions`; set the item to `waiting_on_owner`.
- **Self-check:** at most five lines; WHO, ASKED, MADE, ASK all present; ASK is one question; the payload hash is stored so a tap acts on exactly what was shown.
- **Output:** a decision row; after the tap, `decision.made` with the option chosen.
- **Gate:** this is the gate.
- **Next:** the waiting station resumes; a stale payload (hash changed) is asked again.
- **Code:** `netlify/lib/orchestra/decisions.js`, `netlify/lib/orchestra/breakdown.js`, `netlify/functions/orchestra-tap.js` `[to build]`

### D0.5 · daily-digest
- **Trigger:** `orchestra-tick`, once a day after 6:45 America/New_York.
- **Inputs:** `audit_log` for the last 24 hours; items by state; open decisions; stuck items; costs (D7.11).
- **Task:** send Nick one email with the five sections in section 6.
- **Self-check:** section counts reconcile with the audit log; every open decision is in it; a section that can't load says so with the reason instead of dropping silently; never sent twice in one day.
- **Output:** one email (`email.owner`); a `digests` row.
- **Gate:** automatic.
- **Next:** none.
- **Code:** `netlify/lib/orchestra/digest.js` `[to build]`

### D0.6 · urgent-alert
- **Trigger:** `incident.opened` with severity urgent: a rollback, a client site down on two checks in a row, a dead webhook, a Stripe/catalog mismatch, low Retell balance, a client-visible item stuck.
- **Inputs:** the incident.
- **Task:** one short email to Nick per incident.
- **Self-check:** the same incident is not sent twice within 24 hours; it is also listed in the next digest.
- **Output:** one email (`email.owner`).
- **Gate:** automatic (decision 7 asks whether these may arrive between digests).
- **Next:** none.
- **Code:** `netlify/lib/orchestra/incidents.js` `[to build]`

### D0.7 · live-form-probe
- **Trigger:** daily (direct probe); weekly (through each site's real form).
- **Inputs:** every active `form_routes` row, plus Sunstead's own `sunstead-inquiry` form.
- **Task:** daily, post a signed TEST-SWEEP submission straight to form-forward for each route; weekly, submit a TEST-SWEEP probe through the live site's own form. Expect a probe receipt (D11.2 writes it) within 10 minutes.
- **Self-check:** the probe never reaches the client's inbox (TEST-SWEEP routes to Sunstead only) and is never counted as a lead (classified `test`).
- **Output:** pass or fail per site; a failure opens an urgent incident.
- **Gate:** automatic.
- **Next:** D0.6 on failure.
- **Checks:** live client sites (D4, D5 output) and lead alerts (D11.1).
- **Code:** `netlify/lib/pods/form-test.js` `[exists in part: daily, the form handler answers and each form has somewhere to send its alert; weekly, each form is still on its page and one TEST-SWEEP goes through the real form handler and is traced to the mail service. A check of D0.21]`; `netlify/lib/stations/conductor/form-probe.js` `[to build]` (the probe through the live site's own form and the form host: spend item S6, the form host's monthly submission quota)

### D0.8 · stripe-catalog-check
- **Trigger:** daily.
- **Inputs:** `catalog.js`, `stripe-ids.js`; Stripe payment links, prices, webhook endpoints and billing-portal settings (read only).
- **Task:** every sold product's link is active and points at the price in `stripe-ids.js`; each price's amount equals the catalog's cents; subscriptions bill monthly; the webhook endpoint is enabled and subscribed to every event the code handles; the billing portal offers only offered plans.
- **Self-check:** reads only; one line per mismatch.
- **Output:** pass, or an urgent incident (a wrong price could charge a client the wrong amount).
- **Gate:** automatic.
- **Next:** D0.6.
- **Checks:** D7 billing config and D4.1 product identification.
- **Code:** `netlify/lib/stations/conductor/stripe-check.js` `[to build]`

### D0.9 · webhook-liveness
- **Trigger:** daily.
- **Inputs:** Stripe webhook endpoint status and failed deliveries; Retell agents' webhook URL and numbers' inbound hook; each client site's form notification hook (Netlify API); Sunstead's own endpoints.
- **Task:** confirm every hook exists, points at the right URL and has no recent failed deliveries; confirm each of Sunstead's signed endpoints refuses an unsigned post (401): form-forward, retell-webhook, autopilot-reply, lead-intake, outreach-events, build-result, client-email-intake; confirm the Supabase new-profile hook fired for every profile created in the last day.
- **Self-check:** probes are unsigned and change nothing.
- **Output:** pass, or an urgent incident naming the hook.
- **Gate:** automatic.
- **Next:** D0.6.
- **Code:** `netlify/lib/stations/conductor/webhooks.js` `[to build]`

### D0.10 · retell-balance-watch
- **Trigger:** daily.
- **Inputs:** Retell calls this month (their cost fields); the account balance if Retell's API gives it (to verify in phase 1; decision 15); the threshold in `settings.js`.
- **Task:** compute month-to-date Retell spend; alert when the balance is under the threshold or spend passes the monthly budget.
- **Self-check:** reads only; the demo line ("[house]") and each client are itemized separately.
- **Output:** a cost line for D7.11; an urgent incident when low.
- **Gate:** automatic.
- **Next:** D0.6, D7.11.
- **Code:** `netlify/lib/stations/conductor/retell-balance.js` `[to build]`

### D0.11 · backup-restore-test
- **Trigger:** weekly.
- **Inputs:** the tables in section 12.
- **Task:** export them (service role, read only) to private storage, then restore the export into an in-memory copy and check row counts, keys between tables and the newest timestamps. A real restore into a scratch Supabase project is spend item S5 and does not run until approved.
- **Self-check:** the export holds no secrets beyond what the database already holds; storage is private.
- **Output:** pass or fail with counts.
- **Gate:** automatic.
- **Next:** D0.6 on failure.
- **Code:** `netlify/lib/stations/conductor/backup-test.js` `[to build]`

### D0.12 · deploy-drift
- **Trigger:** daily.
- **Inputs:** each client site's published deploy id (Netlify); the last deploy D4.10 or D5.9 recorded.
- **Task:** flag any site whose live deploy isn't the one the rails published (someone deployed outside them); check sunsteadstudio.com's deploy lists every function in the registry.
- **Self-check:** flags only; never rolls back on its own.
- **Output:** "What broke" line, or an urgent incident when Sunstead's own functions are missing.
- **Gate:** automatic.
- **Next:** D0.5, D0.6.
- **Code:** `netlify/lib/stations/conductor/deploy-drift.js` `[to build]`

### D0.13 · config-and-secrets-check
- **Trigger:** daily; also a test in `npm test`.
- **Inputs:** environment variable names (never values); the repository files (test only).
- **Task:** every enabled station's env vars are present; the repo contains no key-shaped strings; `FORM_FORWARD_SECRET` is set (D0.9's unsigned probe gets 401).
- **Self-check:** never reads, logs or prints a value.
- **Output:** pass, or a "What broke" line naming the missing variable.
- **Gate:** automatic.
- **Next:** D0.5.
- **Code:** `netlify/lib/stations/conductor/config-check.js`, `tests/orchestra-config.test.js` `[to build]`

### D0.14 · template-approval-audit
- **Trigger:** daily.
- **Inputs:** `audit_log` client-facing sends in the last 24 hours; `template_approvals`.
- **Task:** confirm every client-facing send used an approved template version.
- **Self-check:** the door already refuses unapproved sends, so a hit here means the door was bypassed: urgent.
- **Output:** pass, or an urgent incident.
- **Gate:** automatic.
- **Next:** D0.6.
- **Checks:** D2, D3, D4, D5, D7, D8 sends.
- **Code:** `netlify/lib/stations/conductor/template-audit.js` `[to build]`

### D0.15 · honest-numbers
- **Trigger:** before any report leaves (D7.9, D8.1, D0.5).
- **Inputs:** the report's numbers; the raw rows they come from.
- **Task:** recount every number from raw rows (`real` leads only, phone leads separate, visitors from `analytics_daily`).
- **Self-check:** any difference holds the report.
- **Output:** pass, or the report held and the item `stuck`.
- **Gate:** automatic.
- **Next:** the report's sending station, or D0.2.
- **Checks:** D7 and D8 reports.
- **Code:** `netlify/lib/orchestra/recount.js` `[to build]`

### D0.16 · hq-sync
- **Trigger:** HQ posts its fleet data (signed with `FLEET_SYNC_SECRET`).
- **Inputs:** clients, pods, queue, money, risks.
- **Task:** upsert them for the admin Fleet view; answer with the pause state so HQ pods hold their sends.
- **Self-check:** signature, size and shape checks (exist).
- **Output:** fleet tables; a sync run row.
- **Gate:** automatic.
- **Next:** none.
- **Code:** `netlify/functions/fleet-sync.js`, `scripts/hq-sync.mjs` `[exists]`

### D0.17 · outbox-flush
- **Trigger:** every 10 minutes; and on resume.
- **Inputs:** `outbox` rows held during a pause.
- **Task:** send them in the order they were held; stop if paused again.
- **Self-check:** each row is claimed before it is sent, so no email goes twice (exists); under the orchestra each row is re-checked against suppression before it goes.
- **Output:** sent or failed rows.
- **Gate:** automatic.
- **Next:** none.
- **Code:** `netlify/functions/fleet-outbox-run.js`, `netlify/lib/fleet.js` `[exists, changes: suppression re-check]`

### D0.18 · registry-check
- **Trigger:** every `npm test`; and at the start of each dispatch run (cheap in-memory check).
- **Inputs:** this file's station headings; `registry.js`.
- **Task:** confirm both list the same station ids with the same triggers, gates and next stations.
- **Self-check:** a mismatch fails the test suite; at runtime it opens an incident and dispatch keeps running the stations it knows.
- **Output:** pass or fail.
- **Gate:** automatic.
- **Next:** none.
- **Code:** `tests/orchestra-registry.test.js` `[to build]`

### D0.19 · qa-gauntlet
- **Trigger:** `build.ready` (the builder posted a draft deploy and its own QA report).
- **Inputs:** the build record; its profile (`preview`, `client-build` or `fix`); the builder's report (screenshots at 390 and 1440 wide, browser checks); the client's record.
- **Task:** independently re-check everything a fetch can check, page by page: no placeholder content (lorem, TODO, `[X]`, example.com, made-up phone numbers), the footer credit "Site by Sunstead Studio" linking to sunsteadstudio.com, the quote form present with its name in `form_routes` and every field, viewport meta, `lang`, one h1, a title and description per page, alt text on every image, no broken internal links, the business facts matching the client's record, nothing from the "Never" list in CLAUDE.md (no texting, no lead-volume promises, none of the banned words or claims). Then require the builder's report for what needs a browser: no sideways scroll at 390, layout at 1440, contrast basics, keyboard focus visible, the form submits and a probe receipt arrives (lead-alert end to end), the GA4 hit fired with the client's measurement ID (and was blocked before reaching Google). Profile `client-build` adds: GA4, the tracker key, LocalBusiness schema, sitemap. Profile `fix` adds: only the requested area changed (every other page's text and screenshots match the live site).
- **Self-check:** both halves pass; the builder's screenshots are of this deploy id.
- **Output:** `qa.passed`, or `qa.failed` with each failure in plain words.
- **Gate:** automatic.
- **Next:** passed: D3.7, D4.9 or D5.7 by profile; failed: back to the builder with the failures (two automatic rebuilds, then `stuck`).
- **Checks:** the builder's work (D3.5, D4.7, D5.5).
- **Code:** `netlify/lib/stations/conductor/qa-gauntlet.js` `[to build]`; browser half `[external]` (builder, section 10)

### D0.20 · front-desk-config-check
- **Trigger:** daily.
- **Inputs:** every client Front Desk agent and number in Retell (read only); the frozen template.
- **Task:** confirm each agent still matches the template's guardrails: ElevenLabs on a Flash model only, the 5-minute call cap, the silence rules, US-only callers, the webhook URL; each number's inbound hook.
- **Self-check:** reads only.
- **Output:** pass, or an urgent incident naming the client and the setting.
- **Gate:** automatic.
- **Next:** D0.6.
- **Checks:** D6 output.
- **Code:** `netlify/lib/stations/conductor/front-desk-check.js` `[to build]`

### D0.21 · fleet-checks
- **Trigger:** once an hour (`fleet-pods-run`); "Run now" or "Drill" on a check's page (Owner view → Fleet → Pods).
- **Inputs:** the roster (accounts in `profiles`, the three sites in `netlify/lib/client-sites.js`, the test business); `pod_runs` (the run log is the clock); `pod_switches` (the stop switch).
- **Task:** run whichever of the nine checks are due, per client: site health (D11.3, D11.5), form test (D0.7), lead recording, Google numbers (D8.0), Google reviews with a drafted reply for approval, the weekly spam-folder check, monthly report assembly (D8.1), billing status with a failed-payment alert (D7.4), and the weekly security scan that feeds the vulnerability board.
- **Self-check:** the stop switch is read before every run, and a check that sends email doesn't run when the switch can't be read; a check that breaks is a logged outcome, and two in a row put it in the queue; a drill runs the alert path for real and never counts toward a check's health; a check reads at most 256 KB of a page and only headers where it can; a site that doesn't answer is "could not be checked", never a finding.
- **Output:** one `pod_runs` row per client per run; a problem is one item in the exception queue (`risk_flags`, source `pod:<check>:<client>`) with a tier: Now (emailed to the studio inbox at once), Today (the daily digest), Digest (Monday's list); the item closes itself when the next run passes. Scan findings go to `vulnerabilities`, which close only when a later scan no longer finds them (or, for one filed by hand, with what was checked written down). Review replies wait in `gbp_reviews` and are posted only on the owner's confirmed press.
- **Gate:** automatic for reading and alerting the owner; `owner` for a review reply, a spam rescue, resuming a stopped check and resuming Fleet Pause.
- **Next:** D0.5 (digest lines by tier), D0.6.
- **Checks:** D4 and D5 output (the live sites), D11.1, D11.2, D7.3, D8.0, D8.1.
- **Code:** `netlify/functions/fleet-pods-run.js`, `netlify/lib/fleet-pods.js`, `netlify/functions/fleet-admin.js` `[exists; dark until the deploy and section 10 of supabase/migration-finish-dec13.sql. Google reviews wait for Google's API approval and each client's Manager invite; the form host's spam folder waits for NETLIFY_API_TOKEN; Money waits for STRIPE_SECRET_KEY]`

### Department 1: Lead engine

The research fleet (outside this codebase) finds businesses and sends them in. Nothing here becomes
pitchable until it is verified, unsuppressed and scored.

### D1.1 · prospect-intake
- **Trigger:** the research fleet posts to `/.netlify/functions/lead-intake` (signed; section 10).
- **Inputs:** business name, website, trade, city and state, a business contact email, the source URL, the claimed problems (each a code and the evidence the fleet saw), found-at time.
- **Task:** validate and normalize; de-duplicate on domain and email; store one `prospects` row per business.
- **Self-check:** signature and shape; US address; a duplicate updates the existing row instead of creating a second.
- **Output:** `prospect.received`.
- **Gate:** automatic.
- **Next:** D1.2.
- **Code:** `netlify/functions/lead-intake.js`, `netlify/lib/stations/leads/intake.js` `[to build]`

### D1.2 · suppression-check
- **Trigger:** `prospect.received`; also called by D2.4 right before every send.
- **Inputs:** the `suppression` list (opt-outs, declines, hard bounces, complaints, do-not-contact); client and portal accounts; open conversations.
- **Task:** stop any prospect whose email, domain or business is suppressed, is already a client or has an open conversation.
- **Self-check:** matching is case-insensitive on email and on the registrable domain.
- **Output:** `prospect.suppressed` (closed, with the reason) or `prospect.cleared`.
- **Gate:** automatic.
- **Next:** D1.3.
- **Code:** `netlify/lib/stations/leads/suppression.js` `[to build]`

### D1.3 · claim-verify
- **Trigger:** `prospect.cleared`.
- **Inputs:** the prospect's website; the claimed problems.
- **Task:** run Sunstead's site checker on the live site and re-test every claimed problem; keep only the ones the checker confirms, each with its evidence (what was fetched, when).
- **Self-check:** a claim without fresh evidence is dropped, never passed on; no verified problem closes the prospect ("nothing verified").
- **Output:** `prospect.verified` with the verified problems.
- **Gate:** automatic.
- **Next:** D1.5.
- **Code:** `netlify/lib/stations/leads/verify.js`, shared checker `netlify/lib/site-checker.js` `[to build]`

### D1.4 · sign-of-life
- **Trigger:** daily, for prospects verified more than 30 days ago; and before any bump (D2.3).
- **Inputs:** the prospect's site; its verified problems.
- **Task:** re-check that the site still answers, the business still shows signs of operating (contact details, recent updates), and the problems are still there.
- **Self-check:** a fixed problem is removed from the record; a dead site or no remaining problem closes the prospect.
- **Output:** `prospect.refreshed` or closed (`dead`, `fixed`).
- **Gate:** automatic.
- **Next:** D1.5.
- **Code:** `netlify/lib/stations/leads/freshness.js` `[to build]`

### D1.5 · score-and-lane
- **Trigger:** `prospect.verified`, `prospect.refreshed`.
- **Inputs:** verified problems and their weight; the trade (the high-ticket list in `scripts/demo-line/agent.mjs`); whether there is a site, a form, a phone.
- **Task:** score the prospect and assign one lane: `build` (no site or a broken one), `core` (a site that can't be found or has no working form), `autopilot` (a working form, no follow-up), `front-desk` (a phone-led, high-ticket trade), or `hold` (low score).
- **Self-check:** a score comes only from verified problems; the lane maps to a catalog plan that exists.
- **Output:** a pitchable prospect with a lane (`prospect.pitchable`).
- **Gate:** automatic.
- **Next:** D2.1 (at the next campaign assembly).
- **Code:** `netlify/lib/stations/leads/score.js` `[to build]`

### Department 2: Outreach

Every outbound sales send stops for Nick's tap (X1). The stations prepare everything to that one tap.
Fleet Pause stops every send dead.

### D2.1 · campaign-assembly
- **Trigger:** weekly (settings), or Nick starts one from the admin view.
- **Inputs:** pitchable prospects by lane; the approved outreach templates for each lane.
- **Task:** pick the batch, attach each prospect's personalized draft (D2.2), and present the campaign: who, how many per lane, one sample per template, the send window.
- **Self-check:** every prospect passed D1.2 within the last day; every message has passed D2.2's checks; the daily send cap per inbox (settings) is respected.
- **Output:** a campaign draft; `decision.needed` (X1: campaign launch).
- **Gate:** OWNER (X1).
- **Next:** on approval, D2.4 for the first touches; D2.3 schedules the bumps.
- **Code:** `netlify/lib/stations/outreach/campaign.js` `[to build]`

### D2.2 · personalize
- **Trigger:** called by D2.1 and D2.3 for each prospect.
- **Inputs:** the template; the prospect's verified problems with their evidence ids.
- **Task:** fill the template's slots from verified problems only.
- **Self-check:** every factual sentence carries a verified-problem id; no claim the catalog doesn't support; no promise of lead volume, rankings or texting; no talking down their current site; nothing from the "Never" list in CLAUDE.md; the postal address and the unsubscribe link are present (decision 4).
- **Output:** the message draft and its evidence list.
- **Gate:** automatic (it only drafts).
- **Next:** back to its caller.
- **Code:** `netlify/lib/stations/outreach/personalize.js` `[to build]`

### D2.3 · bump-scheduler
- **Trigger:** daily.
- **Inputs:** sent first touches with no reply, opt-out or bounce; the bump days (proposed: day 3 and day 7; decision 11).
- **Task:** collect the day's due bumps, refresh each prospect (D1.4), personalize, and present them as one batch.
- **Self-check:** a reply, opt-out, bounce or suppression on the address or domain removes it from the batch; no more bumps than the sequence allows.
- **Output:** `decision.needed` (X1: the day's bumps, one tap).
- **Gate:** OWNER (X1).
- **Next:** D2.4.
- **Code:** `netlify/lib/stations/outreach/bumps.js` `[to build]`

### D2.4 · send-handoff
- **Trigger:** Nick's tap on a campaign or a bump batch (`decision.made`).
- **Inputs:** the approved messages, exactly as shown.
- **Task:** for each message, check the pause, suppression (D1.2) and that the payload hash still matches; queue it for the sending inbox (`outreach.queue`).
- **Self-check:** nothing changed since the tap; a suppressed address is dropped and logged.
- **Output:** `outreach_sends` rows, status `ready`; the external sender takes them (section 10).
- **Gate:** OWNER (the tap is the gate).
- **Next:** D2.6 for delivery receipts and replies.
- **Code:** `netlify/lib/stations/outreach/handoff.js`, `netlify/functions/outreach-queue.js` `[to build]`

### D2.5 · opt-out
- **Trigger:** the one-click unsubscribe link; a reply classified as opt-out (STOP, unsubscribe, remove me); a hard bounce or a complaint from the sender.
- **Inputs:** the address and its domain.
- **Task:** add a permanent `suppression` row and cancel every queued or scheduled send to that address, in every department, at once.
- **Self-check:** after it runs, no `ready` or scheduled send to that address exists anywhere; nothing ever removes a suppression automatically.
- **Output:** `prospect.opted_out`; the item closes.
- **Gate:** automatic. Runs during a pause (it only stops sends).
- **Next:** none.
- **Code:** `netlify/functions/unsubscribe.js`, `netlify/lib/stations/outreach/opt-out.js` `[to build]`

### D2.6 · reply-intake
- **Trigger:** the sending inbox posts a reply or a delivery event to `/.netlify/functions/outreach-events` (signed).
- **Inputs:** the message id, the thread, the reply text, the event type (sent, bounced, complained, replied, unsubscribed).
- **Task:** store it on the prospect's thread; a reply stops that prospect's sequence.
- **Self-check:** signature; the message id matches a send we queued.
- **Output:** `reply.received`; bounces and complaints go to D2.5.
- **Gate:** automatic.
- **Next:** D2.7.
- **Code:** `netlify/functions/outreach-events.js`, `netlify/lib/stations/outreach/replies.js` `[to build]`

### D2.7 · reply-triage
- **Trigger:** `reply.received`.
- **Inputs:** the reply; the thread; the catalog; the approved reply templates.
- **Task:** classify: positive, question, objection, decline, opt-out, out-of-office, other. Draft a response from approved copy and catalog facts. A decline suppresses future sales sends to that address. A positive reply also opens an inquiry (D3.1).
- **Self-check:** the draft uses only catalog facts; opt-outs never get a reply draft (they go to D2.5).
- **Output:** the draft; `decision.needed` (X1).
- **Gate:** OWNER (X1).
- **Next:** on approval, D2.4; positive replies also D3.1.
- **Code:** `netlify/lib/stations/outreach/triage.js` `[to build]`

### D2.8 · inbox-health
- **Trigger:** each batch of delivery events; daily.
- **Inputs:** bounces and complaints per sending inbox.
- **Task:** pause one sending inbox whose bounce or complaint rate passes the threshold (settings).
- **Self-check:** it only ever stops sends; restarting an inbox is Nick's call.
- **Output:** inbox paused; a "What broke" line.
- **Gate:** automatic.
- **Next:** D0.5.
- **Code:** `netlify/lib/stations/outreach/inbox-health.js` `[to build]`

### Department 3: Sales conversion

### D3.1 · inquiry-intake
- **Trigger:** a `sunstead-inquiry` submission (the contact page, `/ig` and the five local pages all use this form), routed through form-forward as Sunstead's own form; a positive reply (D2.7); a demo-line caller tagged "New lead" (D3.8).
- **Inputs:** the form fields (need, business, name, email, phone, website, services, towns, details, source).
- **Task:** record the inquiry; classify it real, test or spam; link it to a prospect or call if one matches.
- **Self-check:** honeypot and spam rules; tests (TEST-SWEEP) never become inquiries; one inquiry per person per day.
- **Output:** `inquiry.received` (real only).
- **Gate:** automatic.
- **Next:** D3.2, then by `need`: `check` to D3.3, `preview` to D3.4, `build-onepager` or `build-website` to D3.9, `portal` to D0.4 (not sold publicly: X4), `unsure` to D3.3 when a website is given, otherwise D3.4.
- **Code:** `netlify/functions/form-forward.js` `[exists, changes: Sunstead's own form routes here]`, `netlify/lib/stations/sales/inquiry.js` `[to build]`

### D3.2 · inquiry-ack
- **Trigger:** `inquiry.received`.
- **Inputs:** the inquirer's first name and email.
- **Task:** send the instant acknowledgement from approved copy (the public promise: Nick replies within one business day).
- **Self-check:** sent only to `real` inquiries (no replies to spam addresses); once per inquiry.
- **Output:** one email (`email.prospect`, template `inquiryAck`, new: X5 on first use).
- **Gate:** automatic.
- **Next:** none (the inquiry continues at D3.3, D3.4 or D3.9).
- **Code:** `netlify/lib/stations/sales/ack.js` `[to build]`

### D3.3 · free-site-check
- **Trigger:** an inquiry with `need=check` (or `unsure` with a website).
- **Inputs:** the website; the site checker.
- **Task:** run the checker and draft the findings: what's working, what needs fixing, verified items only, then which build and plan fit (catalog facts).
- **Self-check:** every finding has evidence from this run; nothing talks down their site; no promise of results.
- **Output:** the findings draft; `decision.needed`.
- **Gate:** OWNER, proposed (decision 9: it is a sales reply in Nick's name).
- **Next:** on approval, sent; the inquiry waits on the client.
- **Code:** `netlify/lib/stations/sales/site-check.js` `[to build]`

### D3.4 · preview-brief
- **Trigger:** an inquiry with `need=preview`; Nick's "make a preview" on a prospect.
- **Inputs:** the inquiry or prospect; verified problems; the trade, services and towns.
- **Task:** assemble the brief: business facts, services, towns, the one main action (request a quote), photos available (none means stand-ins are listed for replacement), the catalog build it previews.
- **Self-check:** required facts present (business name, at least one service, a town, a contact); missing facts mean one "we need a few details" email (template, X5 first use) and `waiting_on_client`.
- **Output:** `brief.ready`.
- **Gate:** automatic.
- **Next:** D3.5.
- **Code:** `netlify/lib/stations/sales/preview-brief.js` `[to build]`

### D3.5 · preview-build
- **Trigger:** `brief.ready` (preview).
- **Inputs:** the brief.
- **Task:** queue the job for the builder; the builder creates the draft site on a Sunstead-owned staging site and posts the draft deploy and its QA report.
- **Self-check:** the job carries the brief's hash; a result for another hash is refused.
- **Output:** `build.ready`.
- **Gate:** automatic.
- **Next:** D0.19 (profile `preview`).
- **Code:** `netlify/functions/build-queue.js`, `netlify/functions/build-result.js` `[to build]`; the builder `[external]`

### D3.6 · preview-qa
- **Trigger:** `build.ready` for a preview.
- **Inputs:** as D0.19.
- **Task:** run the gauntlet with the `preview` profile (D0.19). This station only records which profile and what passed.
- **Self-check:** as D0.19.
- **Output:** `qa.passed` or `qa.failed`.
- **Gate:** automatic.
- **Next:** D3.7 or back to D3.5.
- **Code:** uses `qa-gauntlet.js` `[to build]`

### D3.7 · preview-delivery
- **Trigger:** `qa.passed` for a preview.
- **Inputs:** the preview link; the brief; the inquirer or prospect.
- **Task:** write Nick the QUICK BREAKDOWN with the preview link and the drafted email to the prospect.
- **Self-check:** the draft names only real facts; the link is the QA'd deploy.
- **Output:** `decision.needed` (X1); on approval, the email to the prospect.
- **Gate:** OWNER (X1).
- **Next:** `waiting_on_client`; a reply goes to D2.6 and D2.7, a purchase to D4.1.
- **Code:** `netlify/lib/stations/sales/preview-delivery.js` `[to build]`
- **Today (Dec 13, 2026), by hand:** the owner makes the preview record in Owner view → Previews and sends the link himself. The record, the client's bar (`preview-bar.js`), `/preview/?p=TOKEN` and `netlify/functions/preview.js` (approve → one Stripe checkout; request changes → an email to the studio inbox, reply-to the client; rate limited) exist. The drafted email and the X1 decision are still to build.

### D3.8 · demo-call-routing
- **Trigger:** Retell posts `call_analyzed` for the demo line.
- **Inputs:** the call summary, the tag (New lead, Existing customer, Complaint, Spam), the callback number and email the caller confirmed, the transcript.
- **Task:** attach the summary and transcript to the matching record (inquiry, prospect or client, matched on confirmed phone or email); a "New lead" with no record opens an inquiry (D3.1); a phone lead is counted as a phone lead, never as a form lead.
- **Self-check:** the webhook signature (exists); test callers (`DEMO_LINE_TEST_CALLERS`) are recorded as `test`; one record per call id.
- **Output:** the call on the record; today, also an email to hello@ with the summary and transcript (decision 6).
- **Gate:** automatic.
- **Next:** D3.1 for new leads.
- **Code:** `netlify/functions/retell-webhook.js` `[exists, changes: write to the record]`

### D3.9 · close
- **Trigger:** an inquiry asking for a build; a positive reply ready to buy.
- **Inputs:** the catalog build and plan that fit; the payment links from `stripe-ids.js`.
- **Task:** draft the "here's how to start" email: the build (one-time price), the plan it runs on (monthly price, free month rules), the payment link with the account attached.
- **Self-check:** prices and links come from the catalog only; Front Desk's setup fee and no-free-month rule are stated when relevant.
- **Output:** `decision.needed` (X1).
- **Gate:** OWNER (X1).
- **Next:** on approval, sent; payment arrives at D4.1.
- **Code:** `netlify/lib/stations/sales/close.js` `[to build]`
- **Today (Dec 13, 2026):** a client with a preview closes themselves: Approve on the preview opens the checkout (`netlify/lib/checkout.js`), prices from the catalog only. The drafted "here's how to start" email is still to build.

### Department 4: Onboarding and site builds

### D4.1 · payment-confirmed
- **Trigger:** Stripe `checkout.session.completed`.
- **Inputs:** the session, its payment link and price.
- **Task:** identify the product from the payment link or price (never the amount), apply it to the account, record the event once.
- **Self-check:** signature, idempotency on the event id, product mode matches (exist).
- **Output:** `payment.confirmed`; an unmatched or unidentified payment goes to D7.8.
- **Gate:** automatic.
- **Next:** D4.2.
- **Code:** `netlify/functions/stripe-webhook.js`, `netlify/lib/apply.js` `[exists, changes: emit the event]`
- **Today (Dec 13, 2026):** a session made from a preview is matched by its `sunstead_preview` id; the webhook makes the account, records the Terms acceptance and the optional portfolio answer, and marks the preview paid. `trial_ends_at` stays empty until go-live (D4.10).

### D4.2 · stripe-customer-verify
- **Trigger:** `payment.confirmed`.
- **Inputs:** the Stripe customer (read only); the profile.
- **Task:** confirm the customer exists, its email matches the account, a payment method is saved for the plan's later charges, and the amount paid equals the catalog price for what was identified.
- **Self-check:** reads only. An amount that doesn't match the catalog is a money question: X3.
- **Output:** `customer.verified`, or a decision.
- **Gate:** automatic; a mismatch is OWNER (X3).
- **Next:** D4.3.
- **Code:** `netlify/lib/stations/onboarding/customer-verify.js` `[to build]`

### D4.3 · portal-account
- **Trigger:** `customer.verified`; or D7.8 for a payment that arrived before a portal account existed.
- **Inputs:** the checkout email; the identified product.
- **Task:** find the portal account; if none, invite the email (Supabase invite) and link the payment to the new account.
- **Self-check:** one account per email; the invite goes only to the email that paid.
- **Output:** `account.ready`.
- **Gate:** automatic (an unidentified product stays with D7.8, X3).
- **Next:** D4.4.
- **Code:** `netlify/lib/stations/onboarding/account.js` `[to build]`, uses `sb.inviteUser` `[exists]`

### D4.4 · welcome-sequence
- **Trigger:** `account.ready`.
- **Inputs:** the client's name, build and plan.
- **Task:** send the welcome (what happens next, the preview timeline from the public copy: 5 business days for a one-pager, 10 for a website, counted from complete details) with the link to the details form.
- **Self-check:** approved templates only; legacy plan clients keep today's `welcomePaid`.
- **Output:** email (template `welcomeBuild`, new: X5 first use); `onboarding.welcomed`.
- **Gate:** automatic.
- **Next:** D4.5.
- **Code:** `netlify/lib/stations/onboarding/welcome.js` `[to build]`

### D4.5 · intake-details
- **Trigger:** `onboarding.welcomed`; reminders on day 2 and day 5 (settings) while details are missing.
- **Inputs:** the details form in the portal: business facts, services, towns, hours, domain, logo and photos, GA4 measurement ID (decision 5).
- **Task:** collect and validate the details; remind while incomplete.
- **Self-check:** required fields complete; the preview clock starts only when they are.
- **Output:** `intake.complete`; the item waits on the client meanwhile.
- **Gate:** automatic.
- **Next:** D4.6.
- **Code:** portal details form and `netlify/lib/stations/onboarding/intake.js` `[to build]`

### D4.6 · build-brief
- **Trigger:** `intake.complete`.
- **Inputs:** the client's answers in their own words; the inquiry and prospect data; the build bought (one-pager or website, up to 6 pages: Home, Services, Gallery, About, Contact, one service-area page); extra pages bought.
- **Task:** assemble the build brief.
- **Self-check:** page count matches what was bought; every fact traces to the client's answers.
- **Output:** `brief.ready` (client build).
- **Gate:** automatic.
- **Next:** D4.7.
- **Code:** `netlify/lib/stations/onboarding/build-brief.js` `[to build]`

### D4.7 · client-build
- **Trigger:** `brief.ready` (client build).
- **Inputs:** the brief.
- **Task:** create the client's Netlify site if needed (staging only, no domain yet), queue the job for the builder, receive the draft deploy and its report.
- **Self-check:** the result matches the brief's hash and the client's site id.
- **Output:** `build.ready`.
- **Gate:** automatic.
- **Next:** D4.8.
- **Code:** `netlify/lib/stations/onboarding/client-build.js` `[to build]`; the builder `[external]`

### D4.8 · build-qa
- **Trigger:** `build.ready` for a client build.
- **Inputs:** as D0.19, profile `client-build`.
- **Task:** the full gauntlet, plus: GA4 installed and firing (blocked before Google), the lead alert end to end (a probe through the staging form reaches form-forward, routed to Sunstead only), the footer credit present.
- **Self-check:** as D0.19.
- **Output:** `qa.passed` or `qa.failed`.
- **Gate:** automatic.
- **Next:** D4.9, or back to D4.7.
- **Code:** uses `qa-gauntlet.js` `[to build]`

### D4.9 · client-preview
- **Trigger:** `qa.passed` for a client build; a rebuilt round.
- **Inputs:** the draft link; a plain-English summary of what was built.
- **Task:** send the client the preview (portal and email), bound to the build's deploy id and digest. The client approves, or sends feedback. Feedback is passed back verbatim and the station rebuilds addressing each point (D4.6 with the points). Two revision rounds are included (the public copy says so).
- **Self-check:** the round count; after two failed rounds the request goes to Nick (X7) with options.
- **Output:** `build.approved` (with deploy id and digest), or a new round, or a decision.
- **Gate:** automatic; X7 after two failed rounds.
- **Next:** D4.10.
- **Code:** shares `netlify/lib/stations/service/preview.js` and `feedback.js` with D5.7 and D5.8 `[to build]`

### D4.10 · go-live-deploy
- **Trigger:** `build.approved` for a client build.
- **Inputs:** the approval (deploy id, digest); the client's domain.
- **Task:** the deploy rails in section 5: verify the version, publish that exact deploy, connect the domain (DNS through Porkbun when Sunstead holds it, or instructions to the client when they hold it), wait for the certificate, run the post-deploy checks.
- **Self-check:** digest equal; post-deploy checks pass, otherwise rollback (for a first launch: unpublish to the staging state) and an urgent alert.
- **Output:** `site.live`; item state `deployed`.
- **Gate:** automatic (the client's approval is the gate).
- **Next:** D4.11.
- **Code:** `netlify/lib/orchestra/deploy.js` (shared with D5.9) `[to build]`
- **Today (Dec 13, 2026), by hand:** the owner deploys, then presses Mark live in Owner view. That press is what starts the money clock: `netlify/lib/go-live.js` writes `go_live_at` and `trial_ends_at` once and sets Stripe's `trial_end` to the same second. Until then `netlify/lib/billing-guard.js` (Stripe's `trial_will_end` event and the daily `billing-guard-run`) pushes the checkout hold out so no monthly charge lands before go-live, and flags it.

### D4.11 · go-live-wiring
- **Trigger:** `site.live`.
- **Inputs:** the client's account, domain and form name.
- **Task:** add the client's `form_routes` row (lead alerts on), make sure analytics is on (`ensureAnalyticsSite`, exists), health checks pick up the domain (exists once the plan is active), start the plan's billing (D7.1) for Core and Autopilot; hand Front Desk to D6.1.
- **Self-check:** a probe through the live form arrives (D0.7, run once now); the tracker key on the site matches the account's.
- **Output:** `site.wired`.
- **Gate:** automatic.
- **Next:** D4.12, D7.1, D4.15.
- **Code:** `netlify/lib/stations/onboarding/wiring.js` `[to build]`

### D4.12 · go-live-notify
- **Trigger:** `site.wired`.
- **Inputs:** the live address; the plan; the first charge date.
- **Task:** tell the client the site is live, what runs from now on, and when the first charge is (Core and Autopilot: 30 days after go-live; Front Desk: from the day the phone line goes live).
- **Self-check:** dates computed from the actual go-live time.
- **Output:** email (template `siteLive`, new: X5 first use).
- **Gate:** automatic.
- **Next:** D4.13, D4.14.
- **Code:** `netlify/lib/stations/onboarding/live-notify.js` `[to build]`

### D4.13 · gbp-checklist
- **Trigger:** the client's plan is active: the "Google profile" card is on the portal's Home (built Dec 14, 2026; the first trigger written here, `site.wired`, waits for D4.10).
- **Inputs:** the client's business facts (prefilled from the account and, for Lincoln and Carone, from the pack built off their live site); the owner's confirmation.
- **Task:** walk the client through three steps: **Confirm your details** (name, category, services, phone, website, storefront address or service areas, hours, description, the Google account that owns the profile), **Verify with Google** (a pack with every answer and a copy button, Google's own create and verify pages, and "add Sunstead as Manager, not Owner"), **Done, we're managing it**.
- **Self-check:** a service-area business is never asked for and never stores a street address; town lists in the name or description are refused; the studio's own address can't be the owning account; nothing here needs monthly hand work (Rule Zero). The client can never mark the profile connected.
- **Output:** one `gbp_profiles` row per business; one note to the studio inbox when the client says the Manager invite is sent; one item in the exception queue ("Confirm on their page"); the step on the setup checklist.
- **Gate:** `OWNER` for one thing only: "Confirm manager access". The card says "Done, we're managing it" only after Nick has accepted the invite on Sunstead's end and confirmed it as **Manager**; a role of Owner is refused and logged. Everything else is automatic. Google's own verification is the client's and can never be done for them.
- **Next:** none.
- **Code:** `netlify/functions/gbp-profile.js`, `netlify/lib/gbp.js` `[exists]` (the browser half is `portal/views/google.js` on `portal/lib/gbp-core.js`; the owner half is the Google profile panel in `portal/admin-clients.js`; the packs come from `scripts/gbp-pack.cjs`). The review button, map and `sameAs` on a client's site are added by hand and then marked; syncing reviews and posts through Google's API is `[to build]` and waits for Google's approval.

### D4.14 · first-month-check-ins
- **Trigger:** day 7, 14 and 28 after go-live (settings).
- **Inputs:** real numbers so far: leads (real only), visitors, site checks.
- **Task:** a short check-in with the real numbers (zero shown as 0) and how to ask for a change.
- **Self-check:** numbers recounted (D0.15); no check-in after the client cancelled.
- **Output:** email (template `checkIn`, new: X5 first use).
- **Gate:** automatic.
- **Next:** a reply goes to D5.1.
- **Code:** `netlify/lib/stations/onboarding/check-ins.js` `[to build]`

### D4.15 · plan-handoffs
- **Trigger:** `site.wired`.
- **Inputs:** the plan.
- **Task:** Front Desk: start D6.1 (built dark). Autopilot: prepare the client's Autopilot row (owner first name, review link, time zone) and ask Nick to switch it on (CLAUDE.md: never for a real client without his say-so; decision 9).
- **Self-check:** nothing goes live by itself.
- **Output:** D6.1 started; a decision for Autopilot.
- **Gate:** automatic for the hand-off; OWNER for switching Autopilot on (proposed, decision 9).
- **Next:** D6.1; D11.8 after the switch.
- **Code:** `netlify/lib/stations/onboarding/handoffs.js` `[to build]`

### Department 5: Client service (the automatic loop)

### D5.1 · request-intake
- **Trigger:** a request from the portal (submit-request); an email to the client-request address (signed inbound); a reply to a check-in.
- **Inputs:** the client's own words; attachments; the account.
- **Task:** record the request against the client (an email from an unknown address is matched on the sender, or answered once asking them to use their portal).
- **Self-check:** active plan (exists); attachments are the client's own files (exists).
- **Output:** `request.received`.
- **Gate:** automatic.
- **Next:** D5.2, D5.3.
- **Code:** `netlify/functions/submit-request.js` `[exists, changes: emit the event]`, `netlify/functions/client-email-intake.js` `[to build]`

### D5.2 · request-ack
- **Trigger:** `request.received`.
- **Inputs:** the request title and the client.
- **Task:** the instant acknowledgement.
- **Self-check:** once per request.
- **Output:** email (template `requestConfirmation`, exists).
- **Gate:** automatic.
- **Next:** none.
- **Code:** `netlify/functions/submit-request.js` `[exists]`

### D5.3 · triage
- **Trigger:** `request.received`.
- **Inputs:** the request; the client's plan; this month's requests.
- **Task:** set the category (text or price change, hours, photos, a fix, a new section, a new page, structural, outside the site's capabilities, billing, cancellation, other) and an effort estimate (small, medium, large). Check the plan's allowance (Core: up to 2 small updates a month; fixes don't count; decision 12). Billing and cancellation go to D7 and D12.
- **Self-check:** structural, new-page and out-of-capability requests never auto-build; an unsure category is treated as structural.
- **Output:** `request.triaged`; or `decision.needed` (X4) with options (do it as a quote, decline politely, call the client).
- **Gate:** automatic; X4 for structural or out-of-capability.
- **Next:** D5.4.
- **Code:** `netlify/lib/stations/service/triage.js` `[to build]`

### D5.4 · fix-brief
- **Trigger:** `request.triaged` (small or medium, inside capability); a feedback round (D5.8).
- **Inputs:** the client's words verbatim; the page and section involved (current live HTML); business settings; earlier requests; feedback points from earlier rounds.
- **Task:** assemble the fix brief: what to change, where, what must not change.
- **Self-check:** the client's words are quoted, not paraphrased; each feedback point is listed separately.
- **Output:** `brief.ready` (fix).
- **Gate:** automatic.
- **Next:** D5.5.
- **Code:** `netlify/lib/stations/service/fix-brief.js` `[to build]`

### D5.5 · fix-build
- **Trigger:** `brief.ready` (fix).
- **Inputs:** the brief; the client's site source (the published deploy).
- **Task:** queue the job for the builder, which builds the change as a draft deploy on the client's site.
- **Self-check:** the draft starts from the currently published deploy (so nothing else changes).
- **Output:** `build.ready`.
- **Gate:** automatic.
- **Next:** D5.6.
- **Code:** `netlify/lib/stations/service/fix-build.js` `[to build]`; the builder `[external]`

### D5.6 · fix-qa
- **Trigger:** `build.ready` for a fix.
- **Inputs:** as D0.19, profile `fix`.
- **Task:** the gauntlet, plus: only the requested area changed; every feedback point is addressed (the builder's checklist, re-checked).
- **Self-check:** as D0.19.
- **Output:** `qa.passed` or `qa.failed`.
- **Gate:** automatic.
- **Next:** D5.7, or back to D5.5.
- **Code:** uses `qa-gauntlet.js` `[to build]`

### D5.7 · client-preview
- **Trigger:** `qa.passed` for a fix.
- **Inputs:** the draft link; the change in plain English.
- **Task:** move the request to Preview ready, bound to the build's deploy id and digest; email the client the link and the summary.
- **Self-check:** the approval buttons in the portal approve this build only.
- **Output:** email (template `fixPreview`, new: X5 first use); item `waiting_on_client`.
- **Gate:** automatic.
- **Next:** approve: D5.9; ask for changes: D5.8; no answer: D5.11.
- **Code:** `netlify/functions/request-thread.js`, `admin-update-request.js` `[exists, changes: bind approval to the build]`, `netlify/lib/stations/service/preview.js` `[to build]`

### D5.8 · client-feedback
- **Trigger:** the client asks for changes (request-thread "tweaks").
- **Inputs:** the feedback verbatim; the round number.
- **Task:** round 1 or 2: split the feedback into points and send it back to D5.4 to rebuild, then resend automatically. A third round needed (two failed rounds): stop and ask Nick (X7) with options (one more round, a call with the client, close it).
- **Self-check:** the feedback is never paraphrased in the brief; the round count can't be reset by a resend.
- **Output:** a new round, or `decision.needed` (X7).
- **Gate:** automatic; X7 after two failed rounds.
- **Next:** D5.4 or D0.4.
- **Code:** `netlify/lib/stations/service/feedback.js` `[to build]`

### D5.9 · deploy
- **Trigger:** the client approves (`build.approved`).
- **Inputs:** the approval (build id, deploy id, digest); the current production deploy id.
- **Task:** the rails in section 5: verify the version, record the rollback point, publish the exact deploy, run the post-deploy checks.
- **Self-check:** digest equal (otherwise back to D5.7 as a new version); checks pass (otherwise one-step rollback and an urgent alert, decision 18); paused means held.
- **Output:** `request.deployed`; item `deployed`.
- **Gate:** automatic (the client's approval is the gate).
- **Next:** D5.10.
- **Code:** `netlify/lib/orchestra/deploy.js` `[to build]`

### D5.10 · completion
- **Trigger:** `request.deployed`.
- **Inputs:** the request; the live link.
- **Task:** mark the request Done, email the client, add it to the client's value record, add a line to the digest.
- **Self-check:** an hours change also updates the hours on file (exists in admin-update-request).
- **Output:** email (template `statusChange` for Done, exists); the item closes (`done`).
- **Gate:** automatic.
- **Next:** D8.3 (proposed).
- **Code:** `netlify/lib/stations/service/complete.js` `[to build]`

### D5.11 · waiting-reminder
- **Trigger:** daily, for previews waiting on a client.
- **Inputs:** how long the preview has waited.
- **Task:** remind after 3 business days; after 10 business days close as "no answer", with nothing deployed, and tell the client how to reopen it.
- **Self-check:** at most two reminders; never deploys.
- **Output:** email (templates `previewReminder` and `previewClosed`, new: X5 first use).
- **Gate:** automatic.
- **Next:** none.
- **Code:** `netlify/lib/stations/service/reminders.js` `[to build]`

### Department 6: Front Desk operations

### D6.1 · provision-dark
- **Trigger:** a Front Desk client's site is wired (D4.15).
- **Inputs:** the frozen template; the client's facts (business, services, hours, service area, summary email).
- **Task:** build the client's Retell LLM and agent from the template with their facts and their summary routing; record each in `vendor_resources` (needs plan `front_desk`). No phone number is bought.
- **Self-check:** the agent passes the template's checks (prompt length, no example phone numbers, Flash voice model only, 5-minute cap, US only); the dry simulation runs on text only, no calls.
- **Output:** the dark agent; `decision.needed` (X2) with Nick's test-call checklist.
- **Gate:** automatic for the dark build; activation is X2.
- **Next:** D6.2.
- **Code:** `netlify/lib/front-desk/template.js`, `netlify/lib/stations/front-desk/provision.js` `[to build]`

### D6.2 · activation
- **Trigger:** Nick's tap after his own test calls.
- **Inputs:** the dark agent; the client's area code preference.
- **Task:** buy the client's number, bind the agent, set the webhook, record the number in `vendor_resources`; send the client the call-forwarding steps for their carrier; start Front Desk billing (no free month, from the day the line goes live).
- **Self-check:** exactly one number per client; nothing is bought before the tap.
- **Output:** the live line; email (template `frontDeskLive`, new: X5 first use).
- **Gate:** OWNER (X2; buying the number is also money, X3).
- **Next:** D6.3 for every call; D7.1 for billing.
- **Code:** `netlify/lib/stations/front-desk/activate.js` `[to build]`

### D6.3 · call-summary-routing
- **Trigger:** Retell posts `call_analyzed` for a client's agent.
- **Inputs:** the summary, tag, transcript; the client's routing.
- **Task:** email the client the call summary; store the call on the client's portal record; count "New lead" calls as phone leads (separate from form leads).
- **Self-check:** signature; one email per call id; spam calls are recorded and not emailed.
- **Output:** email (template `callSummary`, new: X5 first use); a `calls` row.
- **Gate:** automatic.
- **Next:** D6.4.
- **Code:** `netlify/functions/retell-webhook.js`, `netlify/lib/stations/frontdesk/call-record.js` `[exists]` (a client's agent is looked up in `vendor_resources`; Sunstead's demo line still emails hello@ exactly as before)

### D6.4 · usage-tracking
- **Trigger:** daily.
- **Inputs:** each client's calls and minutes this billing period; the minute cap from the catalog (not set today: decision 2).
- **Task:** track minutes per client; alert Nick at 80% and 100% of the cap.
- **Self-check:** until the catalog has a cap, it tracks and reports minutes and sends no cap alerts (it never invents one).
- **Output:** usage rows; cost lines for D7.11; alerts in the digest.
- **Gate:** automatic.
- **Next:** D0.5, D7.11.
- **Code:** `netlify/lib/stations/front-desk/usage.js` `[to build]`

### D6.5 · call-quality-sampling
- **Trigger:** weekly.
- **Inputs:** a sample of each client's calls (proposed: 5 a week or all if fewer).
- **Task:** run the transcript checks the demo line already uses (no invented phone number, each detail asked once, nothing promised outside the facts, the tag fits) and flag failures with the transcript for review.
- **Self-check:** reads stored transcripts only; never places a call.
- **Output:** flagged transcripts in the digest.
- **Gate:** automatic.
- **Next:** D0.5.
- **Code:** `netlify/lib/stations/front-desk/quality.js`, reusing `scripts/demo-line/scenarios.mjs` rules `[to build]`

### D6.6 · teardown
- **Trigger:** a Front Desk subscription ends, or moves to a lower plan.
- **Inputs:** the client's `vendor_resources`.
- **Task:** release the number first, then the agent and LLM; retry once; flag an orphan-number risk if it still fails.
- **Self-check:** exists (vendors.js).
- **Output:** `vendor_teardowns` rows; a flag on failure.
- **Gate:** automatic.
- **Next:** D7.10 re-checks it monthly.
- **Code:** `netlify/lib/vendors.js` `[exists]`

### Department 7: Billing and money

### D7.1 · trial-start
- **Trigger:** `site.wired` (Core, Autopilot); D6.2 (Front Desk).
- **Inputs:** the plan from the catalog; the customer and saved payment method.
- **Task:** start the plan's subscription: Core and Autopilot with the first charge 30 days after go-live; Front Desk with no free month. Without a saved card, send the client the plan's checkout link instead (no charge until the trial ends).
- **Self-check:** the price comes from `stripe-ids.js`; the trial end is computed from the go-live time; one subscription per client (the webhook's attach-by-customer path, exists).
- **Output:** the subscription (`stripe.write`); `plan.started`.
- **Gate:** automatic (no money moves at the start; decision 13 asks Nick to confirm).
- **Next:** D7.2 later.
- **Code:** `netlify/lib/stations/billing/trial-start.js` `[to build]`

### D7.2 · trial-ending-warning
- **Trigger:** Stripe `customer.subscription.trial_will_end` (3 days before).
- **Inputs:** the plan, the amount, the date.
- **Task:** tell the client when the first charge is and how much.
- **Self-check:** amount from the subscription's price.
- **Output:** email (template `trialEnding`, new: X5 first use).
- **Gate:** automatic.
- **Next:** none.
- **Code:** `netlify/functions/stripe-webhook.js` `[exists, changes: new event]`, `netlify/lib/stations/billing/trial-ending.js` `[to build]`

### D7.3 · payment-recorded
- **Trigger:** Stripe `invoice.paid`.
- **Inputs:** the invoice.
- **Task:** record the payment (first charge or renewal), update the next billing date, clear any dunning.
- **Self-check:** idempotent on the invoice id.
- **Output:** a `payments` row; `payment.recorded`.
- **Gate:** automatic.
- **Next:** D7.9 (monthly totals).
- **Code:** `netlify/functions/stripe-webhook.js`, `netlify/lib/stations/billing/billing-events.js` `[exists]` (records the `payments` row and closes the invoice's failed-payment flag; next billing date comes from the subscription events as before)

### D7.4 · dunning
- **Trigger:** Stripe `invoice.payment_failed`; follow-ups on day 3 and day 7 (settings).
- **Inputs:** the invoice; the billing portal link.
- **Task:** tell the client the payment didn't go through and give them the link to update their card; Stripe retries the charge on its own schedule. After the last failure, flag churn risk (D8.4).
- **Self-check:** stops the moment `invoice.paid` arrives. Decision 10 (owner, Dec 17, 2026): after 14 days unpaid, plan services pause by themselves (small updates, the monthly report, call answering); the website and form alerts stay on and the client is emailed once (pack H1). After 30 days one item goes in the owner's queue; only the owner cancels, with one confirmed press. A paid invoice lifts the pause.
- **Output:** emails (templates `paymentFailed`, new: X5 first use); a risk flag.
- **Gate:** automatic.
- **Next:** D8.4.
- **Code:** `netlify/lib/stations/billing/billing-events.js` `[exists, part: records the failed payment and opens a risk flag in the admin exception queue]`; `netlify/lib/dunning.js` `[exists, part: the 14-day pause, its client email and the 30-day owner item]`; the day 3 and day 7 reminder emails `[to build]`

### D7.5 · refund-request
- **Trigger:** triage finds a refund or cancellation-within-30-days request (D5.3, D12.5).
- **Inputs:** go-live date, what was paid, the policy (build fee refunded if they cancel within 30 days of go-live).
- **Task:** lay out the facts and the policy for Nick; on his tap, issue the refund in Stripe.
- **Self-check:** the amount shown is the amount refunded (payload hash).
- **Output:** `decision.needed` (X3); after the tap, the refund (`stripe.write`).
- **Gate:** OWNER (X3). Never automatic.
- **Next:** D12.6 when it's a cancellation.
- **Code:** `netlify/lib/stations/billing/billing-events.js` `[exists, part: a Stripe refund is recorded and flagged in the exception queue]`; issuing a refund on Nick's tap `netlify/lib/stations/billing/refunds.js` `[to build]`

### D7.6 · dispute
- **Trigger:** Stripe `charge.dispute.created`.
- **Inputs:** the dispute and the client's record (go-live, approvals, emails).
- **Task:** collect the evidence the record holds and ask Nick how to respond.
- **Self-check:** nothing is submitted to Stripe without the tap.
- **Output:** `decision.needed` (X3).
- **Gate:** OWNER (X3).
- **Next:** none.
- **Code:** `netlify/lib/stations/billing/billing-events.js` `[exists, part: the dispute is recorded and flagged in the exception queue]`; the evidence pack `netlify/lib/stations/billing/disputes.js` `[to build]`

### D7.7 · plan-change
- **Trigger:** an upgrade checkout (start-checkout); a switch in the Stripe billing portal (`customer.subscription.updated`).
- **Inputs:** the new price.
- **Task:** keep plan and locked rate in step (exists); moving off Front Desk tears the line down (exists); confirm the change to the client; the new rate starts on the next billing cycle.
- **Self-check:** an unrecognized price changes nothing (exists).
- **Output:** profile updated; email (template `planChanged`, new: X5 first use).
- **Gate:** automatic.
- **Next:** D6.6 when leaving Front Desk; D4.15 when moving up to Autopilot or Front Desk.
- **Code:** `netlify/functions/stripe-webhook.js`, `start-checkout.js` `[exists, changes: confirmation email]`

### D7.8 · unmatched-payment
- **Trigger:** a paid checkout with no matching account, or a product the catalog can't identify.
- **Inputs:** the session, its email, its link and price.
- **Task:** an identified product with an email goes to D4.3 (invite and link). An unidentified product goes to Nick.
- **Self-check:** identification only by payment link or price (exists).
- **Output:** D4.3, or `decision.needed` (X3).
- **Gate:** automatic for identified; OWNER (X3) for unidentified.
- **Next:** D4.3.
- **Code:** `netlify/functions/stripe-webhook.js`, `admin-account.js` (link) `[exists, changes]`

### D7.9 · money-report
- **Trigger:** monthly, on the 1st (in that day's digest).
- **Inputs:** Stripe payments, refunds and fees for the month (read only); D7.11's cost ledger; fixed costs (`admin_costs`); the tax set-aside rate (decision 3).
- **Task:** revenue, refunds, fees, MRR; vendor costs per client with Retell minutes itemized per client; fixed costs; the tax set-aside figure.
- **Self-check:** totals recounted (D0.15); without a rate, the tax line says "rate not set".
- **Output:** the report section in the digest; a `money_reports` row.
- **Gate:** automatic.
- **Next:** D0.5.
- **Code:** `netlify/lib/stations/billing/money-report.js` `[to build]`

### D7.10 · vendor-cost-audit
- **Trigger:** monthly (from the daily admin snapshot run, exists).
- **Inputs:** Retell numbers and agents, Porkbun domains, `vendor_resources`; last month's cost lines.
- **Task:** every per-client cost belongs to a paying client (exists); new: any cost line that grew month over month without a reason on record (a new client, more calls, a renewal) is flagged.
- **Self-check:** fixed costs (Netlify, Google Workspace, Claude) stay out (exists).
- **Output:** exceptions in the digest (today: its own email to hello@, decision 6).
- **Gate:** automatic.
- **Next:** D0.5.
- **Code:** `netlify/lib/vendors.js`, `admin-snapshot-run.js` `[exists, changes: growth check]`

### D7.11 · cost-ledger
- **Trigger:** daily.
- **Inputs:** Retell call costs (per agent), Resend send counts, builder spend reported by the builder, Netlify usage, Porkbun renewals.
- **Task:** write one cost line per vendor, per client, per day, so the digest can say what yesterday cost.
- **Self-check:** reads only; a vendor that can't be read is "not available", never estimated.
- **Output:** `cost_lines` rows.
- **Gate:** automatic.
- **Next:** D0.5, D7.9.
- **Code:** `netlify/lib/stations/billing/cost-ledger.js` `[to build]`

### Department 8: Retention and reporting

### D8.0 · google-pull
- **Trigger:** daily (`google-pull-run`, 07:41 UTC), and on demand from the admin client page ("Pull numbers now").
- **Inputs:** each client's GA4 property and Google Business Profile location (`google_connections`, entered in the admin once the client grants access during onboarding).
- **Task:** pull this month and last month: GA4 visitors (active users) and quote-form conversions (key events); Business Profile calls, direction requests, times shown on Search and Maps, review count, average rating and new reviews.
- **Self-check:** a number that wasn't pulled is stored as null and shown as "not available"; a real zero is stored as 0; nothing is estimated. Without access the portal says "Google access not connected yet".
- **Output:** `google_metrics` rows; an audit row per pull.
- **Gate:** automatic. Dark until `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET` and `GOOGLE_OAUTH_REFRESH_TOKEN` are set (it calls nothing and logs `gated`).
- **Next:** D8.1 and the portal's Analytics view read it.
- **Code:** `netlify/functions/google-pull-run.js`, `netlify/lib/stations/product/google-pull.js` `[exists]`

### D8.1 · value-report
- **Trigger:** monthly, the 1st, for every active client.
- **Inputs:** real form leads; phone leads (Front Desk) separately; visitors and top pages from analytics; requests completed; site uptime; won and lost (Autopilot).
- **Task:** build the client's monthly report and deliver it (email and portal). Zeros are reported as zeros.
- **Self-check:** recount (D0.15); test, spam and duplicate submissions excluded; leads and phone leads never added together.
- **Output:** email (template `monthlyReport`, new: X5 first use); a `value_reports` row.
- **Gate:** automatic.
- **Next:** D8.4 reads it.
- **Code:** `netlify/functions/report-run.js` (the 1st, 10:13 UTC), `netlify/lib/stations/retention/value-report.js`, `netlify/lib/report-pdf.js`, `netlify/functions/report-download.js` `[exists]`. Reports are always stored for the portal; the emails wait for `REPORTS_EMAIL=on`. An honest zero month is held as `needs_note` until Nick writes what is being changed. Never shows revenue.

### D8.2 · customer-review-request
- **Trigger:** a client's owner taps JOB DONE on a lead (Autopilot).
- **Inputs:** the lead's email; the business's review link.
- **Task:** send the customer one review request (exists).
- **Self-check:** once per lead (exists).
- **Output:** one email to the client's customer.
- **Gate:** automatic (only for businesses Nick switched on).
- **Next:** none.
- **Code:** `netlify/lib/autopilot.js` `[exists, dark]`

### D8.3 · sunstead-review-request
- **Trigger:** proposed: 30 days after go-live with no open problems, or a request marked done after at least one earlier one.
- **Inputs:** the client; Sunstead's own review link (not on file: decision 17).
- **Task:** ask the client, once, for a review of Sunstead.
- **Self-check:** once per client, ever; never after a complaint, failed payment or risk flag.
- **Output:** email (template `askReview`, new: X5 first use).
- **Gate:** automatic once approved (decision 17).
- **Next:** none.
- **Code:** `netlify/lib/stations/retention/review-ask.js` `[to build]`

### D8.4 · churn-risk-flags
- **Trigger:** daily.
- **Inputs:** failed payments; last portal sign-in; real leads in the last 30 days; requests and replies in the last 60 days; repeated site-down checks; a cancellation scheduled.
- **Task:** flag each client at risk with the reason (thresholds in settings: no sign-in in 45 days, no real lead in 30, silence for 60).
- **Self-check:** reasons are facts from the record, not guesses.
- **Output:** `risk_flags` rows; the digest lists them.
- **Gate:** automatic.
- **Next:** D8.5 for high risk or a scheduled cancellation.
- **Code:** `netlify/lib/stations/retention/churn.js` `[to build]`

### D8.5 · save-and-win-back
- **Trigger:** a high-risk flag; a cancellation scheduled; 60 days after a client left.
- **Inputs:** the client's record; the catalog (only real options: a lower plan, a call with Nick).
- **Task:** draft the save or win-back message.
- **Self-check:** no discounts, urgency or invented results; catalog options only.
- **Output:** `decision.needed`.
- **Gate:** OWNER (the brief makes save and win-back drafts owner exceptions; they are sales sends, X1).
- **Next:** on approval, sent.
- **Code:** `netlify/lib/stations/retention/save.js` `[to build]`

### Department 9: Marketing

### D9.1 · teardown-candidates
- **Trigger:** weekly.
- **Inputs:** checker-verified problems (D1.3) across prospects.
- **Task:** pick candidates for teardown content: the clearest verified problems, with the evidence.
- **Self-check:** verified only; the business is not named unless Nick decides so; nothing that mocks a real business.
- **Output:** a candidate list.
- **Gate:** automatic.
- **Next:** D9.2.
- **Code:** `netlify/lib/stations/marketing/candidates.js` `[to build]`

### D9.2 · content-drafts
- **Trigger:** a new candidate list.
- **Inputs:** the candidates; the catalog; the brand rules (CLAUDE.md "Never" list).
- **Task:** draft the scripts and captions.
- **Self-check:** nothing from the "Never" list in CLAUDE.md: no promise of lead volume or rankings, no texting, none of the banned words, no invented results or testimonials.
- **Output:** drafts.
- **Gate:** automatic (drafting only).
- **Next:** D9.3.
- **Code:** `netlify/lib/stations/marketing/drafts.js` `[to build]`

### D9.3 · posting-queue
- **Trigger:** drafts ready.
- **Inputs:** the drafts and their media.
- **Task:** assemble the posting queue and ask Nick to publish.
- **Self-check:** each item shows exactly what would be published.
- **Output:** `decision.needed` (X6). Publishing is done by Nick or by a tool he connects later; this codebase never posts on its own.
- **Gate:** OWNER (X6), always.
- **Next:** none.
- **Code:** `netlify/lib/stations/marketing/queue.js` `[to build]`

### D9.4 · engagement-replies
- **Trigger:** comments and messages Nick forwards in (or a connected inbox later).
- **Inputs:** the comment or message.
- **Task:** draft a reply.
- **Self-check:** catalog facts only; never sent automatically.
- **Output:** drafts in the queue.
- **Gate:** OWNER (X6).
- **Next:** none.
- **Code:** `netlify/lib/stations/marketing/replies.js` `[to build]`

### Department 10: Research and decisions

### D10.1 · brief-queue
- **Trigger:** Nick files a brief in the admin view; D10.4 files one.
- **Inputs:** the question (pricing study, competitor check, unit-economics recalculation, other).
- **Task:** queue it with its data sources.
- **Self-check:** one open brief per question.
- **Output:** `brief.filed`.
- **Gate:** automatic.
- **Next:** D10.2.
- **Code:** `netlify/lib/stations/research/briefs.js` `[to build]`

### D10.2 · decision-memo
- **Trigger:** `brief.filed`.
- **Inputs:** the catalog; Stripe numbers; the cost ledger; public competitor pages (read only).
- **Task:** write the memo: the recommendation first, then the evidence, then the honest split (what argues against it).
- **Self-check:** every number cites its source; no invented figures.
- **Output:** the memo; `waiting_on_owner`.
- **Gate:** OWNER by nature (it is Nick's decision).
- **Next:** D10.3.
- **Code:** `netlify/lib/stations/research/memo.js` `[to build]`

### D10.3 · decision-log
- **Trigger:** Nick decides.
- **Inputs:** the memo; his decision.
- **Task:** log it in `decisions`. A decision that changes prices or plans is never applied by the orchestra: the catalog changes only by Nick's commit.
- **Self-check:** logged once.
- **Output:** a `decisions` row; the brief closes.
- **Gate:** automatic.
- **Next:** none.
- **Code:** `netlify/lib/stations/research/log.js` `[to build]`

### D10.4 · unit-economics-watch
- **Trigger:** monthly, after D7.9.
- **Inputs:** cost per client per plan; the plan's price.
- **Task:** recalculate the margin per plan; file a brief (D10.1) only when a plan's margin falls under the threshold in settings.
- **Self-check:** real costs only.
- **Output:** a brief, or nothing.
- **Gate:** automatic.
- **Next:** D10.1.
- **Code:** `netlify/lib/stations/research/economics.js` `[to build]`

### Department 11: Client product (added: what clients already pay for)

### D11.1 · lead-alert
- **Trigger:** a client site's form notification posts to form-forward.
- **Inputs:** the submission; the client's route.
- **Task:** email the client's owner the lead and copy hello@; unknown forms go to hello@ only; TEST-SWEEP probes go to hello@ only.
- **Self-check:** exists; never held by Fleet Pause (Carone rule).
- **Output:** the lead alert (`email.lead_alert`).
- **Gate:** automatic.
- **Next:** D11.2, D11.8 (Autopilot businesses).
- **Code:** `netlify/functions/form-forward.js` `[exists; behaviour for Carone Care unchanged]`

### D11.2 · lead-record
- **Trigger:** every submission form-forward receives.
- **Inputs:** the submission; the route.
- **Task:** record it and classify it once: `real`, `test`, `spam` or `duplicate`; write the probe receipt for D0.7.
- **Self-check:** recording never delays or blocks the alert (it runs after, with a time limit, like Autopilot's lead row today).
- **Output:** a `leads` row.
- **Gate:** automatic.
- **Next:** D8.1, D4.14 read it.
- **Code:** `netlify/functions/form-forward.js`, `netlify/lib/stations/product/lead-record.js` `[exists]` (routes from `form_routes`, managed in the admin; the alert email is unchanged)

### D11.3 · site-health
- **Trigger:** every 6 hours.
- **Inputs:** every active client's domain.
- **Task:** check the site answers, how fast, SSL and domain expiry; keep 90 days.
- **Self-check:** exists.
- **Output:** `health_checks` rows.
- **Gate:** automatic.
- **Next:** D11.4, D11.5.
- **Code:** `netlify/functions/health-check-run.js`, `netlify/lib/health.js`, `netlify/lib/pods/site-health.js` `[exists]` (since Dec 14 a check of D0.21: the home page every 6 hours, every page once a day, reading 16 KB of the home page and only the headers of the rest)

### D11.4 · site-down-alert
- **Trigger:** a client site fails two checks in a row.
- **Inputs:** the checks.
- **Task:** open an urgent incident for Nick; when it comes back, close it and note the downtime in the value record.
- **Self-check:** one incident per outage.
- **Output:** an incident (D0.6).
- **Gate:** automatic.
- **Next:** D0.6.
- **Code:** `netlify/functions/incident-run.js`, `netlify/lib/stations/product/site-down.js` `[exists]` (opens the incident in the admin exception queue; the client is never emailed)

### D11.5 · expiry-watch
- **Trigger:** daily.
- **Inputs:** SSL and domain expiry dates from the health checks.
- **Task:** flag a certificate or domain expiring within 30, 14 and 7 days.
- **Self-check:** a domain Sunstead holds with auto-renew on is noted, not alarmed.
- **Output:** digest lines; urgent at 7 days.
- **Gate:** automatic.
- **Next:** D0.5, D0.6.
- **Code:** `netlify/lib/pods/site-health.js` `[exists in part: a certificate within 21 days and a domain within 30 go in the queue as "today", within 7 and 10 days as "now" (emailed at once); the auto-renew note is to build]`; `netlify/lib/stations/product/expiry.js` `[to build]`

### D11.6 · analytics-collect
- **Trigger:** the tracker on a client site sends a page view or click.
- **Inputs:** the beacon.
- **Task:** validate and store it; bots, Do Not Track and headless browsers dropped.
- **Self-check:** exists.
- **Output:** analytics events.
- **Gate:** automatic.
- **Next:** D11.7.
- **Code:** `netlify/functions/collect.js` `[exists]`

### D11.7 · analytics-rollup
- **Trigger:** hourly.
- **Inputs:** raw events.
- **Task:** roll them into daily counts; delete raw events after 90 days.
- **Self-check:** exists.
- **Output:** `analytics_daily`.
- **Gate:** automatic.
- **Next:** D8.1 reads it.
- **Code:** `netlify/functions/analytics-rollup.js` `[exists]`

### D11.8 · autopilot-sequence
- **Trigger:** a lead for a business with Autopilot switched on; every 15 minutes for due follow-ups.
- **Inputs:** the lead.
- **Task:** instant reply, day 2 and day 7 follow-ups, in the owner's name; stops on won, lost, job done or a reply.
- **Self-check:** exists; email only.
- **Output:** emails to the client's leads (`email.lead`, held by pause).
- **Gate:** automatic once switched on (decision 9).
- **Next:** none.
- **Code:** `netlify/lib/autopilot.js`, `autopilot-run.js` `[exists, dark]`

### D11.9 · autopilot-reply-stop
- **Trigger:** a lead replies (Resend inbound, signed).
- **Inputs:** the reply address.
- **Task:** mark the lead replied; follow-ups stop.
- **Self-check:** exists.
- **Output:** lead updated.
- **Gate:** automatic.
- **Next:** none.
- **Code:** `netlify/functions/autopilot-reply.js` `[exists, dark]`

### D11.10 · job-status-taps
- **Trigger:** the client's owner taps WON, LOST or JOB DONE in a lead alert.
- **Inputs:** the signed link.
- **Task:** record it; JOB DONE sends the review request (D8.2).
- **Self-check:** exists (GET shows a button, POST acts).
- **Output:** lead status.
- **Gate:** automatic.
- **Next:** D8.2.
- **Code:** `netlify/functions/autopilot-tap.js` `[exists, dark]`

### D11.11 · chat-assistant (cut)
- **Status:** **cut** by Nick on Dec 7, 2026. We don't build or deliver a website chat assistant, so the
  perk came off /plans/ (What's included, the comparison table, How setup works), the plan cards, the
  demo line's fact sheet and every portal view. No station is planned. Don't list it again unless one is
  built and running.

### Department 12: Accounts, domains and offboarding (added)

### D12.1 · signup-welcome
- **Trigger:** a new portal profile (Supabase hook).
- **Inputs:** the profile.
- **Task:** welcome a free account; tell hello@ about every signup.
- **Self-check:** exists.
- **Output:** emails (`welcomeFree`, `ownerNewSignup`).
- **Gate:** automatic.
- **Next:** none.
- **Code:** `netlify/functions/profile-created.js` `[exists]`

### D12.2 · team-access
- **Trigger:** a client adds or removes a team member in the portal.
- **Inputs:** the invite.
- **Task:** grant or remove access to the business.
- **Self-check:** exists (row-level security; `can_access_business`).
- **Output:** `team_members` rows.
- **Gate:** automatic.
- **Next:** none.
- **Code:** the portal writes `team_members` under row-level security; `netlify/lib/access.js` resolves access `[exists]`

### D12.3 · domain-setup
- **Trigger:** onboarding needs a domain (D4.10).
- **Inputs:** the client's domain choice.
- **Task:** a domain the client already owns: send DNS instructions and wait. A new domain: ask Nick to buy it (money, X3); after the purchase, set DNS through Porkbun.
- **Self-check:** the domain stays the client's (locked fact); it is recorded in `vendor_resources`.
- **Output:** DNS set; `domain.ready`.
- **Gate:** automatic for DNS; OWNER (X3) for a purchase.
- **Next:** D4.10.
- **Code:** `netlify/lib/stations/accounts/domain.js` `[to build]`

### D12.4 · domain-renewal-watch
- **Trigger:** daily (D11.5) and monthly (D7.10).
- **Inputs:** Porkbun auto-renew and expiry; RDAP.
- **Task:** active clients' domains held by Sunstead renew; ended clients' domains don't (exists in the audit).
- **Self-check:** exists.
- **Output:** flags.
- **Gate:** automatic.
- **Next:** D0.5.
- **Code:** `netlify/lib/vendors.js` `[exists]`, `expiry.js` `[to build]`

### D12.5 · cancellation
- **Trigger:** the client cancels in the Stripe billing portal (cancel at period end); a cancellation request triaged in D5.3.
- **Inputs:** the subscription; go-live date.
- **Task:** confirm the cancellation and its end date; inside 30 days of go-live, open the build-fee refund decision (D7.5); flag churn (D8.4).
- **Self-check:** a Front Desk line keeps running to the end of the paid period (locked fact).
- **Output:** email (template `cancelConfirmed`, new: X5 first use).
- **Gate:** automatic; the refund is X3.
- **Next:** D7.5, D8.5, D12.6 at period end.
- **Code:** `netlify/lib/stations/accounts/cancel.js` `[to build]`

### D12.6 · offboarding
- **Trigger:** the subscription ends.
- **Inputs:** the client's resources.
- **Task:** Front Desk teardown (D6.6, exists); turn the domain's auto-renew off and send the free transfer-back steps; switch off lead alerts, analytics and health checks for the site; what happens to the hosted site follows decision 10.
- **Self-check:** nothing of the client's is deleted; their domain transfers back free, and their site files are kept 60 days in case they buy them (locked facts).
- **Output:** email (template `offboarding`, new: X5 first use); resources marked.
- **Gate:** automatic.
- **Next:** D12.7 if they ask for files.
- **Code:** `netlify/lib/stations/accounts/offboard.js` `[to build]`

### D12.7 · files-handover
- **Trigger:** a client asks for their site files.
- **Inputs:** the client's site.
- **Task:** it goes to Nick with the facts: plan rate, days since cancelling, whether the build fee was refunded.
- **Self-check:** the domain is always theirs; the website is theirs for one month of their plan, paid within 60 days of cancelling, and not after a build-fee refund (locked fact, Terms section 9).
- **Output:** `decision.needed` (X4).
- **Gate:** OWNER (X4).
- **Next:** none.
- **Code:** `netlify/lib/stations/accounts/files.js` `[to build]`

### D12.8 · data-request
- **Trigger:** a client or a lead asks for their data or for deletion.
- **Inputs:** what is held about them.
- **Task:** list what is held and ask Nick (proposed exception, decision 9).
- **Self-check:** nothing is deleted without the tap; audit rows are kept.
- **Output:** `decision.needed`.
- **Gate:** OWNER (proposed).
- **Next:** none.
- **Code:** `netlify/lib/stations/accounts/data-request.js` `[to build]`

---

## 10. External interfaces (what runs outside this codebase)

Every outside caller signs its request the same way the fleet sync already does:
`X-Orchestra-Signature: t=<unix seconds>,v1=<hex HMAC-SHA256 of "<t>.<raw body>">`, five-minute window.

**Research fleet → lead intake.** `POST /.netlify/functions/lead-intake`, secret `LEAD_INTAKE_SECRET`.
```json
{ "source": "fleet-1", "prospects": [ {
    "business_name": "...", "website": "https://...", "trade": "hvac", "city": "...", "state": "FL",
    "email": "business contact email", "phone": "optional", "source_url": "where it was found",
    "found_at": "ISO time",
    "claims": [ { "code": "no_form | slow_mobile | no_https | broken_links | no_schema | no_title | ...",
                  "evidence": "what the fleet saw" } ] } ] }
```
Answer: `{ "accepted": n, "duplicates": n, "rejected": [ { "index": i, "reason": "..." } ], "paused": false }`.
Suppressed prospects are accepted and closed, and the answer doesn't say why (no list leaks).

**Sending inbox (the outside sender) ← approved sends, → events.**
- `GET /.netlify/functions/outreach-queue` (signed, `OUTREACH_SECRET`): the sends Nick approved and
  that passed D2.4, oldest first, each with to, from-inbox, subject, text, the `List-Unsubscribe` link
  and the postal footer. While paused it answers `{ "paused": true, "sends": [] }`. The sender marks each
  one taken by posting `sent`.
- `POST /.netlify/functions/outreach-events` (signed): `{ "events": [ { "send_id", "type": "sent | bounced
  | complained | replied | unsubscribed", "at", "message_id", "reply_text" } ] }`.
- The orchestra never holds inbox passwords. The sender must check the pause before every send and
  drop anything older than its approval window (settings).

**Builder and QA runner ← jobs, → results.** (Where it runs: decision 1.)
- `GET /.netlify/functions/build-queue` (signed, `BUILDER_SECRET`): the next job: `{ job_id, kind:
  preview | client-build | fix, brief, brief_hash, site_id, base_deploy_id, round, feedback_points }`.
- `POST /.netlify/functions/build-result` (signed): `{ job_id, brief_hash, site_id, deploy_id,
  draft_url, files_digest, qa: { screenshots: { "390": url, "1440": url }, checks: [ { id, ok, detail } ],
  points_addressed: [ { point, how } ] }, cost: { cents, detail } }`.
- The builder deploys drafts only. It has no token that can publish production (decision 16: the
  publish token stays in Netlify env for D5.9 alone).

**HQ → fleet sync.** Exists (`scripts/hq-sync.mjs` documents the payload).

**Vendors calling in.** Stripe → `stripe-webhook` (add: `invoice.paid`, `invoice.payment_failed`,
`customer.subscription.trial_will_end`, `charge.refunded`, `charge.dispute.created`). Retell →
`retell-webhook` (demo line today; client agents later). Resend inbound → `autopilot-reply` (exists) and
`client-email-intake` (new, `CLIENT_INBOUND_SECRET`). Client sites' form notifications → `form-forward`.

## 11. Cross-audits: who checks whom

No department checks only itself.

| Check | Run by | Verifies |
|---|---|---|
| Live form probe | D0.7 | Live client sites (D4, D5) and lead alerts (D11.1) |
| Stripe against the catalog | D0.8 | Billing config (D7), product identification (D4.1) |
| Webhook liveness | D0.9 | Every department's triggers |
| Retell balance and spend | D0.10 | Front Desk (D6), the demo line (D3.8) |
| Backup restore test | D0.11 | The database every station writes |
| Deploy drift | D0.12 | Deploy rails (D4.10, D5.9) |
| Config and secrets | D0.13 | Every station's setup |
| Template approvals | D0.14 | Client-facing sends (D2 to D8, D12) |
| Honest numbers | D0.15 | Reports (D7.9, D8.1, the digest) |
| QA gauntlet (independent half) | D0.19 | The builder (D3.5, D4.7, D5.5) |
| Front Desk config | D0.20 | Client agents (D6) |
| Vendor cost audit | D7.10 | Teardowns (D6.6), domains (D12) |
| Suppression re-check before send | D1.2 | Outreach (D2.4) and the outbox flush (D0.17) |

## 12. Data: tables

Existing: `profiles`, `requests`, `request_messages`, `business_settings`, `client_files`,
`activity_log`, `analytics_*`, `health_checks`, `unmatched_payments`, `stripe_events`, `fleet_*`,
`outbox`, `autopilot_*`, `vendor_*`, `admin_*`, `team_members`, `conversations`, `messages`.

New (one migration file per phase, `supabase/migration-orchestra-*.sql`, all with row-level security,
admin read only unless stated):

| Table | Holds |
|---|---|
| `orchestra_events` | Triggers waiting for or claimed by dispatch |
| `orchestra_items` | Every in-flight item and its one state |
| `audit_log` | Every outbound action and gate decision (append-only) |
| `owner_decisions` | QUICK BREAKDOWNs, options, payload hash, the choice |
| `gate_overrides` | Tightened gates (automatic to owner only) |
| `template_approvals` | Approved template id, version, content hash |
| `incidents` | What broke, severity, opened and closed |
| `digests` | One row per digest sent |
| `prospects`, `prospect_checks`, `suppression` | Lead engine |
| `outreach_campaigns`, `outreach_sends`, `outreach_messages` | Outreach |
| `inquiries` | Sales conversion |
| `builds` | Previews, client builds, fixes: site, deploy, digest, QA, round, approval, publish, rollback point |
| `form_routes` | Client form routing (form-owners.js stays as seed and fallback) |
| `leads` | Every client-site submission, classified |
| `calls` | Front Desk calls per client |
| `payments`, `cost_lines`, `money_reports` | Money |
| `value_reports`, `risk_flags` | Retention |
| `content_items` | Marketing queue |
| `briefs`, `decisions` | Research |

## 13. Spend: checks that cost money (listed, capped, waiting for approval)

**Tests never spend.** Every vendor (Stripe, Retell, Resend, Netlify, Porkbun, the builder, any model)
is a fake in tests. No test places a call, sends an email to a person, charges a card, deploys, or
sends outreach. The suite asserts this: the fakes throw if a real network call is attempted.

Production checks and actions that cost money, none of which run until Nick approves the line:

| # | What | Why it costs | Proposed cap |
|---|---|---|---|
| S1 | The builder and QA runner (an AI model building previews and fixes, a headless browser for screenshots) | Model usage per build; runner minutes beyond the free allowance | Per-build cap and a monthly cap in settings; the builder reports its cost per job; stop and ask at the cap |
| S2 | Reply triage, findings drafts, memos and content drafts written by a model | Model usage | Monthly cap; rules-only fallback when the cap is hit |
| S3 | Front Desk activation: buying a client's number | Retell's monthly number fee | Only on Nick's tap (X2); never in tests; the standing rule "do not buy another number" holds for Sunstead's own line |
| S4 | Client call minutes | Retell per-minute | The client's plan pays; D0.10 watches the balance |
| S5 | A real backup restore into a scratch Supabase project | A temporary project's compute | Monthly, deleted after the check, only when approved; the free export check (D0.11) runs meanwhile |
| S6 | The weekly probe through each client site's real form | Uses the form host's monthly submission quota per site (the free tier is small) | Weekly, one per site; the daily direct probe is free |
| S7 | Probe and QA emails | Count toward the email provider's monthly quota | Sent to the provider's test address, not to a person; daily cap in settings |
| S8 | Draft deploys, scheduled functions, function calls | Within Netlify's plan allowance (to verify against the plan) | D7.11 records usage; alert at 80% of the plan |
| S9 | Domain purchases | Registrar fee | Only on Nick's tap (X3) |

Spend in this step (writing the map): **$0**. No vendor was called.

## 14. Decisions needed from Nick

Recommendation first in each. The build can start on phase 1 (section 16) without any of these; each
decision is needed before the phase that uses it.

1. **Where the builder runs.** Recommend GitHub Actions on this repository (the code is already here;
   each run is logged; free minutes cover early volume), with Nick's HQ machine as the alternative.
   Either way it uses a model (spend S1) and needs a cap.
2. **Front Desk minute caps.** The catalog has none, and I can't invent one. Until one is added to the
   catalog, D6.4 tracks minutes without cap alerts.
3. **Tax set-aside rate.** Not on file. The money report shows "rate not set" until it is.
4. **Cold outreach basics.** The postal address for the email footer (required for commercial email),
   the sending inbox provider and domains, the daily send cap per inbox.
5. **GA4 on client sites.** Today client sites use Sunstead's own tracker, and the GA tag in CLAUDE.md is
   for Sunstead's pages. The brief asks for GA4 installed and verified on every client build. Who
   creates each client's GA4 property and where the measurement ID comes from: recommend Nick creates it
   in his Google account and the ID is a field in the client's details form.
6. **Owner email inventory.** Today these reach hello@ one by one: new signup, new request, request
   comment, preview approved, tweaks asked, new message, unmatched payment, demo call summary with
   transcript (asked for on Dec 7), cost audit, Front Desk teardown failure. Under the orchestra they
   move into the digest. Recommend keeping the demo-call transcript emails until Nick says otherwise,
   and moving the rest.
7. **Exceptions and urgent alerts between digests.** Recommend: decisions wait for the digest (and the
   admin view) unless a client is waiting on them; urgent breakage (D0.6) is sent at once.
8. **Pause exemptions.** "The pause halts every outbound action" meets CLAUDE.md's "lead alerts are
   never held". Recommend keeping client lead alerts and alerts to Nick flowing during a pause.
9. **Exceptions the standing rules already imply.** Confirm each: switching Autopilot on for a real
   client (CLAUDE.md); the free site-check findings reply (a sales reply in Nick's name; recommend
   owner tap); data and deletion requests (recommend owner tap).
10. ~~**A client whose last payment failed.**~~ Decided Dec 17, 2026: after 14 days unpaid plan services pause
    by themselves (the site and form alerts stay on); after 30 days the plan may be cancelled, by the owner only,
    with one confirmed press. The site is never taken down by a machine.
11. **Outreach cadence.** Bump days (proposed day 3 and day 7) and whether each day's bump batch needs
    its own tap (recommended, as the brief reads) or the campaign launch tap covers them.
12. ~~**"Up to 2 small updates a month."**~~ Decided Dec 7: the published copy wins. Up to 2 small updates
    a month on every plan, fixes never count, a third waits for next month and the client is told. "One
    open request at a time" is not published, so it is not enforced; Nick can publish it to turn it on.
13. **Starting plan billing at go-live automatically** (D7.1). Recommend automatic: it follows the terms
    the client bought, and no money moves until the free month ends.
14. **Existing templates.** Recommend treating templates already in live use as approved, and gating
    every new one and the Autopilot lead emails (never sent to a real lead yet) on first use.
15. **Retell low balance.** If Retell's API doesn't give the balance, recommend a monthly budget in
    settings plus Retell's own auto-recharge.
16. **A Netlify token for client sites** in the Netlify environment (`NETLIFY_AUTH_TOKEN`), used only by
    the deploy rails and site setup.
17. **Asking clients for a review of Sunstead** (D8.3): yes or no, and the review link.
18. **A failed post-deploy check.** Recommend automatic one-step rollback to what the client had before,
    plus an alert. The alternative is to hold and alert, leaving the failing version live.

## 15. Broken or missing in the live system today (found while mapping)

1. ~~**Site checks never tell anyone.**~~ Fixed Dec 7: two failed checks open an incident in the admin exception queue. `health-check-run` records every 6 hours, but nothing alerts
   when a client's site is down. Core sells "a daily automatic site check". (D11.4)
2. ~~**No record of Core clients' leads.**~~ Fixed Dec 7: every submission is stored and classified. `form-forward` emails each lead and stores nothing (only
   Autopilot businesses get a lead row). The "lead count every month" Core promises has no data in this
   codebase; the only count is what HQ pushes into the Fleet view. (D11.2)
3. ~~**No monthly client report exists.**~~ Fixed Dec 7: built on the 1st, in the portal and (with `REPORTS_EMAIL=on`) by email. (D8.1)
4. ~~**The Autopilot chat assistant isn't built.**~~ Resolved Dec 7, 2026: the perk was cut from
   every page and catalog entry instead of being built. (D11.11)
5. ~~**The update allowance isn't enforced either way.**~~ Fixed Dec 7: up to 2 small updates a month, fixes never count, a third waits for next month and the client is told; enforced in `submit-request` and shown in the portal. "One open request at a time" is not published anywhere on the site, so it is not enforced (decision 12). The catalog says "Up to 2 small updates a
   month" for Core; the portal code calls plans unlimited, one open request at a time; the server
   enforces neither (submit-request takes any number of open requests). (decision 12)
6. **Stripe events go unheard.** Partly fixed Dec 7: paid and failed invoices, refunds and disputes are recorded and flagged once Nick adds those four event types to the Stripe webhook (trial ending is still unheard). The webhook handles four events. Failed payments, trials ending, paid
   invoices, refunds and disputes are invisible until a subscription ends. (D7.2 to D7.6)
7. **Build buyers without a portal account need a hand link.** Their payment lands in unmatched
   payments and waits for Nick. (D4.3, D7.8)
8. **A preview approval isn't tied to what was approved.** `preview_url` is a free-text link; what's
   behind it can change after the client approves; approval triggers nothing and the deploy is by
   hand. (section 5)
9. **Adding a client's form route is a code change plus a Sunstead site deploy** (`form-owners.js`).
   (D4.11, `form_routes`)
10. **Sunstead's own quote form isn't in the form routing and gets no automatic acknowledgement.** How
    `sunstead-inquiry` submissions reach Nick depends on notification settings in the Netlify dashboard,
    which aren't in code and couldn't be checked from here. (D3.1, D3.2)
11. **Fleet Pause isn't instant.** Each function caches the pause state for 15 seconds. (D0.3)
12. **Front Desk clients' Retell items are recorded by hand** in `vendor_resources`; if that's
    missed, the teardown and the cost audit can't see them. (D6.1)
13. **No GA4 on client sites** in any code (see decision 5).
14. **The known date-dependent test** ("snapshot: owner-only; 'take' writes one row per day…") still
    fails on some dates, as CLAUDE.md notes. Not chased.

Items struck through were fixed in the Dec 7 portal and admin build; the rest are unchanged.

## 16. Build phases, tests and the FIX-IT runbook

Each phase ships its stations, their tests (the full suite passing), its rows in `FIXIT.md`, and its
report: stations built, test counts, what is live and what is dark, spend (expected $0), anything
broken found. New stations ship dark: they run in dry-run until Nick switches each department on.

| Phase | Builds | Needs from section 14 |
|---|---|---|
| 1. The conductor | D0.1 to D0.6, D0.13 to D0.18; the outbound door, gates, audit log, decisions, digest, tap links; `form_routes` and D11.2 lead record; D11.4, D11.5; the registry test | 6, 7, 8, 14 |
| 2. Client service and deploy rails | D5.1 to D5.11, D0.19, D0.12, the deploy rails, the builder endpoints | 1, 12, 16, 18 |
| 3. Onboarding, billing and reports | D4.1 to D4.15, D7.1 to D7.11, D8.1 to D8.5, D12.1 to D12.8, D0.7 to D0.11 | 3, 5, 10, 13, 17 |
| 4. Leads, outreach and sales | D1.1 to D1.5, D2.1 to D2.8, D3.1 to D3.9 | 4, 9, 11 |
| 5. Front Desk ops, marketing, research | D6.1 to D6.6, D0.20, D9.1 to D9.4, D10.1 to D10.4 | 2, 15 |

**Tests per station:** the happy path; each self-check failing; the gate (automatic, owner, locked);
pause (held, then released in order); dry-run (nothing leaves); the audit row written; idempotency
(the same trigger twice does the work once); and for every client-facing send, the template-approval
gate. No test reaches a real vendor.

**FIX-IT runbook** (`FIXIT.md`, starting in phase 1): one entry per subsystem with the symptom, where to
look (file, table, log line, admin view), and the likely causes. Phase 1 writes the entries for what
already exists (form-forward, stripe-webhook, retell-webhook, Fleet Pause and the outbox, Autopilot,
health checks, analytics, the cost audit, the Sunstead site deploy) and for the conductor itself; each
later phase adds its own.
