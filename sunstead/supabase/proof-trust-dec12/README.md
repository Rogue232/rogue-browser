# Trust build proof (Dec 12, 2026)

Proves three things on the real database and the live portal:

1. Client A can't read or change Client B's leads, calls, files or billing, and the other way round.
2. Consent is recorded: a signup without the Terms box is refused, a signup with it writes a consent
   record, and accepting updated Terms writes another.
3. Two-step sign-in works: turning it on, backup codes stored only as hashes, and five wrong codes
   pausing sign-in.

You run everything. No key or token leaves your hands. Paste each result back.

**Emails.** The test accounts use Resend's test addresses (`delivered+…@resend.dev`). Resend accepts
those emails and delivers them to no one, so the signup confirmation, the welcome and the sign-in pause
notice reach nobody. The one real email: creating each account sends you the usual "new signup" note at
hello@ (to you only).

**Order.** Step 0 comes before the deploy. Everything else comes after it.

---

## Step 0, before the deploy: the migration

Supabase → SQL editor → new query → paste all of `supabase/migration-trust-dec12.sql` → Run.
It ends with one row. Expect `public_tables_without_rls` = 0, `admin_two_step_required` = off and
`client_read_policies` = 2. Paste the row back.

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

SQL editor → paste `proof-2-isolation.sql` → Run. Paste the whole result: 37 rows, one per check, each
showing who was signed in, the exact query, what should happen, what did, and `pass`. Every row should
say `true`. It changes nothing that stays: every check runs inside a block that undoes itself.

Run it before step 4. It refuses to run once Client A has two-step sign-in, because its "password only"
checks would no longer mean anything.

## Step 4: the portal, on your phone (about 3 minutes)

**a. Signup.** Open `sunsteadstudio.com/portal/signup.html`. Fill it in with any business name, the
email `delivered+sunstead-proof-signup@resend.dev` and a test password. Leave **I agree to the Terms of
Service and Privacy Policy** unticked and press Create account: it should stop you and say why. Tick it,
leave the portfolio box as you like, and create the account. You'll see "Check your email" (the email
goes to Resend's test inbox).

**b. Accept and turn on two-step sign-in.** Sign in at `sunsteadstudio.com/portal/` as Client A. The
banner says the Terms and Privacy Policy changed: tick the box and press Accept. The portal then offers
two-step sign-in ("Protect your account with a code"): press **Set it up now** (if you closed it:
Account → Security → Turn on). Add it to your authenticator app (on a phone: "Open my authenticator
app", or "Copy setup key"), type the 6-digit code, and on the backup codes screen tick "I saved my
backup codes" and press Done. (They're test codes; you don't need to keep them.)

**c. Five wrong codes.** Sign out. Sign in as Client A again with the right password. On "Enter your
code", type `000000` five times. The fifth answer says sign-in is paused for 15 minutes.

**d. Clear the pause.** Owner view → Security → Sign-in pauses: Client A is listed. Press **Clear**.

## Step 5: what the portal wrote

SQL editor → paste `proof-3-evidence.sql` → Run. Paste the result: the consent records (wording,
versions, time, where it happened, the browser, the IP address with its last part hidden), the versions
on each account, Client A's authenticator, the backup codes as stored (10 hashes, never the codes), the
five wrong codes, the pause and its clearing, and the audit log entries.

## Step 6: clean up

1. Delete the "Sunstead Studio" entry for `delivered+sunstead-proof-a…` from your authenticator app.
2. SQL editor → paste `proof-4-cleanup.sql` → Run. It removes the three test accounts, their data and
   the proof's helper functions. Paste the result: every count should be 0 and the last column `true`.

The audit log keeps its record of the proof (nothing can delete from it; its sign-in entries age out
after 30 days like everyone's).

---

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
