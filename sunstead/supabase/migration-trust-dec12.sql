-- Trust build (Dec 12, 2026): consent records, Terms/Privacy versions, two-step sign-in backup codes,
-- sign-in attempt limits, clients reading their own leads and calls, account deletion, retention.
-- Run once in the Supabase SQL editor, after every earlier migration, BEFORE the deploy that ships the
-- trust build. Safe to re-run. supabase/schema.sql carries the same statements for a fresh install.
--
-- Who writes what: every table here is written only by server functions (the service role). Clients
-- read their own consent records, deletion requests, leads and calls through Row Level Security;
-- admins read everything. Backup codes and sign-in attempts are never readable from the browser.
--
--   1. handle_new_user          signup can no longer choose its own account type
--   2. profiles                 accepted Terms/Privacy versions, portfolio permission, 2FA nudge date
--   3. consent_records          one row per acceptance (signup, checkout, form, reaccept); append-only
--   4. mfa_backup_codes         ten one-time codes per account, scrypt-hashed
--   5. auth_attempts/auth_locks password and code attempts; cooldowns per account and per IP
--   6. leads, calls             clients read their own rows; leads.source; calls.media_purged_at
--   7. form_routes.consent_line the consent line shown on a client's form (recorded with each lead)
--   8. deletion_requests        account deletion: export window, deletion date, status
--   9. audit_log                still append-only, with two narrow exceptions (see the function)
--  10. privacy_purge()          the daily retention run (sign-in records after 30 days)
--  11. app_settings, is_admin() admin two-step requirement: a setting, OFF until the owner turns it on
--  12. mfa_ok() + policies      an account with two-step sign-in reads nothing without the code (every
--                               public table and the request-files bucket, enforced by the database)
--  13. auth_step_ups            a fresh code or password before email, password, billing, export, deletion
--  14. sync_profile_email       a confirmed sign-in email change updates the profile

-- ---------------------------------------------------------------
-- 1. Signup: the browser no longer decides the account type
-- ---------------------------------------------------------------
-- Before: a direct signup call carrying data.comp = 'true' created a complimentary account. User
-- metadata is written by whoever signs up, so it can't grant anything. Complimentary accounts are
-- made only by admin-account (service role), which sets account_type itself after the invite.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email, business_name, owner_first_name, phone, domain, account_type)
  values (
    new.id,
    new.email,
    left(coalesce(new.raw_user_meta_data->>'business_name', ''), 200),
    left(coalesce(new.raw_user_meta_data->>'owner_first_name', ''), 100),
    left(nullif(new.raw_user_meta_data->>'phone', ''), 40),
    left(nullif(new.raw_user_meta_data->>'domain', ''), 200),
    'free'
  )
  on conflict (id) do nothing;
  return new;
end $$;

-- ---------------------------------------------------------------
-- 2. profiles: what the account has agreed to
-- ---------------------------------------------------------------
alter table public.profiles add column if not exists terms_version_accepted   text;
alter table public.profiles add column if not exists privacy_version_accepted text;
alter table public.profiles add column if not exists legal_accepted_at        timestamptz;
alter table public.profiles add column if not exists portfolio_ok             boolean;
alter table public.profiles add column if not exists mfa_nudged_at            timestamptz;

-- Client-editable columns only. The new columns change only through server functions.
create or replace function public.guard_profile_update() returns trigger
language plpgsql as $$
begin
  -- current_user is the role running the update: the API roles are guarded; database-side updates
  -- (the email sync trigger below, the SQL editor) are not.
  if auth.role() = 'service_role' or public.is_admin() or current_user not in ('authenticated', 'anon') then
    return new;
  end if;
  if new.id <> old.id
     or new.email <> old.email
     or new.is_admin <> old.is_admin
     or new.account_type <> old.account_type
     or new.plan is distinct from old.plan
     or new.plan_status <> old.plan_status
     or new.pending_plan is distinct from old.pending_plan
     or new.build is distinct from old.build
     or new.founding_five <> old.founding_five
     or new.locked_rate_cents is distinct from old.locked_rate_cents
     or new.stripe_customer_id is distinct from old.stripe_customer_id
     or new.stripe_subscription_id is distinct from old.stripe_subscription_id
     or new.next_billing_date is distinct from old.next_billing_date
     or new.terms_version_accepted is distinct from old.terms_version_accepted
     or new.privacy_version_accepted is distinct from old.privacy_version_accepted
     or new.legal_accepted_at is distinct from old.legal_accepted_at
     or new.portfolio_ok is distinct from old.portfolio_ok
     or new.mfa_nudged_at is distinct from old.mfa_nudged_at then
    raise exception 'That setting is managed by Sunstead. Email us to change it.';
  end if;
  new.updated_at = now();
  return new;
end $$;

-- ---------------------------------------------------------------
-- 3. consent_records: one row per acceptance, written by the server
-- ---------------------------------------------------------------
-- No foreign keys on purpose: a consent record outlives a deleted account (Privacy: "records of what
-- was agreed are kept with billing records"). Append-only, except removal after 7 years.
create table if not exists public.consent_records (
  id              bigint generated always as identity primary key,
  at              timestamptz not null default now(),
  business_id     uuid,                          -- the client account (profiles.id)
  user_id         uuid,                          -- the person who agreed (auth user)
  email           text,
  surface         text not null check (surface in ('signup','checkout','form','reaccept')),
  terms_version   text,                          -- netlify/lib/legal.js versions, e.g. 2026-12-12
  privacy_version text,
  consent_text    text not null,                 -- the checkbox or form line, word for word
  portfolio_ok    boolean,                       -- signup only: the optional portfolio checkbox
  ip              text,
  user_agent      text,
  source_ref      text                           -- a Stripe checkout session id, a lead id
);
create index if not exists consent_records_business_idx on public.consent_records (business_id, at desc);
create unique index if not exists consent_records_source_ref_uniq on public.consent_records (surface, source_ref);
alter table public.consent_records enable row level security;
drop policy if exists "read own consent records" on public.consent_records;
create policy "read own consent records" on public.consent_records
  for select using (public.can_access_business(business_id));

create or replace function public.consent_records_append_only() returns trigger
language plpgsql as $$
begin
  if tg_op = 'DELETE' and old.at < now() - interval '7 years' then
    return old;
  end if;
  raise exception 'consent_records is append-only';
end $$;
drop trigger if exists consent_records_no_update on public.consent_records;
create trigger consent_records_no_update before update or delete on public.consent_records
  for each row execute function public.consent_records_append_only();

-- ---------------------------------------------------------------
-- 4. mfa_backup_codes: ten one-time codes per account, hashed
-- ---------------------------------------------------------------
-- code_hash is scrypt$<salt>$<hash> (netlify/lib/mfa.js). The codes themselves are shown once and
-- never stored. No policies: only the service role reads or writes this table.
create table if not exists public.mfa_backup_codes (
  id         bigint generated always as identity primary key,
  user_id    uuid not null references auth.users (id) on delete cascade,
  code_hash  text not null,
  created_at timestamptz not null default now(),
  used_at    timestamptz
);
create index if not exists mfa_backup_codes_user_idx on public.mfa_backup_codes (user_id) where used_at is null;
alter table public.mfa_backup_codes enable row level security;

-- ---------------------------------------------------------------
-- 5. Sign-in attempts and cooldowns (netlify/lib/auth-guard.js)
-- ---------------------------------------------------------------
-- account_key is a SHA-256 of the lower-cased email, so attempts at an address that has no account
-- are limited the same way without storing what was typed. Deleted after 30 days (privacy_purge).
create table if not exists public.auth_attempts (
  id          bigint generated always as identity primary key,
  at          timestamptz not null default now(),
  kind        text not null check (kind in ('password','totp','backup','step_up')),
  account_key text not null,
  user_id     uuid,
  ip          text,
  ok          boolean not null
);
create index if not exists auth_attempts_account_idx on public.auth_attempts (account_key, at desc);
create index if not exists auth_attempts_ip_idx on public.auth_attempts (ip, at desc);
alter table public.auth_attempts enable row level security;

-- One row per paused key: 'acct:<account_key>' or 'ip:<ip>'. level escalates 15 min -> 1 h -> 4 h.
create table if not exists public.auth_locks (
  lock_key     text primary key,
  label        text,                           -- the account's email, or the IP, for the admin view
  locked_until timestamptz not null,
  level        integer not null default 1 check (level between 1 and 10),
  locked_at    timestamptz not null default now(),
  cleared_at   timestamptz,
  cleared_by   text
);
alter table public.auth_locks enable row level security;
drop policy if exists "admin reads auth locks" on public.auth_locks;
create policy "admin reads auth locks" on public.auth_locks for select using (public.is_admin());

-- ---------------------------------------------------------------
-- 6. leads and calls: clients read their own rows
-- ---------------------------------------------------------------
-- Form leads and phone leads stay in their own tables and are never added together (CLAUDE.md).
-- source says where a lead row came from; today every row is a website form.
alter table public.leads add column if not exists source text not null default 'form';
do $$ begin
  alter table public.leads add constraint leads_source_check check (source in ('form','phone'));
exception when duplicate_object then null; end $$;
drop policy if exists "client reads own leads" on public.leads;
create policy "client reads own leads" on public.leads
  for select using (public.can_access_business(business_id));

-- Recordings and full transcripts are deleted after 90 days; the call record stays for the reports.
alter table public.calls add column if not exists media_purged_at timestamptz;
drop policy if exists "client reads own calls" on public.calls;
create policy "client reads own calls" on public.calls
  for select using (public.can_access_business(business_id));

-- ---------------------------------------------------------------
-- 7. form_routes: the consent line on a client's form
-- ---------------------------------------------------------------
-- Set in the admin view once the line is live on the client's form. From then on every lead from that
-- form gets a consent record (surface 'form') with the line word for word.
alter table public.form_routes add column if not exists consent_line text;

-- ---------------------------------------------------------------
-- 8. deletion_requests: an owner deleting their account
-- ---------------------------------------------------------------
-- No foreign keys: the row records a deletion that removes the account it points at.
create table if not exists public.deletion_requests (
  id            uuid primary key default gen_random_uuid(),
  business_id   uuid not null,
  user_id       uuid not null,
  email         text not null,
  business_name text,
  requested_at  timestamptz not null default now(),
  plan_ends_at  timestamptz not null,           -- the site stays up and billing stops here
  export_until  timestamptz not null,           -- plan_ends_at + 30 days
  delete_after  timestamptz not null,           -- plan_ends_at + 60 days
  status        text not null default 'scheduled' check (status in ('scheduled','cancelled','deleted','failed')),
  cancelled_at  timestamptz,
  deleted_at    timestamptz,
  detail        text
);
create unique index if not exists deletion_requests_one_open on public.deletion_requests (business_id) where status = 'scheduled';
create index if not exists deletion_requests_due_idx on public.deletion_requests (status, delete_after);
alter table public.deletion_requests enable row level security;
drop policy if exists "read own deletion requests" on public.deletion_requests;
create policy "read own deletion requests" on public.deletion_requests
  for select using (public.can_access_business(business_id));

-- ---------------------------------------------------------------
-- 9. audit_log: append-only, with two narrow exceptions
-- ---------------------------------------------------------------
--   a. Deleting an account sets business_id to null on its audit rows (the foreign key's own action).
--      Before this, that update was refused and no account with audit rows could be deleted.
--   b. Sign-in records (station AUTH) are deleted after 30 days (Privacy: "sign-in records: 30 days").
-- Nothing else can change or remove a row.
create or replace function public.audit_log_append_only() returns trigger
language plpgsql as $$
begin
  if tg_op = 'UPDATE' and old.business_id is not null and new.business_id is null
     and (to_jsonb(new) - 'business_id') = (to_jsonb(old) - 'business_id') then
    return new;
  end if;
  if tg_op = 'DELETE' and old.station = 'AUTH'
     and old.kind in ('auth.login', 'auth.login_failed', 'auth.locked', 'auth.mfa_verified', 'auth.mfa_failed')
     and old.at < now() - interval '30 days' then
    return old;
  end if;
  raise exception 'audit_log is append-only';
end $$;

-- ---------------------------------------------------------------
-- 10. privacy_purge(): sign-in records after 30 days (run daily by privacy-run)
-- ---------------------------------------------------------------
create or replace function public.privacy_purge() returns jsonb
language plpgsql security definer set search_path = public as $$
declare n_attempts integer; n_locks integer; n_log integer;
begin
  delete from public.auth_attempts where at < now() - interval '30 days';
  get diagnostics n_attempts = row_count;
  delete from public.auth_locks where locked_until < now() - interval '30 days';
  get diagnostics n_locks = row_count;
  delete from public.audit_log
   where station = 'AUTH'
     and kind in ('auth.login', 'auth.login_failed', 'auth.locked', 'auth.mfa_verified', 'auth.mfa_failed')
     and at < now() - interval '30 days';
  get diagnostics n_log = row_count;
  return jsonb_build_object('auth_attempts', n_attempts, 'auth_locks', n_locks, 'signin_log', n_log);
end $$;
revoke all on function public.privacy_purge() from public, anon, authenticated;

-- ---------------------------------------------------------------
-- 11. app_settings + is_admin(): the admin two-step requirement
-- ---------------------------------------------------------------
-- 'admin_mfa_required' starts 'off'. The owner turns it on in Admin -> Security once their own account
-- has two-step sign-in and saved backup codes (admin-account refuses to turn it on otherwise). When it
-- is on, an admin session without the code (aal1) is not an admin, here and in every server function.
create table if not exists public.app_settings (
  key        text primary key,
  value      text not null,
  updated_at timestamptz not null default now(),
  updated_by text
);
alter table public.app_settings enable row level security;
drop policy if exists "admin reads app settings" on public.app_settings;
create policy "admin reads app settings" on public.app_settings for select using (public.is_admin());
insert into public.app_settings (key, value) values ('admin_mfa_required', 'off') on conflict (key) do nothing;

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select is_admin from public.profiles where id = auth.uid()), false)
     and (coalesce((select value from public.app_settings where key = 'admin_mfa_required'), 'off') <> 'on'
          or coalesce(auth.jwt()->>'aal', '') = 'aal2');
$$;

-- ---------------------------------------------------------------
-- 12. mfa_ok(): two-step sign-in is enforced by the database
-- ---------------------------------------------------------------
-- Without this, a password-only session (aal1) of an account that has two-step sign-in could still read
-- its data straight from the API. mfa_ok() is true for an aal2 session, or for an account with no
-- verified authenticator. A restrictive policy ANDs it onto every other policy.
create or replace function public.mfa_ok() returns boolean
language sql stable security definer set search_path = public, auth as $$
  select coalesce(auth.jwt()->>'aal', 'aal1') = 'aal2'
      or not exists (select 1 from auth.mfa_factors f where f.user_id = auth.uid() and f.status = 'verified');
$$;

-- Adds the policy to every public table with row level security. Re-run it after creating a table:
--   select public.enforce_mfa_policies();
create or replace function public.enforce_mfa_policies() returns integer
language plpgsql as $$
declare t record; n integer := 0;
begin
  for t in select tablename from pg_tables where schemaname = 'public' and rowsecurity loop
    execute format('drop policy if exists "two-step sign-in when enrolled" on public.%I', t.tablename);
    execute format('create policy "two-step sign-in when enrolled" on public.%I as restrictive for all to authenticated using ((select public.mfa_ok())) with check ((select public.mfa_ok()))', t.tablename);
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public.enforce_mfa_policies() from public, anon, authenticated;
select public.enforce_mfa_policies();

drop policy if exists "two-step sign-in when enrolled" on storage.objects;
create policy "two-step sign-in when enrolled" on storage.objects
  as restrictive for all to authenticated
  using ((select public.mfa_ok())) with check ((select public.mfa_ok()));

-- ---------------------------------------------------------------
-- 13. auth_step_ups: a fresh check before sensitive actions
-- ---------------------------------------------------------------
-- Written by account-security after a correct code (accounts with two-step) or password (accounts
-- without). Email change, password change, billing, export and deletion need one from the last
-- 10 minutes. Server only.
create table if not exists public.auth_step_ups (
  user_id uuid primary key references auth.users (id) on delete cascade,
  method  text not null check (method in ('totp','password')),
  until   timestamptz not null
);
alter table public.auth_step_ups enable row level security;
select public.enforce_mfa_policies();

-- ---------------------------------------------------------------
-- 14. sync_profile_email: a confirmed sign-in email change reaches the profile
-- ---------------------------------------------------------------
create or replace function public.sync_profile_email() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.email is distinct from old.email and new.email is not null then
    update public.profiles set email = new.email where id = new.id;
  end if;
  return new;
end $$;
drop trigger if exists on_auth_user_email_changed on auth.users;
create trigger on_auth_user_email_changed after update of email on auth.users
  for each row execute function public.sync_profile_email();

-- ---------------------------------------------------------------
-- Check: what the migration left in place (the result to paste back)
-- ---------------------------------------------------------------
select
  (select count(*) from pg_policies where policyname = 'two-step sign-in when enrolled') as tables_under_two_step_rule,
  (select count(*) from pg_tables where schemaname = 'public' and not rowsecurity) as public_tables_without_rls,
  (select value from public.app_settings where key = 'admin_mfa_required') as admin_two_step_required,
  (select count(*) from pg_policies where tablename in ('leads', 'calls') and policyname like 'client reads own%') as client_read_policies;
