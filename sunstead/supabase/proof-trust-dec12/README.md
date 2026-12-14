# Trust build proof (Dec 12, 2026; updated Dec 13 for the finish run)

Proves four things on the real database and the live portal:

1. Client A can't read or change Client B's leads, calls, files or billing, and the other way round.
   Since Dec 13 that includes the new tables (previews, the email log, the limit counters, the block
   list) and the charge date on a client's own account.
2. Consent is recorded: accepting updated Terms writes a consent record with the wording, the versions,
   the time and where it happened.
3. Two-step sign-in works: turning it on, backup codes stored only as hashes, and five wrong codes
   pausing sign-in.
4. The limits trigger: a fourth password reset for one address inside an hour is refused, and the
   Owner view shows it.

You run everything. No key or token leaves your hands. Paste each result back.

**Emails.** The test accounts use Resend's test addresses (`delivered+…@resend.dev`). Resend accepts
those emails and delivers them to no one, so the reset emails and the sign-in pause notice reach nobody.
The real emails all go to hello@ and to nobody else: creating each account in the dashboard sends you a
"New account to check" note (the account was made outside checkout, which is exactly what that note is
for), and the pause sends its usual notice.

**Order.** Step 0 comes before the deploy. Everything else comes after it.

---

## Step 0, before the deploy: the two migrations

Supabase → SQL editor → new query, twice, in this order. Each ends with one row: paste both rows back.

1. All of `supabase/migration-trust-dec12.sql` → Run. Expect `public_tables_without_rls` = 0,
   `admin_two_step_required` = off and `client_read_policies` = 2.
2. All of `supabase/migration-finish-dec13.sql` → Run. Expect `profile_columns_added` = 2,
   `new_tables_with_rls` = 11, `fleet_rules_in_place` = 3, `email_fact_columns_added` = 14, `leads_allow_other` = true,
   `public_tables_without_rls` = 0 and `profile_guard_is_allowlist` = true.
   `paid_plans_without_go_live_date` is a count to act on, not a pass or fail: each one is a paying
   client with no go-live date yet (Owner view → that client → Setup → Mark live).

Both are safe to run twice.

## Step 1: two test accounts (Supabase dashboard, no email)

Authentication → Users → **Add user** → **Create new user**, twice:

| Account | Email | Password |
|---|---|---|
| PROOF Client A | `delivered+sunstead-proof-a@resend.dev` | any test password you choose |
| PROOF Client B | `delivered+sunstead-proof-b@resend.dev` | any test password you choose |

Tick **Auto Confirm User** both times. That's the admin API: no confirmation email is sent.

## Step 2: name them and give each one data

SQL editor → paste `proof-1-setup.sql` → Run. Paste the result (two rows, with each account's id and
row counts).

## Step 3: the isolation check

SQL editor → paste `proof-2-isolation.sql` → Run. Paste the whole result: 78 rows, one per check, each
showing who was signed in, the exact query, what should happen, what did, and `pass`. Every row should
say `true`. It changes nothing that stays: every check runs inside a block that undoes itself.

Twenty-nine of the rows, just before the last one, are the Dec 13 and Dec 14 checks: a client (or a
signed-out visitor) reads nothing from the previews, the email log, the limit counters, the block list,
the Google profile records, the stop switches or the run log, can't write to any of them (so a client
can never mark their own Google profile connected, release a stop switch, or add a passing Autopilot
activation run), and can't change their own charge date, go-live date, plan, rate, account type or
Stripe customer, while their phone number still saves.

Twelve more, after those, are the Fleet's (Dec 14): a client (or a signed-out visitor) reads nothing
from Fleet Pause, the held-email outbox, the vulnerability board or the Google review drafts, can't
flip the pause, can't mark a vulnerability verified, and can't add an "approved" review reply. Two of
the twelve are rules the database keeps even for the owner: a vulnerability can't be closed without
saying how it was verified, and a review reply can't be marked posted when nobody approved it.

If the finish migration hasn't run you get 39 rows instead, two of them saying the Dec 13 checks and
the Fleet checks were skipped: run step 0.2 and repeat.

Run it before step 4. It refuses to run once Client A has two-step sign-in, because its "password only"
checks would no longer mean anything.

## Step 4: the portal, on your phone (about 4 minutes)

**a. Signup is closed.** Open `sunsteadstudio.com/portal/signup.html`. It says "Your account starts at
checkout." and offers no form: since Dec 13 an account is made by a paid checkout, never by a signup
page. (Consent at purchase is the Terms box inside Stripe's checkout, recorded by the payment webhook;
that is proven by the real-card test in the hand-back, not here. Step b proves consent recording.)

**b. Accept and turn on two-step sign-in.** Sign in at `sunsteadstudio.com/portal/` as Client A. The
banner says the Terms and Privacy Policy changed: tick the box and press Accept. The portal then offers
two-step sign-in ("Protect your account with a code"): press **Set it up now** (if you closed it:
Account → Security → Turn on). Add it to your authenticator app (on a phone: "Open my authenticator
app", or "Copy setup key"), type the 6-digit code, and on the backup codes screen tick "I saved my
backup codes" and press Done. (They're test codes; you don't need to keep them.)

**c. Five wrong codes.** Sign out. Sign in as Client A again with the right password. On "Enter your
code", type `000000` five times. The fifth answer says sign-in is paused for 15 minutes.

**d. Clear the pause.** Owner view → Security → Sign-in pauses: Client A is listed. Press **Clear**.

**e. The reset limit.** Sign out. On the sign-in page press **Forgot your password?**, type Client B's
address (`delivered+sunstead-proof-b@resend.dev`) and send it four times. The first three say a link
is on its way. The fourth says "That's a lot of reset requests. Try
again in …" with the wait. Then Owner view → Security → Limits → "Hit in the last 24 hours": the refusal
is listed with your connection. (Limit: 3 an hour and 6 a day per address, 5 an hour and 20 a day per
connection. Don't press Block on your own connection: the portal refuses that anyway.)

**f. The accounts to check.** Still in Security: "New accounts to check" lists the two proof accounts,
because they were made in the dashboard and not by checkout. Leave them: step 6 removes them.

## Step 5: what the portal wrote

SQL editor → paste `proof-3-evidence.sql` → Run. Paste the result: the consent records (wording,
versions, time, where it happened, the browser, the IP address with its last part hidden), the versions
on each account, Client A's authenticator, the backup codes as stored (10 hashes, never the codes), the
five wrong codes, the pause and its clearing, and the audit log entries.

## Step 6: clean up

1. Delete the "Sunstead Studio" entry for `delivered+sunstead-proof-a…` from your authenticator app.
2. SQL editor → paste `proof-4-cleanup.sql` → Run. It removes the test accounts, their data and the
   proof's helper functions. Paste the result: every count should be 0 and the last column `true`.
   (The evidence and cleanup files still name a third address, `…proof-signup…`, from when signup was
   open. It matches nothing now and does no harm.)

The audit log keeps its record of the proof (nothing can delete from it; its sign-in entries age out
after 30 days like everyone's).

---

### Dry run on a stand-in database (Dec 13, 2026; again Dec 14)

Before handing this over, both migrations and steps 2, 3 and 6 were run on a throwaway local Postgres 16
with a stand-in for Supabase's `auth` schema. It is evidence that the SQL runs and the rules hold, not a
substitute for your run on the real database.

- Production path (the schema as it was before Dec 12, then both migrations): both check rows as
  listed in step 0; the finish migration run a second time ends clean.
- Step 3: 78 of 78 rows `true`, on the production path and on a fresh install from `schema.sql`
  (re-run Dec 14 with the twelve Fleet checks; with the trust migration only: 37 `true` and the two
  "skipped" rows). Before the Fleet checks it was 66 of 66
  (re-run Dec 14 with the four Google profile checks and the four stop-switch and run-log checks: a
  client can't read, change or add a `gbp_profiles` row, can't read or release a stop switch, and
  can't add a passing activation run).
- Tables without Row Level Security: 0 of 55 public tables, on both (0 of 58 once
  `migration-autopilot-dec6.sql` has run; its own check row reads 3, 0, true, true).
- Step 6: every count 0, last column `true`.

### What each check means, in short

- **Row Level Security** is the database's own rule for who sees which rows. The website's API always
  runs as the signed-in person, so these rules apply to every request from every browser.
- **aal1 / aal2**: a session signed in with a password only (aal1), or with the password and the
  6-digit code (aal2). An account with two-step sign-in reads nothing at aal1, even through the API
  directly (checks 33 and 34).
- **Billing**: invoices (`payments`) are readable only by the owner account, and a client's own row
  in `profiles` is the only profile they can read, so Client A never sees Client B's Stripe customer.
  The billing portal button opens Stripe only for the signed-in client's own customer, after a fresh
  code or password.
- **Limits**: every action that sends an email or writes a request is counted per account, per
  address or per connection, and refused past its limit with the wait. The whole list is one file,
  `netlify/lib/abuse.js`, and Owner view → Security → Limits → "Every limit" shows it as it runs.
