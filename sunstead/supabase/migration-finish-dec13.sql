-- Sunstead Studio: the finish run (Dec 13, 2026).
-- Run once in the Supabase SQL editor, top to bottom, AFTER migration-trust-dec12.sql. Safe to re-run.
-- The last statement returns one row: paste it back so the result can be checked.
--
--   1. profiles                 go_live_at (the one go-live moment) and billing_interval (month or year)
--   2. guard_profile_update()   clients may edit four columns; every other column is server-managed
--   3. previews                 a free sales preview: who it is for, what it would cost, approve or change
--   4. rate_events, ip_blocks   request counts per endpoint and the block list (abuse protection)
--   5. privacy_purge()          also removes request counts after 30 days
--   6. clients already live      keep the dates they had (run on an existing database only)
--   7. email_sends + facts      one send per event for the approved emails; what was bought, how the
--                               domain is held, cancellation dates, onboarding items (email pack v3.6)
--   8. gbp_profiles             the Google Business Profile card: confirmed details, the client's two
--                               ticks, and Sunstead's own confirmation of Manager access

-- ---------------------------------------------------------------
-- 1. profiles: the go-live moment and the billing interval
-- ---------------------------------------------------------------
-- go_live_at is written once, by the owner's "Mark live" action. trial_ends_at is set in the same
-- action (and on the Stripe subscription), and from then on it is both the first monthly charge
-- (Core, Autopilot) and the refund deadline. It is never set at checkout and never cleared.
alter table public.profiles add column if not exists go_live_at timestamptz;
alter table public.profiles add column if not exists billing_interval text not null default 'month';
do $$ begin
  alter table public.profiles add constraint profiles_billing_interval_check check (billing_interval in ('month', 'year'));
exception when duplicate_object then null; end $$;

-- ---------------------------------------------------------------
-- 2. guard_profile_update(): an allowlist, not a list of locked columns
-- ---------------------------------------------------------------
-- The Dec 12 version listed the locked columns and left out trial_ends_at and the portal add-on
-- columns, so a signed-in client could have changed their own refund deadline through the API.
-- Now only the four columns on the client's own Account form may change; any column added later
-- is server-managed without anyone remembering to list it.
create or replace function public.guard_profile_update() returns trigger
language plpgsql as $$
declare
  editable text[] := array['business_name', 'owner_first_name', 'phone', 'domain', 'updated_at'];
begin
  -- current_user is the role running the update: the API roles are guarded; database-side updates
  -- (the email sync trigger, the SQL editor) are not.
  if auth.role() = 'service_role' or public.is_admin() or current_user not in ('authenticated', 'anon') then
    return new;
  end if;
  if (to_jsonb(new) - editable) is distinct from (to_jsonb(old) - editable) then
    raise exception 'That setting is managed by Sunstead. Email us to change it.';
  end if;
  new.updated_at = now();
  return new;
end $$;

-- ---------------------------------------------------------------
-- 3. previews: the free sales preview and what approving it costs
-- ---------------------------------------------------------------
-- One row per preview sent to a prospect. token is the unguessable part of the link. The price is
-- never stored here: checkout reads it from the catalog (netlify/lib/catalog.js) when the client
-- approves. launch says what the paid page promises: 'ready' (the approved preview goes live within
-- the hour) or 'mockup' (the finished site is ready for review in 5 or 10 business days).
-- Only server functions read or write this table; the owner view reads it through them.
create table if not exists public.previews (
  id                uuid primary key default gen_random_uuid(),
  token             text not null unique check (token ~ '^[a-f0-9]{32}$'),
  business_id       uuid references public.profiles (id) on delete set null,  -- set when the payment creates or matches the account
  business_name     text not null,
  first_name        text not null default '',
  email             text not null,
  preview_url       text not null,
  build             text not null check (build in ('one_pager_launch', 'website_launch')),
  plan              text check (plan in ('core', 'autopilot', 'front_desk')),  -- null: design and files only, no plan
  billing           text not null default 'month' check (billing in ('month', 'year')),
  extra_pages       integer not null default 0 check (extra_pages between 0 and 20),
  launch            text not null default 'mockup' check (launch in ('ready', 'mockup')),
  domain            text,
  domain_mode       text check (domain_mode in ('register', 'own')),
  status            text not null default 'open' check (status in ('open', 'changes_requested', 'approved', 'paid', 'withdrawn')),
  created_at        timestamptz not null default now(),
  created_by        text,
  updated_at        timestamptz not null default now(),
  approved_at       timestamptz,
  approved_ip       text,
  approved_ua       text,
  paid_at           timestamptz,
  stripe_session_id text,
  feedback_count    integer not null default 0,
  last_feedback_at  timestamptz,
  constraint previews_yearly_plans check (billing = 'month' or plan in ('core', 'autopilot')),
  constraint previews_extra_pages_need_plan check (extra_pages = 0 or plan is not null)
);
create index if not exists previews_email_idx on public.previews (lower(email));
create index if not exists previews_status_idx on public.previews (status, created_at desc);
alter table public.previews enable row level security;
drop policy if exists "admin reads previews" on public.previews;
create policy "admin reads previews" on public.previews for select using (public.is_admin());

-- ---------------------------------------------------------------
-- 4. rate_events and ip_blocks: abuse protection (netlify/lib/rate-limit.js)
-- ---------------------------------------------------------------
-- One row per counted request. key is 'ip:<address>', 'email:<sha-256 of the address>' or
-- 'tok:<preview id>': an email address itself is never stored here. Removed after 30 days.
create table if not exists public.rate_events (
  id     bigint generated always as identity primary key,
  at     timestamptz not null default now(),
  bucket text not null,
  key    text not null
);
create index if not exists rate_events_lookup_idx on public.rate_events (bucket, key, at desc);
alter table public.rate_events enable row level security;

-- An address the owner has blocked. It stays until the owner lifts it (lifted_at); the row is kept.
create table if not exists public.ip_blocks (
  ip         text primary key,
  reason     text,
  blocked_at timestamptz not null default now(),
  blocked_by text,
  lifted_at  timestamptz,
  lifted_by  text
);
alter table public.ip_blocks enable row level security;
drop policy if exists "admin reads ip blocks" on public.ip_blocks;
create policy "admin reads ip blocks" on public.ip_blocks for select using (public.is_admin());

-- ---------------------------------------------------------------
-- 5. privacy_purge(): request counts go after 30 days too
-- ---------------------------------------------------------------
create or replace function public.privacy_purge() returns jsonb
language plpgsql security definer set search_path = public as $$
declare n_attempts integer; n_locks integer; n_log integer; n_rate integer;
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
  delete from public.rate_events where at < now() - interval '30 days';
  get diagnostics n_rate = row_count;
  return jsonb_build_object('auth_attempts', n_attempts, 'auth_locks', n_locks, 'signin_log', n_log, 'rate_events', n_rate);
end $$;
revoke all on function public.privacy_purge() from public, anon, authenticated;

-- Every table with row level security also gets the two-step rule (run after creating tables).
select public.enforce_mfa_policies();

-- ---------------------------------------------------------------
-- 6. Clients who were already live keep the dates they had
-- ---------------------------------------------------------------
-- Nothing here changes a charge or a refund deadline: trial_ends_at is not touched.
-- A website already marked live gets its go-live moment from that mark.
update public.profiles p
   set go_live_at = s.site_live_at
  from public.client_setup s
 where s.business_id = p.id and s.site_live_at is not null and p.go_live_at is null;
-- A paid client whose free month has already ended was live under the old rule (the month began at
-- checkout), so go-live is recorded as the day that month began.
update public.profiles
   set go_live_at = trial_ends_at - interval '30 days'
 where go_live_at is null and trial_ends_at is not null and trial_ends_at < now()
   and plan is not null and plan_status = 'active';
-- Anyone still counted by paid_plans_without_go_live_date in the result below needs "Mark live" pressed
-- once on their client page (it changes no charge for a client who is already being billed).

-- ---------------------------------------------------------------
-- 7. The email pack (v3.6): one send per event, and the facts its emails are filled from
-- ---------------------------------------------------------------
-- email_sends: every pack email that was sent, held or failed. (template, event_key) is unique, so
-- one event can never email a client twice. Written by the server only (netlify/lib/mailer.js).
-- A sent row keeps its subject and drops the words that filled it.
create table if not exists public.email_sends (
  id           uuid primary key default gen_random_uuid(),
  created_at   timestamptz not null default now(),
  template     text not null,
  event_key    text not null,
  business_id  uuid references public.profiles (id) on delete cascade,
  to_email     text,
  subject      text,
  status       text not null default 'sending' check (status in ('sending','sent','queued','held','failed','dismissed')),
  reason       text,
  fields       jsonb not null default '{}'::jsonb,
  claimed_at   timestamptz,
  sent_at      timestamptz,
  unique (template, event_key)
);
create index if not exists email_sends_business_idx on public.email_sends (business_id, created_at desc);
create index if not exists email_sends_status_idx on public.email_sends (status, created_at);
alter table public.email_sends enable row level security;
drop policy if exists "admin reads email sends" on public.email_sends;
create policy "admin reads email sends" on public.email_sends for select using (public.is_admin());

-- What the client bought, as it was paid (the emails state it; this is a record, not a price list).
alter table public.profiles add column if not exists build_type text check (build_type in ('one-pager','website'));
alter table public.profiles add column if not exists build_fee_cents integer;
alter table public.profiles add column if not exists build_fee_paid_at timestamptz;
alter table public.profiles add column if not exists setup_fee_cents integer;
alter table public.profiles add column if not exists files_only boolean not null default false;
-- How the domain is held: it decides the domain sentence in the domain-step and cancellation emails.
alter table public.profiles add column if not exists domain_hold text check (domain_hold in ('client_owned','sunstead_registered','transferred_in','none'));
-- A cancellation: when it was asked for, and when service ends. The 60-day files offer counts from cancelled_at.
alter table public.profiles add column if not exists cancelled_at timestamptz;
alter table public.profiles add column if not exists cancel_effective_at timestamptz;

-- Onboarding facts the owner records: what has arrived, the domain guide, the review and files links.
alter table public.client_setup add column if not exists intake jsonb not null default '{}'::jsonb;
alter table public.client_setup add column if not exists dns_guide_url text;
alter table public.client_setup add column if not exists dns_copied_at timestamptz;
alter table public.client_setup add column if not exists review_url text;
alter table public.client_setup add column if not exists files_url text;
alter table public.client_setup add column if not exists domain_renews_at date;

-- A form on a client's site that isn't a quote form (a job application, say) is stored as 'other':
-- on the client's record, never counted as a lead.
do $$ begin
  if to_regclass('public.leads') is not null then
    alter table public.leads drop constraint if exists leads_classification_check;
    alter table public.leads add constraint leads_classification_check check (classification in ('real','test','spam','duplicate','other'));
  end if;
end $$;

-- The new table gets the two-step rule too.
select public.enforce_mfa_policies();

-- ---------------------------------------------------------------
-- 8. gbp_profiles: the Google Business Profile card (netlify/lib/gbp.js)
-- ---------------------------------------------------------------
-- One row per business. details is what the client confirmed Google should show; a business that
-- travels to its customers gives no street address (the server never stores one). verifying_at and
-- manager_added_at are what the client tells us. manager_confirmed_at is written only once Sunstead
-- has accepted the invite and seen that its access is Manager: the client's card says "Done, we're
-- managing it" only then. Written by the server only; clients reach it through the gbp-profile function.
create table if not exists public.gbp_profiles (
  business_id           uuid primary key references public.profiles (id) on delete cascade,
  details               jsonb not null default '{}'::jsonb,
  prefilled_by          text,
  details_confirmed_at  timestamptz,
  details_confirmed_by  text,
  verifying_at          timestamptz,
  manager_added_at      timestamptz,
  manager_confirmed_at  timestamptz,
  manager_confirmed_by  text,
  place_id              text,
  maps_url              text,
  review_url            text,
  on_site_at            timestamptz,
  updated_at            timestamptz not null default now(),
  updated_by            text
);
alter table public.gbp_profiles enable row level security;
drop policy if exists "admin reads gbp profiles" on public.gbp_profiles;
create policy "admin reads gbp profiles" on public.gbp_profiles for select using (public.is_admin());
select public.enforce_mfa_policies();

-- ---------------------------------------------------------------
-- 9. pod_switches and pod_runs: the kill switch and the run log (netlify/lib/pods.js)
-- ---------------------------------------------------------------
-- A "pod" is something that runs by itself (Autopilot's follow-ups first). pod_switches is its kill
-- switch: a row with stopped = true stops that pod for everyone (scope 'all') or for one business,
-- from the next run on, with no deploy. pod_runs is what each run did. The latest row of pod
-- 'autopilot.activation' is the activation gate: no real client's follow-ups go out unless it says ok.
-- Written by the server only; admins read.
create table if not exists public.pod_switches (
  pod       text not null,
  scope     text not null default 'all',
  stopped   boolean not null default true,
  reason    text,
  by_email  text,
  at        timestamptz not null default now(),
  primary key (pod, scope)
);
create table if not exists public.pod_runs (
  id           bigserial primary key,
  pod          text not null,
  scope        text not null default 'all',
  business_id  uuid references public.profiles (id) on delete set null,
  started_at   timestamptz not null default now(),
  finished_at  timestamptz,
  outcome      text not null check (outcome in ('ok','problem','failed','stopped','skipped','dark','running')),
  summary      text,
  detail       jsonb
);
create index if not exists pod_runs_pod_idx on public.pod_runs (pod, started_at desc);
alter table public.pod_switches enable row level security;
alter table public.pod_runs enable row level security;
drop policy if exists "admin reads pod switches" on public.pod_switches;
create policy "admin reads pod switches" on public.pod_switches for select using (public.is_admin());
drop policy if exists "admin reads pod runs" on public.pod_runs;
create policy "admin reads pod runs" on public.pod_runs for select using (public.is_admin());
select public.enforce_mfa_policies();

-- ---------------------------------------------------------------
-- 10. The Fleet (netlify/lib/fleet-pods.js): Fleet Pause, notification tiers, the vulnerability
--     board and Google review drafts
-- ---------------------------------------------------------------
-- Fleet Pause and its outbox were only in migration-fleet-dec6.sql, which production never ran.
-- They are created here as well (same columns), so this file alone wires the pause. Running the
-- older file afterwards changes nothing.
create table if not exists public.fleet_controls (
  id integer primary key default 1 check (id = 1),
  paused boolean not null default false,
  paused_at timestamptz,
  paused_by text,
  paused_reason text,
  resumed_at timestamptz,
  resumed_by text,
  updated_at timestamptz not null default now()
);
create table if not exists public.outbox (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  to_addresses text[] not null,
  subject text not null,
  body text not null,
  reply_to text,
  from_address text,
  status text not null default 'held' check (status in ('held','sending','sent','failed')),
  attempts integer not null default 0,
  sent_at timestamptz,
  error text
);
alter table public.fleet_controls enable row level security;
alter table public.outbox enable row level security;
drop policy if exists "admin reads fleet controls" on public.fleet_controls;
create policy "admin reads fleet controls" on public.fleet_controls for select using (public.is_admin());
drop policy if exists "admin reads outbox" on public.outbox;
create policy "admin reads outbox" on public.outbox for select using (public.is_admin());

-- How loudly an exception reaches the owner: now (emailed at once), today (the daily digest) or
-- digest (Monday's list). Empty means "decide from its kind" (netlify/lib/tiers.js).
alter table public.risk_flags add column if not exists tier text;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'risk_flags_tier_check') then
    alter table public.risk_flags add constraint risk_flags_tier_check check (tier is null or tier in ('now','today','digest'));
  end if;
end $$;

create index if not exists pod_runs_scope_idx on public.pod_runs (pod, scope, started_at desc);

-- The vulnerability board. A row is something a scan found (check_key says what a re-scan looks
-- for) or something the owner filed by hand. There is no plain "done": a row closes only as
-- 'verified', and the database refuses that without when and how it was verified.
create table if not exists public.vulnerabilities (
  id              bigserial primary key,
  opened_at       timestamptz not null default now(),
  check_key       text unique,
  scope           text not null default 'platform',
  business_id     uuid references public.profiles (id) on delete set null,
  severity        text not null check (severity in ('urgent','soon','small','minor')),
  title           text not null,
  exposed         text,
  fix             text,
  owner           text not null default 'Sunstead',
  source          text not null default 'scan' check (source in ('scan','manual')),
  status          text not null default 'open' check (status in ('open','fix_claimed','verified')),
  last_scanned_at timestamptz,
  last_result     text,
  fix_claimed_at  timestamptz,
  fix_claimed_by  text,
  verified_at     timestamptz,
  verified_by     text,
  verified_how    text,
  history         jsonb not null default '[]'::jsonb,
  constraint vulnerabilities_close_needs_proof check ((status = 'verified') = (verified_at is not null and verified_how is not null and length(btrim(verified_how)) > 0))
);
create index if not exists vulnerabilities_open_idx on public.vulnerabilities (status, severity);

-- Google reviews seen by the daily check, with the reply drafted for the owner's approval.
-- Nothing is posted to Google without a decided_by.
create table if not exists public.gbp_reviews (
  id                bigserial primary key,
  business_id       uuid not null references public.profiles (id) on delete cascade,
  review_id         text not null,
  stars             integer check (stars between 1 and 5),
  reviewer          text,
  comment           text,
  reviewed_at       timestamptz,
  seen_at           timestamptz not null default now(),
  has_reply         boolean not null default false,
  draft             text,
  draft_status      text not null default 'none' check (draft_status in ('none','drafted','approved','posted','skipped','failed')),
  decided_at        timestamptz,
  decided_by        text,
  posted_at         timestamptz,
  error             text,
  unique (business_id, review_id),
  constraint gbp_reviews_post_needs_approval check (draft_status not in ('approved','posted') or decided_by is not null)
);
alter table public.vulnerabilities enable row level security;
alter table public.gbp_reviews enable row level security;
drop policy if exists "admin reads vulnerabilities" on public.vulnerabilities;
create policy "admin reads vulnerabilities" on public.vulnerabilities for select using (public.is_admin());
drop policy if exists "admin reads gbp reviews" on public.gbp_reviews;
create policy "admin reads gbp reviews" on public.gbp_reviews for select using (public.is_admin());
select public.enforce_mfa_policies();

-- ---------------------------------------------------------------
-- Check: what the migration left in place (the result to paste back)
-- ---------------------------------------------------------------
select
  (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'profiles' and column_name in ('go_live_at', 'billing_interval')) as profile_columns_added,
  (select count(*) from pg_tables where schemaname = 'public' and tablename in ('previews', 'rate_events', 'ip_blocks', 'email_sends', 'gbp_profiles', 'pod_switches', 'pod_runs', 'fleet_controls', 'outbox', 'vulnerabilities', 'gbp_reviews') and rowsecurity) as new_tables_with_rls,
  (select count(*) from information_schema.columns where table_schema = 'public' and ((table_name = 'profiles' and column_name in ('build_type', 'build_fee_cents', 'build_fee_paid_at', 'setup_fee_cents', 'files_only', 'domain_hold', 'cancelled_at', 'cancel_effective_at')) or (table_name = 'client_setup' and column_name in ('intake', 'dns_guide_url', 'dns_copied_at', 'review_url', 'files_url', 'domain_renews_at')))) as email_fact_columns_added,
  (select pg_get_constraintdef(oid) like '%other%' from pg_constraint where conname = 'leads_classification_check') as leads_allow_other,
  (select count(*) from pg_tables where schemaname = 'public' and not rowsecurity) as public_tables_without_rls,
  (select count(*) from pg_policies where policyname = 'two-step sign-in when enrolled') as tables_under_two_step_rule,
  (select prosrc like '%to_jsonb(new) - editable%' from pg_proc where proname = 'guard_profile_update') as profile_guard_is_allowlist,
  (select count(*) from public.profiles where plan is not null and plan_status = 'active' and coalesce(account_type, '') <> 'comp' and go_live_at is null) as paid_plans_without_go_live_date,
  (select count(*) from pg_constraint where conname in ('vulnerabilities_close_needs_proof', 'gbp_reviews_post_needs_approval', 'risk_flags_tier_check')) as fleet_rules_in_place;
