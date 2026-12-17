-- Sunstead Studio client portal — database schema.
-- Run once in Supabase: SQL Editor → New query → paste → Run.
-- Safe to re-run: uses IF NOT EXISTS / OR REPLACE where possible.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------
-- profiles: one row per auth user, created automatically on sign-up
-- ---------------------------------------------------------------
create table if not exists public.profiles (
  id                    uuid primary key references auth.users(id) on delete cascade,
  email                 text not null,
  business_name         text not null default '',
  owner_first_name      text not null default '',
  phone                 text,
  domain                text,                       -- current website/domain, or 'none yet'
  is_admin              boolean not null default false,
  account_type          text not null default 'free'
                          check (account_type in ('free','paid','comp')),
  plan                  text check (plan in ('upkeep','core','upkeep_large','managed','autopilot','front_desk')),
  plan_status           text not null default 'none'
                          check (plan_status in ('none','pending','active','inactive')),
  pending_plan          text check (pending_plan in ('upkeep','core','upkeep_large','managed','autopilot','front_desk')),
  build                 text check (build in ('one_pager','standard','preview_build','founding_five','portal_build','one_pager_launch','website_launch')),
  founding_five         boolean not null default false,
  locked_rate_cents     integer,                    -- rate locked at sign-up/upgrade (grandfathering)
  stripe_customer_id    text,
  stripe_subscription_id text,
  next_billing_date     date,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now()
);

create index if not exists profiles_email_idx on public.profiles (lower(email));

-- Admin check used by policies. Security definer so it can read profiles safely.
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select is_admin from public.profiles where id = auth.uid()), false);
$$;

-- Client-editable columns only. Everything else (plan, rate, billing, admin flags)
-- can change only through the server functions, which use the service role.
create or replace function public.guard_profile_update() returns trigger
language plpgsql as $$
begin
  if auth.role() = 'service_role' or public.is_admin() then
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
     or new.next_billing_date is distinct from old.next_billing_date then
    raise exception 'That setting is managed by Sunstead — email hello@sunsteadstudio.com to change it.';
  end if;
  new.updated_at = now();
  return new;
end $$;

drop trigger if exists profiles_guard on public.profiles;
create trigger profiles_guard before update on public.profiles
  for each row execute function public.guard_profile_update();

-- Create the profile row from the sign-up form data.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email, business_name, owner_first_name, phone, domain, account_type)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data->>'business_name', ''),
    coalesce(new.raw_user_meta_data->>'owner_first_name', ''),
    nullif(new.raw_user_meta_data->>'phone', ''),
    nullif(new.raw_user_meta_data->>'domain', ''),
    case when new.raw_user_meta_data->>'comp' = 'true' then 'comp' else 'free' end
  )
  on conflict (id) do nothing;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------
-- requests: change requests from clients
-- ---------------------------------------------------------------
create table if not exists public.requests (
  id           uuid primary key default gen_random_uuid(),
  account_id   uuid not null references public.profiles(id) on delete cascade,
  type         text not null check (type in ('menu_update','pricing_change','product_change','fix_request','other')),
  title        text not null,
  details      jsonb not null default '{}'::jsonb,
  attachments  text[] not null default '{}',
  status       text not null default 'submitted' check (status in ('submitted','in_progress','done')),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index if not exists requests_account_idx on public.requests (account_id, created_at desc);
create index if not exists requests_status_idx on public.requests (status, created_at desc);

alter table public.requests enable row level security;

drop policy if exists "clients read own requests" on public.requests;
create policy "clients read own requests" on public.requests
  for select using (account_id = auth.uid() or public.is_admin());
-- Inserts and status changes happen only through the server functions (service role).

-- ---------------------------------------------------------------
-- payments that could not be matched to an account (admin resolves them)
-- ---------------------------------------------------------------
create table if not exists public.unmatched_payments (
  id                 uuid primary key default gen_random_uuid(),
  stripe_session_id  text unique not null,
  email              text,
  mode               text not null,
  amount_cents       integer not null,
  payload            jsonb not null default '{}'::jsonb,   -- customer, subscription, product id needed to link later
  resolved_account_id uuid references public.profiles(id) on delete set null,
  created_at         timestamptz not null default now()
);

-- Webhook idempotency: each Stripe event is processed once.
create table if not exists public.stripe_events (
  id          text primary key,
  type        text not null,
  received_at timestamptz not null default now()
);

-- ---------------------------------------------------------------
-- Row Level Security for profiles
-- ---------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.unmatched_payments enable row level security;
alter table public.stripe_events enable row level security;

drop policy if exists "read own profile or admin" on public.profiles;
create policy "read own profile or admin" on public.profiles
  for select using (id = auth.uid() or public.is_admin());

drop policy if exists "update own profile" on public.profiles;
create policy "update own profile" on public.profiles
  for update using (id = auth.uid()) with check (id = auth.uid());

drop policy if exists "admin reads unmatched payments" on public.unmatched_payments;
create policy "admin reads unmatched payments" on public.unmatched_payments
  for select using (public.is_admin());
-- stripe_events: no client policies at all (service role only).

-- ---------------------------------------------------------------
-- Founding Five counter (admin-only; the public site stays static text)
-- ---------------------------------------------------------------
create or replace function public.founding_five_claimed() returns integer
language sql stable security definer set search_path = public as $$
  select case when public.is_admin()
    then (select count(*)::int from public.profiles where founding_five)
    else 0 end;
$$;

-- ---------------------------------------------------------------
-- Storage: request attachments, private bucket, one folder per user
-- ---------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit)
values ('request-files', 'request-files', false, 8388608)
on conflict (id) do nothing;

drop policy if exists "upload own request files with active plan" on storage.objects;
create policy "upload own request files with active plan" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'request-files'
    and (storage.foldername(name))[1] = auth.uid()::text
    and exists (
      select 1 from public.profiles p
      where p.id = auth.uid()
        and p.plan_status = 'active'
    )
  );

drop policy if exists "read own request files or admin" on storage.objects;
create policy "read own request files or admin" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'request-files'
    and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin())
  );

-- ===============================================================
-- PORTAL v2 — identical to migration-portal-v2.sql (kept in sync).
-- A fresh install runs everything in this file. An existing database
-- only needs migration-portal-v2.sql.
-- ===============================================================

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------
-- 0. Fixes to the existing schema
-- ---------------------------------------------------------------

-- netlify/lib/validate.js accepts blog_post and portal_service; the original check did not.
-- Phase 2 adds the guided editors: special, hours_update, price_list, photo_drop.
alter table public.requests drop constraint if exists requests_type_check;
alter table public.requests add constraint requests_type_check
  check (type in ('menu_update','pricing_change','product_change','fix_request','blog_post','portal_service','other',
                  'special','hours_update','price_list','photo_drop'));

-- Submitted → In progress → Preview ready → Approved → Done (the two preview steps are optional).
alter table public.requests drop constraint if exists requests_status_check;
alter table public.requests add constraint requests_status_check
  check (status in ('submitted','in_progress','preview_ready','approved','done'));
alter table public.requests add column if not exists preview_url text;
alter table public.requests add column if not exists approved_at timestamptz;

-- First-month-free trial end (filled by the Stripe webhook once the trial fix is applied).
alter table public.profiles add column if not exists trial_ends_at timestamptz;

-- Portal Management add-on ($199/mo), kept in sync by the Stripe webhook like the plan fields.
alter table public.profiles add column if not exists portal_addon_status text not null default 'none';
alter table public.profiles drop constraint if exists profiles_portal_addon_status_check;
alter table public.profiles add constraint profiles_portal_addon_status_check
  check (portal_addon_status in ('none','pending','active','inactive'));
alter table public.profiles add column if not exists portal_addon_subscription_id text;
alter table public.profiles add column if not exists portal_addon_rate_cents integer;
alter table public.profiles add column if not exists portal_addon_since timestamptz;

-- Same guard as before, plus trial_ends_at and the add-on fields (server-managed).
create or replace function public.guard_profile_update() returns trigger
language plpgsql as $$
begin
  if auth.role() = 'service_role' or public.is_admin() then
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
     or new.trial_ends_at is distinct from old.trial_ends_at
     or new.portal_addon_status is distinct from old.portal_addon_status
     or new.portal_addon_subscription_id is distinct from old.portal_addon_subscription_id
     or new.portal_addon_rate_cents is distinct from old.portal_addon_rate_cents
     or new.portal_addon_since is distinct from old.portal_addon_since then
    raise exception 'That setting is managed by Sunstead — email hello@sunsteadstudio.com to change it.';
  end if;
  new.updated_at = now();
  return new;
end $$;

-- ---------------------------------------------------------------
-- 1. Team access (owner OR staff of a business)
-- A "business" is the owner's profile id. Staff are ordinary Supabase users
-- linked here. Rows are written only by server functions (invites arrive in Phase 5).
-- ---------------------------------------------------------------
create table if not exists public.team_members (
  id           uuid primary key default gen_random_uuid(),
  business_id  uuid not null references public.profiles(id) on delete cascade,
  user_id      uuid not null references auth.users(id) on delete cascade,
  role         text not null default 'staff' check (role in ('owner','staff')),
  created_at   timestamptz not null default now(),
  unique (business_id, user_id)
);
create index if not exists team_members_user_idx on public.team_members (user_id);
alter table public.team_members enable row level security;

-- True for the business owner, a staff member of that business, or an admin.
-- Security definer so policies can call it without exposing team_members.
create or replace function public.can_access_business(b uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select b = auth.uid()
      or public.is_admin()
      or exists (select 1 from public.team_members t where t.business_id = b and t.user_id = auth.uid());
$$;

drop policy if exists "read own team" on public.team_members;
create policy "read own team" on public.team_members
  for select using (user_id = auth.uid() or business_id = auth.uid() or public.is_admin());

-- ---------------------------------------------------------------
-- 2. Activity timeline (written by server functions only)
-- ---------------------------------------------------------------
create table if not exists public.activity_log (
  id           bigint generated by default as identity primary key,
  business_id  uuid not null references public.profiles(id) on delete cascade,
  kind         text not null,
  title        text not null,
  ref          text,
  created_at   timestamptz not null default now()
);
create index if not exists activity_log_business_idx on public.activity_log (business_id, created_at desc);
alter table public.activity_log enable row level security;
drop policy if exists "read business activity" on public.activity_log;
create policy "read business activity" on public.activity_log
  for select using (public.can_access_business(business_id));

-- ---------------------------------------------------------------
-- 3. Analytics: sites, raw events, daily rollups
-- Privacy: no cookies, no IP addresses stored. Each event carries a visitor id
-- that is a hash of (daily random salt, site, IP, user agent). Salts are deleted
-- after two days, so ids cannot be linked across days — by anyone.
-- ---------------------------------------------------------------
create table if not exists public.analytics_sites (
  id               uuid primary key default gen_random_uuid(),
  business_id      uuid not null unique references public.profiles(id) on delete cascade,
  site_key         text not null unique,
  domain           text,
  allowed_origins  text[] not null default '{}',
  timezone         text not null default 'America/New_York',
  service_patterns text[] not null default '{/services,/service,/menu,/pricing,/prices,/book,/booking,/quote,/appointments}',
  daily_cap        integer not null default 50000 check (daily_cap > 0),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
alter table public.analytics_sites enable row level security;
drop policy if exists "read business site" on public.analytics_sites;
create policy "read business site" on public.analytics_sites
  for select using (public.can_access_business(business_id));

create table if not exists public.analytics_events (
  id        bigint generated by default as identity primary key,
  site_id   uuid not null references public.analytics_sites(id) on delete cascade,
  ts        timestamptz not null default now(),
  kind      text not null check (kind in ('pageview','event')),
  path      text not null default '/',
  ref_host  text,
  device    text check (device in ('mobile','tablet','desktop')),
  vp        text,
  name      text,
  visitor   text not null
);
create index if not exists analytics_events_site_ts_idx on public.analytics_events (site_id, ts);
create index if not exists analytics_events_visitor_idx on public.analytics_events (site_id, visitor, ts);
alter table public.analytics_events enable row level security;
-- No policies: raw events are reachable only with the service role.

create table if not exists public.analytics_salts (
  day   date primary key,
  salt  text not null
);
alter table public.analytics_salts enable row level security;

create table if not exists public.analytics_counters (
  site_id  uuid not null references public.analytics_sites(id) on delete cascade,
  day      date not null,
  n        integer not null default 0,
  primary key (site_id, day)
);
alter table public.analytics_counters enable row level security;

create table if not exists public.analytics_daily (
  site_id           uuid not null references public.analytics_sites(id) on delete cascade,
  day               date not null,
  pageviews         integer not null default 0,
  visitors          integer not null default 0,
  sessions          integer not null default 0,
  service_visitors  integer not null default 0,
  cta_visitors      integer not null default 0,
  cta_clicks        integer not null default 0,
  paths             jsonb not null default '{}'::jsonb,
  path_ctas         jsonb not null default '{}'::jsonb,
  referrers         jsonb not null default '{}'::jsonb,
  devices           jsonb not null default '{}'::jsonb,
  events            jsonb not null default '{}'::jsonb,
  hours             jsonb not null default '[]'::jsonb,
  updated_at        timestamptz not null default now(),
  primary key (site_id, day)
);
alter table public.analytics_daily enable row level security;
drop policy if exists "read business analytics" on public.analytics_daily;
create policy "read business analytics" on public.analytics_daily
  for select using (exists (
    select 1 from public.analytics_sites s
    where s.id = analytics_daily.site_id and public.can_access_business(s.business_id)
  ));

-- Rate limits + insert in one round trip. Called by netlify/functions/collect with the service role.
create or replace function public.analytics_ingest(
  p_site uuid, p_cap integer, p_kind text, p_path text, p_ref text,
  p_device text, p_vp text, p_name text, p_visitor text
) returns text
language plpgsql security definer set search_path = public as $$
declare
  recent integer;
  total  integer;
begin
  select count(*) into recent from public.analytics_events
   where site_id = p_site and visitor = p_visitor and ts > now() - interval '1 minute';
  if recent >= 60 then
    return 'rate_limited';
  end if;
  insert into public.analytics_counters (site_id, day, n) values (p_site, current_date, 1)
    on conflict (site_id, day) do update set n = public.analytics_counters.n + 1
    returning n into total;
  if total > p_cap then
    return 'capped';
  end if;
  insert into public.analytics_events (site_id, kind, path, ref_host, device, vp, name, visitor)
  values (p_site, p_kind, p_path, p_ref, p_device, p_vp, p_name, p_visitor);
  return 'ok';
end $$;

-- Today's salt for a calendar day; created on first use. Server only.
create or replace function public.analytics_salt(p_day date) returns text
language plpgsql security definer set search_path = public, extensions as $$
declare
  s text;
begin
  insert into public.analytics_salts (day, salt) values (p_day, encode(gen_random_bytes(32), 'hex'))
    on conflict (day) do nothing;
  select salt into s from public.analytics_salts where day = p_day;
  return s;
end $$;

-- Rolls one site-local day of raw events into analytics_daily (idempotent upsert).
create or replace function public.analytics_rollup_site_day(p_site uuid, p_day date) returns void
language plpgsql security definer set search_path = public as $$
declare
  tz        text;
  patterns  text[];
  t_from    timestamptz;
  t_to      timestamptz;
begin
  select timezone, service_patterns into tz, patterns from public.analytics_sites where id = p_site;
  if tz is null then return; end if;
  t_from := (p_day::timestamp) at time zone tz;
  t_to   := ((p_day + 1)::timestamp) at time zone tz;

  with ev as (
    select e.*, (e.ts at time zone tz) as local_ts
      from public.analytics_events e
     where e.site_id = p_site and e.ts >= t_from and e.ts < t_to
  ),
  gaps as (
    select visitor, ts, kind, ref_host, lag(ts) over (partition by visitor order by ts) as prev from ev
  ),
  -- A visit (session) starts at a visitor's first event of the day or after 30 quiet minutes.
  visits as (
    select *, sum(case when prev is null or ts - prev > interval '30 minutes' then 1 else 0 end)
                over (partition by visitor order by ts) as visit_no
      from gaps
  ),
  -- Each visit is credited to the referrer of its first page view, so moving between pages
  -- of the same site never counts as a new "direct" visit.
  visit_sources as (
    select distinct on (visitor, visit_no) visitor, visit_no, ref_host
      from visits where kind = 'pageview'
     order by visitor, visit_no, ts
  ),
  svc as (
    select distinct visitor from ev
     where kind = 'pageview'
       and exists (select 1 from unnest(patterns) p where ev.path = p or ev.path like p || '/%')
  ),
  paths as (
    select coalesce(jsonb_object_agg(path, n), '{}'::jsonb) as j from (
      select path, count(*) as n from ev where kind = 'pageview' group by path order by n desc, path limit 50
    ) x
  ),
  path_ctas as (
    select coalesce(jsonb_object_agg(path, n), '{}'::jsonb) as j from (
      select path, count(*) as n from ev where kind = 'event' group by path order by n desc, path limit 50
    ) x
  ),
  refs as (
    select coalesce(jsonb_object_agg(h, n), '{}'::jsonb) as j from (
      select coalesce(ref_host, '(direct)') as h, count(*) as n from visit_sources
       group by 1 order by n desc, 1 limit 30
    ) x
  ),
  devs as (
    select coalesce(jsonb_object_agg(device, n), '{}'::jsonb) as j from (
      select device, count(distinct visitor) as n from ev where device is not null group by device
    ) x
  ),
  evs as (
    select coalesce(jsonb_object_agg(name, n), '{}'::jsonb) as j from (
      select coalesce(name, 'click') as name, count(*) as n from ev where kind = 'event' group by 1 order by n desc limit 30
    ) x
  ),
  hrs as (
    select jsonb_agg(coalesce(c.n, 0) order by g.h) as j
      from generate_series(0, 23) as g(h)
      left join (
        select extract(hour from local_ts)::int as h, count(*) as n from ev where kind = 'pageview' group by 1
      ) c on c.h = g.h
  )
  insert into public.analytics_daily as d
    (site_id, day, pageviews, visitors, sessions, service_visitors, cta_visitors, cta_clicks,
     paths, path_ctas, referrers, devices, events, hours, updated_at)
  select p_site, p_day,
         (select count(*) from ev where kind = 'pageview'),
         (select count(distinct visitor) from ev),
         (select count(*) from gaps where prev is null or ts - prev > interval '30 minutes'),
         (select count(*) from svc),
         (select count(distinct visitor) from ev where kind = 'event'),
         (select count(*) from ev where kind = 'event'),
         (select j from paths), (select j from path_ctas), (select j from refs),
         (select j from devs), (select j from evs), (select j from hrs), now()
  on conflict (site_id, day) do update set
    pageviews = excluded.pageviews, visitors = excluded.visitors, sessions = excluded.sessions,
    service_visitors = excluded.service_visitors, cta_visitors = excluded.cta_visitors,
    cta_clicks = excluded.cta_clicks, paths = excluded.paths, path_ctas = excluded.path_ctas,
    referrers = excluded.referrers, devices = excluded.devices, events = excluded.events,
    hours = excluded.hours, updated_at = now();
end $$;

-- Hourly job: today and yesterday (site-local) for every site, then retention clean-up.
-- One failing site never stops the others. Returns the number of site-days rolled up.
create or replace function public.analytics_rollup() returns integer
language plpgsql security definer set search_path = public as $$
declare
  s     record;
  done  integer := 0;
  today date;
begin
  for s in select id, timezone from public.analytics_sites loop
    begin
      today := (now() at time zone s.timezone)::date;
      perform public.analytics_rollup_site_day(s.id, today);
      perform public.analytics_rollup_site_day(s.id, today - 1);
      done := done + 2;
    exception when others then
      raise warning 'analytics rollup skipped site %: %', s.id, sqlerrm;
    end;
  end loop;
  delete from public.analytics_events where ts < now() - interval '90 days';
  delete from public.analytics_salts where day < current_date - 2;
  delete from public.analytics_counters where day < current_date - 7;
  return done;
end $$;

-- These functions are for the server (service role) only — never callable from a browser.
revoke all on function public.analytics_ingest(uuid, integer, text, text, text, text, text, text, text) from public, anon, authenticated;
revoke all on function public.analytics_salt(date) from public, anon, authenticated;
revoke all on function public.analytics_rollup_site_day(uuid, date) from public, anon, authenticated;
revoke all on function public.analytics_rollup() from public, anon, authenticated;
grant execute on function public.analytics_ingest(uuid, integer, text, text, text, text, text, text, text) to service_role;
grant execute on function public.analytics_salt(date) to service_role;
grant execute on function public.analytics_rollup_site_day(uuid, date) to service_role;
grant execute on function public.analytics_rollup() to service_role;

-- ---------------------------------------------------------------
-- 4. Website health checks (written by server functions only)
-- ---------------------------------------------------------------
create table if not exists public.health_checks (
  id                 bigint generated by default as identity primary key,
  business_id        uuid not null references public.profiles(id) on delete cascade,
  url                text not null,
  checked_at         timestamptz not null default now(),
  ok                 boolean not null,
  status_code        integer,
  response_ms        integer,
  ssl_expires_at     timestamptz,
  domain_expires_at  timestamptz,
  error              text
);
create index if not exists health_checks_business_idx on public.health_checks (business_id, checked_at desc);
alter table public.health_checks enable row level security;
drop policy if exists "read business health" on public.health_checks;
create policy "read business health" on public.health_checks
  for select using (public.can_access_business(business_id));

-- ===============================================================
-- PHASE 2
-- ===============================================================

-- ---------------------------------------------------------------
-- 5. Request threads: comments, status changes, approvals (server writes only)
-- ---------------------------------------------------------------
create table if not exists public.request_messages (
  id             bigint generated by default as identity primary key,
  request_id     uuid not null references public.requests(id) on delete cascade,
  business_id    uuid not null references public.profiles(id) on delete cascade,
  author_id      uuid references auth.users(id) on delete set null,
  author_name    text not null default '' check (char_length(author_name) <= 80),
  from_sunstead  boolean not null default false,
  kind           text not null default 'comment' check (kind in ('comment','status','approve','tweaks')),
  body           text not null default '' check (char_length(body) <= 4000),
  meta           jsonb not null default '{}'::jsonb,
  created_at     timestamptz not null default now()
);
create index if not exists request_messages_request_idx on public.request_messages (request_id, created_at);
create index if not exists request_messages_business_idx on public.request_messages (business_id, created_at desc);
alter table public.request_messages enable row level security;
drop policy if exists "read business request messages" on public.request_messages;
create policy "read business request messages" on public.request_messages
  for select using (public.can_access_business(business_id));

-- ---------------------------------------------------------------
-- 6. Favourite requests (send again in one tap). Clients manage these directly.
-- ---------------------------------------------------------------
create table if not exists public.request_favorites (
  business_id  uuid not null references public.profiles(id) on delete cascade,
  request_id   uuid not null references public.requests(id) on delete cascade,
  created_at   timestamptz not null default now(),
  primary key (business_id, request_id)
);
alter table public.request_favorites enable row level security;
drop policy if exists "read business favorites" on public.request_favorites;
create policy "read business favorites" on public.request_favorites
  for select using (public.can_access_business(business_id));
drop policy if exists "add business favorites" on public.request_favorites;
create policy "add business favorites" on public.request_favorites
  for insert with check (
    public.can_access_business(business_id)
    and exists (select 1 from public.requests r where r.id = request_id and r.account_id = business_id)
  );
drop policy if exists "remove business favorites" on public.request_favorites;
create policy "remove business favorites" on public.request_favorites
  for delete using (public.can_access_business(business_id));

-- ---------------------------------------------------------------
-- 7. Messages: one general conversation per business (server writes only)
-- ---------------------------------------------------------------
create table if not exists public.conversations (
  business_id       uuid primary key references public.profiles(id) on delete cascade,
  last_message_at   timestamptz,
  client_read_at    timestamptz,
  sunstead_read_at  timestamptz,
  created_at        timestamptz not null default now()
);
create table if not exists public.messages (
  id             bigint generated by default as identity primary key,
  business_id    uuid not null references public.conversations(business_id) on delete cascade,
  author_id      uuid references auth.users(id) on delete set null,
  author_name    text not null default '' check (char_length(author_name) <= 80),
  from_sunstead  boolean not null default false,
  body           text not null check (char_length(body) between 1 and 4000),
  created_at     timestamptz not null default now()
);
create index if not exists messages_business_idx on public.messages (business_id, created_at desc);
alter table public.conversations enable row level security;
alter table public.messages enable row level security;
drop policy if exists "read business conversation" on public.conversations;
create policy "read business conversation" on public.conversations
  for select using (public.can_access_business(business_id));
drop policy if exists "read business messages" on public.messages;
create policy "read business messages" on public.messages
  for select using (public.can_access_business(business_id));

-- ---------------------------------------------------------------
-- 8. Files library: client uploads, request attachments and Sunstead deliverables.
-- The files themselves stay in the private request-files bucket; this is the index.
-- ---------------------------------------------------------------
create table if not exists public.client_files (
  id             uuid primary key default gen_random_uuid(),
  business_id    uuid not null references public.profiles(id) on delete cascade,
  path           text not null unique,
  name           text not null check (char_length(name) between 1 and 200),
  folder         text not null check (folder in ('photos','documents','deliverables')),
  mime           text,
  size_bytes     bigint,
  request_id     uuid references public.requests(id) on delete set null,
  uploaded_by    uuid references auth.users(id) on delete set null,
  from_sunstead  boolean not null default false,
  note           text check (note is null or char_length(note) <= 300),
  created_at     timestamptz not null default now()
);
create index if not exists client_files_business_idx on public.client_files (business_id, created_at desc);
alter table public.client_files enable row level security;
drop policy if exists "read business files" on public.client_files;
create policy "read business files" on public.client_files
  for select using (public.can_access_business(business_id));

-- Attachments sent before the library existed appear in it too (size and type unknown for those).
insert into public.client_files (business_id, path, name, folder, request_id, created_at)
select r.account_id, a.path,
       left(coalesce(nullif(regexp_replace(regexp_replace(a.path, '^.*/', ''), '^[0-9]{10,}-[0-9]+-', ''), ''), 'file'), 200),
       case when a.path ~* '[.](jpe?g|png|webp|gif|heic|heif)$' then 'photos' else 'documents' end,
       r.id, r.created_at
  from public.requests r, unnest(r.attachments) as a(path)
 where a.path like r.account_id::text || '/%'
on conflict (path) do nothing;

-- The owner (admin) can put deliverables into a client's folder; clients already read their own folder.
drop policy if exists "admin uploads files for clients" on storage.objects;
create policy "admin uploads files for clients" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'request-files' and public.is_admin());

-- ---------------------------------------------------------------
-- 9. Business settings: the hours on file (saved when an hours update is marked Done).
-- Later phases add review links and notification preferences here.
-- ---------------------------------------------------------------
create table if not exists public.business_settings (
  business_id       uuid primary key references public.profiles(id) on delete cascade,
  hours             jsonb,
  hours_updated_at  timestamptz,
  updated_at        timestamptz not null default now()
);
alter table public.business_settings enable row level security;
drop policy if exists "read business settings" on public.business_settings;
create policy "read business settings" on public.business_settings
  for select using (public.can_access_business(business_id));


-- ===============================================================
-- OWNER VIEW (admin command center)
-- Admin-only reads; every write goes through a server function that re-checks is_admin.
-- ===============================================================

-- ---------------------------------------------------------------
-- 10. Daily snapshots: the history behind "MRR over time" (one row per day, written by the
-- scheduled admin-snapshot-run function and by the owner view on its first visit of the day).
-- ---------------------------------------------------------------
create table if not exists public.admin_snapshots (
  day            date primary key,
  mrr_cents      integer not null default 0,
  paying         integer not null default 0,
  comp           integer not null default 0,
  addons         integer not null default 0,
  open_requests  integer not null default 0,
  clients        integer not null default 0,
  signups_7d     integer not null default 0,
  created_at     timestamptz not null default now()
);
alter table public.admin_snapshots enable row level security;
drop policy if exists "admin reads snapshots" on public.admin_snapshots;
create policy "admin reads snapshots" on public.admin_snapshots for select using (public.is_admin());

-- ---------------------------------------------------------------
-- 11. Costs ledger (Costs & Margins). Optional client link for per-client margin.
-- ---------------------------------------------------------------
create table if not exists public.admin_costs (
  id            uuid primary key default gen_random_uuid(),
  name          text not null check (char_length(name) between 1 and 120),
  category      text not null check (category in ('hosting','software','domain','contractor','advertising','fees','other')),
  amount_cents  integer not null check (amount_cents > 0 and amount_cents <= 10000000),
  cadence       text not null check (cadence in ('monthly','yearly','one_time')),
  business_id   uuid references public.profiles(id) on delete set null,
  starts_on     date not null,
  ends_on       date check (ends_on is null or ends_on >= starts_on),
  note          text check (note is null or char_length(note) <= 300),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
alter table public.admin_costs enable row level security;
drop policy if exists "admin reads costs" on public.admin_costs;
create policy "admin reads costs" on public.admin_costs for select using (public.is_admin());

-- ---------------------------------------------------------------
-- 12. Private notes about a client (never visible to the client).
-- ---------------------------------------------------------------
create table if not exists public.admin_notes (
  id           bigint generated by default as identity primary key,
  business_id  uuid not null references public.profiles(id) on delete cascade,
  author_id    uuid references auth.users(id) on delete set null,
  body         text not null check (char_length(body) between 1 and 4000),
  created_at   timestamptz not null default now()
);
create index if not exists admin_notes_business_idx on public.admin_notes (business_id, created_at desc);
alter table public.admin_notes enable row level security;
drop policy if exists "admin reads notes" on public.admin_notes;
create policy "admin reads notes" on public.admin_notes for select using (public.is_admin());

-- ---------------------------------------------------------------
-- Dec 2, 2026 lineup (same as supabase/migration-core-dec2.sql)
-- ---------------------------------------------------------------
alter table public.profiles drop constraint if exists profiles_plan_check;
alter table public.profiles add constraint profiles_plan_check
  check (plan in ('upkeep','core','upkeep_large','managed'));

alter table public.profiles drop constraint if exists profiles_pending_plan_check;
alter table public.profiles add constraint profiles_pending_plan_check
  check (pending_plan in ('upkeep','core','upkeep_large','managed'));

alter table public.profiles drop constraint if exists profiles_build_check;
alter table public.profiles add constraint profiles_build_check
  check (build in ('one_pager','standard','preview_build','founding_five','portal_build','one_pager_launch','website_launch'));

-- Lets the webhook find a client by Stripe customer quickly (Core started by hand at go-live).
create index if not exists profiles_stripe_customer_id_idx on public.profiles (stripe_customer_id);

-- Dec 6, 2026 lineup (same as supabase/migration-plans-dec6.sql): Autopilot and Front Desk.

alter table public.profiles drop constraint if exists profiles_plan_check;
alter table public.profiles add constraint profiles_plan_check
  check (plan in ('upkeep','core','upkeep_large','managed','autopilot','front_desk'));

alter table public.profiles drop constraint if exists profiles_pending_plan_check;
alter table public.profiles add constraint profiles_pending_plan_check
  check (pending_plan in ('upkeep','core','upkeep_large','managed','autopilot','front_desk'));

-- Fleet (Dec 6, 2026): the same statements as supabase/migration-fleet-dec6.sql.
-- Clients as HQ knows them. id is HQ's own id; profile_id links to a portal account when HQ sends it.
create table if not exists public.fleet_clients (
  id text primary key,
  business_name text,
  plan text,
  status text,
  pod text,
  site_url text,
  profile_id uuid references public.profiles (id) on delete set null,
  health text,
  last_check_at timestamptz,
  leads_30d integer,
  phone_leads_30d integer,
  mrr_cents integer,
  raw jsonb not null default '{}'::jsonb,
  updated_at timestamptz,
  synced_at timestamptz not null default now()
);

-- The machines (pods) that run client automations.
create table if not exists public.fleet_pods (
  id text primary key,
  name text,
  kind text,
  status text,
  client_count integer,
  capacity integer,
  last_heartbeat_at timestamptz,
  raw jsonb not null default '{}'::jsonb,
  updated_at timestamptz,
  synced_at timestamptz not null default now()
);

-- Outbound sends HQ has scheduled (lead replies, follow-ups, review requests, reports).
create table if not exists public.fleet_queue (
  id text primary key,
  kind text,
  client_id text,
  status text,
  scheduled_for timestamptz,
  attempts integer,
  last_error text,
  raw jsonb not null default '{}'::jsonb,
  created_at timestamptz,
  updated_at timestamptz,
  synced_at timestamptz not null default now()
);
create index if not exists fleet_queue_status_idx on public.fleet_queue (status, scheduled_for);

-- One row per day of HQ's money numbers.
create table if not exists public.fleet_money (
  day date primary key,
  mrr_cents integer,
  collected_cents integer,
  costs_cents integer,
  failed_payments integer,
  raw jsonb not null default '{}'::jsonb,
  synced_at timestamptz not null default now()
);

-- Open and recently closed risks (a site down, a failed payment, a pod not reporting).
create table if not exists public.fleet_risks (
  id text primary key,
  client_id text,
  severity text,
  title text,
  detail text,
  opened_at timestamptz,
  resolved_at timestamptz,
  raw jsonb not null default '{}'::jsonb,
  synced_at timestamptz not null default now()
);

-- The Fleet Pause switch: one row. While paused, outbound sends are held, not dropped.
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
insert into public.fleet_controls (id) values (1) on conflict (id) do nothing;

-- One row per HQ push, so the Fleet view can say when data last arrived.
create table if not exists public.fleet_sync_runs (
  id bigserial primary key,
  source text,
  received_at timestamptz not null default now(),
  counts jsonb not null default '{}'::jsonb,
  ok boolean not null default true,
  error text
);

-- Emails held while the fleet is paused. Sent in order once the owner resumes.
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
create index if not exists outbox_status_idx on public.outbox (status, created_at);

alter table public.fleet_clients enable row level security;
alter table public.fleet_pods enable row level security;
alter table public.fleet_queue enable row level security;
alter table public.fleet_money enable row level security;
alter table public.fleet_risks enable row level security;
alter table public.fleet_controls enable row level security;
alter table public.fleet_sync_runs enable row level security;
alter table public.outbox enable row level security;

drop policy if exists "admin reads fleet clients" on public.fleet_clients;
create policy "admin reads fleet clients" on public.fleet_clients for select using (public.is_admin());
drop policy if exists "admin reads fleet pods" on public.fleet_pods;
create policy "admin reads fleet pods" on public.fleet_pods for select using (public.is_admin());
drop policy if exists "admin reads fleet queue" on public.fleet_queue;
create policy "admin reads fleet queue" on public.fleet_queue for select using (public.is_admin());
drop policy if exists "admin reads fleet money" on public.fleet_money;
create policy "admin reads fleet money" on public.fleet_money for select using (public.is_admin());
drop policy if exists "admin reads fleet risks" on public.fleet_risks;
create policy "admin reads fleet risks" on public.fleet_risks for select using (public.is_admin());
drop policy if exists "admin reads fleet controls" on public.fleet_controls;
create policy "admin reads fleet controls" on public.fleet_controls for select using (public.is_admin());
drop policy if exists "admin reads fleet sync runs" on public.fleet_sync_runs;
create policy "admin reads fleet sync runs" on public.fleet_sync_runs for select using (public.is_admin());
drop policy if exists "admin reads outbox" on public.outbox;
create policy "admin reads outbox" on public.outbox for select using (public.is_admin());

-- Live updates in the Fleet view (each table once; re-running skips tables already published).
do $$
declare t text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach t in array array['fleet_clients','fleet_pods','fleet_queue','fleet_money','fleet_risks','fleet_controls','fleet_sync_runs','outbox'] loop
      if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
        execute format('alter publication supabase_realtime add table public.%I', t);
      end if;
    end loop;
  end if;
end $$;

-- ===============================================================
-- Dec 7, 2026: client portal + admin rebuild (same as supabase/migration-orchestra-portal-dec7.sql)
-- ===============================================================
-- ---------------------------------------------------------------
-- audit_log: append-only
-- ---------------------------------------------------------------
create table if not exists public.audit_log (
  id            bigserial primary key,
  at            timestamptz not null default now(),
  station       text not null,                 -- D11.2, D8.1, admin, portal, ...
  item          text,                          -- the thing acted on: a lead id, a report id, a request id
  kind          text not null,                 -- lead.recorded, report.emailed, override.granted, ...
  actor         text,                          -- system | an admin's email | a client's account id
  business_id   uuid references public.profiles (id) on delete set null,
  target        text,                          -- an address or a site id; never a secret
  outcome       text not null check (outcome in ('done','held','gated','dry_run','refused','failed')),
  payload_hash  text,
  detail        text
);
create index if not exists audit_log_business_idx on public.audit_log (business_id, at desc);
create index if not exists audit_log_at_idx on public.audit_log (at desc);
alter table public.audit_log enable row level security;
drop policy if exists "admin reads audit log" on public.audit_log;
create policy "admin reads audit log" on public.audit_log for select using (public.is_admin());

create or replace function public.audit_log_append_only() returns trigger
language plpgsql as $$
begin
  raise exception 'audit_log is append-only';
end $$;
drop trigger if exists audit_log_no_update on public.audit_log;
create trigger audit_log_no_update before update or delete on public.audit_log
  for each row execute function public.audit_log_append_only();

-- ---------------------------------------------------------------
-- form_routes: which business a website form belongs to
-- ---------------------------------------------------------------
create table if not exists public.form_routes (
  form_name     text primary key,              -- the Netlify form name (or the form-owners.js key)
  business_id   uuid references public.profiles (id) on delete set null,
  business_name text,
  site_url      text,                          -- the client's site, for routing by site when names repeat
  alert_email   text,                          -- where the instant lead alert goes (forms not in form-owners.js)
  is_test       boolean not null default false,
  active        boolean not null default true,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index if not exists form_routes_business_idx on public.form_routes (business_id);
alter table public.form_routes enable row level security;
drop policy if exists "admin reads form routes" on public.form_routes;
create policy "admin reads form routes" on public.form_routes for select using (public.is_admin());

-- ---------------------------------------------------------------
-- leads (D11.2)
-- ---------------------------------------------------------------
create table if not exists public.leads (
  id                 uuid primary key default gen_random_uuid(),
  received_at        timestamptz not null default now(),
  business_id        uuid references public.profiles (id) on delete set null,
  form_name          text,
  business_key       text,                     -- the form-owners.js key, when the form is listed there
  submission_id      text unique,              -- Netlify's id: the same submission is stored once
  contact_name       text,
  email              text,
  phone              text,
  service            text,
  message            text,
  source_page        text,                     -- the page the form was sent from
  site_url           text,
  fields             jsonb not null default '{}'::jsonb,
  classification     text not null default 'real' check (classification in ('real','test','spam','duplicate','other')),
  class_reason       text,
  autopilot_lead_id  uuid
);
create index if not exists leads_business_idx on public.leads (business_id, received_at desc);
create index if not exists leads_class_idx on public.leads (business_id, classification, received_at);
alter table public.leads enable row level security;
drop policy if exists "admin reads leads" on public.leads;
create policy "admin reads leads" on public.leads for select using (public.is_admin());

-- ---------------------------------------------------------------
-- calls (D6.3): Front Desk calls per client
-- ---------------------------------------------------------------
create table if not exists public.calls (
  id              uuid primary key default gen_random_uuid(),
  created_at      timestamptz not null default now(),
  business_id     uuid references public.profiles (id) on delete set null,
  retell_call_id  text unique not null,
  agent_id        text,
  started_at      timestamptz,
  ended_at        timestamptz,
  duration_s      integer,
  caller_name     text,
  caller_number   text,                         -- the caller ID Retell reports
  callback_number text,                         -- a different number the caller gave, if any
  caller_email    text,
  tag             text,                         -- New lead | Existing customer | Complaint | Spam | Untagged
  is_lead         boolean not null default false,   -- tagged "New lead": a phone lead
  summary         text,
  transcript      text,
  ended_reason    text,
  emailed_at      timestamptz
);
create index if not exists calls_business_idx on public.calls (business_id, started_at desc);
alter table public.calls enable row level security;
drop policy if exists "admin reads calls" on public.calls;
create policy "admin reads calls" on public.calls for select using (public.is_admin());

-- ---------------------------------------------------------------
-- Google: access + monthly numbers
-- ---------------------------------------------------------------
create table if not exists public.google_connections (
  business_id       uuid primary key references public.profiles (id) on delete cascade,
  ga4_property_id   text,                       -- digits only, e.g. 412345678
  ga4_status        text not null default 'not_connected' check (ga4_status in ('not_connected','pending','connected','error')),
  ga4_connected_at  timestamptz,
  gbp_location_id   text,                       -- locations/123... (the Business Profile location)
  gbp_account_id    text,                       -- accounts/123... (needed for reviews)
  gbp_status        text not null default 'not_connected' check (gbp_status in ('not_connected','pending','connected','error')),
  gbp_connected_at  timestamptz,
  last_pull_at      timestamptz,
  last_error        text,
  updated_at        timestamptz not null default now()
);
alter table public.google_connections enable row level security;
drop policy if exists "admin reads google connections" on public.google_connections;
create policy "admin reads google connections" on public.google_connections for select using (public.is_admin());

create table if not exists public.google_metrics (
  business_id         uuid not null references public.profiles (id) on delete cascade,
  month               date not null,            -- first day of the month
  visitors            integer,                  -- GA4 active users
  form_conversions    integer,                  -- GA4 quote-form conversions (key events)
  gbp_calls           integer,                  -- calls from the Business Profile
  gbp_directions      integer,                  -- direction requests
  gbp_searches        integer,                  -- times the profile was shown in Search and Maps
  reviews_total       integer,
  rating              numeric(2,1),
  new_reviews         integer,
  ga4_pulled_at       timestamptz,
  gbp_pulled_at       timestamptz,
  primary key (business_id, month)
);
alter table public.google_metrics enable row level security;
drop policy if exists "admin reads google metrics" on public.google_metrics;
create policy "admin reads google metrics" on public.google_metrics for select using (public.is_admin());

-- ---------------------------------------------------------------
-- client_setup: onboarding state that can't be derived
-- ---------------------------------------------------------------
create table if not exists public.client_setup (
  business_id          uuid primary key references public.profiles (id) on delete cascade,
  site_url             text,                    -- the live site address
  site_live_at         timestamptz,
  domain_connected_at  timestamptz,
  front_desk_status    text not null default 'not_started' check (front_desk_status in ('not_started','setting_up','live')),
  front_desk_live_at   timestamptz,
  updated_at           timestamptz not null default now(),
  updated_by           text
);
alter table public.client_setup enable row level security;
drop policy if exists "admin reads client setup" on public.client_setup;
create policy "admin reads client setup" on public.client_setup for select using (public.is_admin());

-- ---------------------------------------------------------------
-- plan_overrides: admin goodwill, one tap, audit-logged
-- ---------------------------------------------------------------
create table if not exists public.plan_overrides (
  id           bigserial primary key,
  created_at   timestamptz not null default now(),
  business_id  uuid not null references public.profiles (id) on delete cascade,
  month        date not null,                   -- the month it applies to (first day)
  kind         text not null check (kind in ('extra_update')),
  amount       integer not null default 1 check (amount between 1 and 10),
  reason       text,
  granted_by   text not null,
  revoked_at   timestamptz
);
create index if not exists plan_overrides_business_idx on public.plan_overrides (business_id, month);
alter table public.plan_overrides enable row level security;
drop policy if exists "admin reads plan overrides" on public.plan_overrides;
create policy "admin reads plan overrides" on public.plan_overrides for select using (public.is_admin());

-- ---------------------------------------------------------------
-- value_reports (D8.1)
-- ---------------------------------------------------------------
create table if not exists public.value_reports (
  id            uuid primary key default gen_random_uuid(),
  business_id   uuid not null references public.profiles (id) on delete cascade,
  month         date not null,                  -- the month reported (first day)
  plan          text,
  status        text not null default 'ready' check (status in ('ready','needs_note','sent','held')),
  data          jsonb not null default '{}'::jsonb,
  note          text,                           -- what is being changed (required on a zero-lead month)
  generated_at  timestamptz not null default now(),
  emailed_at    timestamptz,
  email_outcome text,                           -- done | held | dry_run | failed
  unique (business_id, month)
);
alter table public.value_reports enable row level security;
drop policy if exists "admin reads value reports" on public.value_reports;
create policy "admin reads value reports" on public.value_reports for select using (public.is_admin());

-- ---------------------------------------------------------------
-- payments, risk_flags, incidents
-- ---------------------------------------------------------------
create table if not exists public.payments (
  id               bigserial primary key,
  stripe_event_id  text unique not null,
  business_id      uuid references public.profiles (id) on delete set null,
  kind             text not null check (kind in ('invoice_paid','invoice_failed','refund','dispute')),
  amount_cents     integer,
  currency         text,
  stripe_object_id text,                        -- in_..., ch_..., dp_...
  description      text,
  occurred_at      timestamptz not null default now()
);
create index if not exists payments_business_idx on public.payments (business_id, occurred_at desc);
alter table public.payments enable row level security;
drop policy if exists "admin reads payments" on public.payments;
create policy "admin reads payments" on public.payments for select using (public.is_admin());

create table if not exists public.risk_flags (
  id            bigserial primary key,
  opened_at     timestamptz not null default now(),
  business_id   uuid references public.profiles (id) on delete set null,
  kind          text not null check (kind in ('payment_failed','refund','dispute','request_two_rounds','report_needs_note','other')),
  source_id     text not null,                  -- the Stripe object, request id or report id it is about
  title         text not null,
  detail        text,
  resolved_at   timestamptz,
  resolved_by   text,
  unique (kind, source_id)
);
create index if not exists risk_flags_open_idx on public.risk_flags (resolved_at, opened_at);
alter table public.risk_flags enable row level security;
drop policy if exists "admin reads risk flags" on public.risk_flags;
create policy "admin reads risk flags" on public.risk_flags for select using (public.is_admin());

create table if not exists public.incidents (
  id            bigserial primary key,
  opened_at     timestamptz not null default now(),
  business_id   uuid references public.profiles (id) on delete set null,
  kind          text not null check (kind in ('site_down','other')),
  title         text not null,
  detail        text,
  closed_at     timestamptz,
  closed_by     text
);
create unique index if not exists incidents_one_open_idx on public.incidents (business_id, kind) where closed_at is null;
alter table public.incidents enable row level security;
drop policy if exists "admin reads incidents" on public.incidents;
create policy "admin reads incidents" on public.incidents for select using (public.is_admin());

-- ---------------------------------------------------------------
-- requests: the 2 small updates a month, as published
-- ---------------------------------------------------------------
alter table public.requests add column if not exists allowance_month date;
alter table public.requests add column if not exists counts_toward_allowance boolean not null default true;
update public.requests set counts_toward_allowance = false where type = 'fix_request' and counts_toward_allowance;
update public.requests set allowance_month = date_trunc('month', created_at at time zone 'America/New_York')::date
  where allowance_month is null;
create index if not exists requests_allowance_idx on public.requests (account_id, allowance_month);

-- Request types offered today: the published small updates (hours, prices and services, photos, a
-- seasonal special, words on a page), fixes (never count), and bigger work (quoted first, never counts).
-- Older types stay valid so existing rows keep their history.
alter table public.requests drop constraint if exists requests_type_check;
alter table public.requests add constraint requests_type_check
  check (type in ('menu_update','pricing_change','product_change','fix_request','blog_post','portal_service','other',
                  'special','hours_update','price_list','photo_drop','text_edit','bigger_change'));

-- ===============================================================
-- TRUST BUILD (Dec 12, 2026): identical to migration-trust-dec12.sql (kept in sync).
-- Later definitions here replace earlier ones of the same function.
-- ===============================================================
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

-- ===============================================================
-- FINISH RUN (Dec 13, 2026) — identical to migration-finish-dec13.sql (kept in sync).
-- Go-live date, the profile allowlist guard, free sales previews, request limits and the block list.
-- ===============================================================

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

-- ===============================================================
-- LEGAL REBUILD (Dec 17, 2026) — identical to migration-legal-dec17.sql (kept in sync).
-- ===============================================================
-- Sunstead Studio: the legal rebuild (Dec 17, 2026). Run once in the Supabase SQL editor, after
-- migration-finish-dec13.sql and before the deploy that carries the new Terms. Safe to run twice.
--
-- What it adds:
--   1. legal_documents   every published version of the Terms, the Privacy Policy and the Cancellation
--                        page: version, number, effective date, SHA-256 of the text, where it is readable.
--   2. agreements        the agreement log: who agreed to which document, which version (and its hash),
--                        when, how (checkout checkbox / portal / email reply), from which connection, and
--                        the checkout session. Cancellations are logged here too. Append-only.
--   3. legal_notices     who was sent which notice of a change, and the day it takes effect for them.
--   4. profiles          services_paused_at / services_paused_invoice (a payment unpaid for 14 days pauses
--                        the plan's services; the site and form alerts stay on).
--   5. the existing consent_records are copied into agreements, so the log starts complete.
--
-- Until it has run: the pages, checkout and cancelling work as before; agreement rows are skipped with a
-- log line (consent_records still gets its row); the Owner view's Legal panel says the migration is needed.

-- ---------------------------------------------------------------
-- 1. legal_documents
-- ---------------------------------------------------------------
create table if not exists public.legal_documents (
  document      text not null check (document in ('terms','privacy','cancellation')),
  version       text not null,                 -- the date it was published, YYYY-MM-DD
  number        integer not null,              -- 1, 2, 3 ... for people
  effective_on  date not null,
  sha256        text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  path          text not null,                 -- where this version is readable, e.g. /terms/2026-12-13/
  published_at  timestamptz not null default now(),
  primary key (document, version)
);
alter table public.legal_documents enable row level security;
drop policy if exists "anyone signed in reads legal documents" on public.legal_documents;
create policy "anyone signed in reads legal documents" on public.legal_documents for select using (auth.uid() is not null);

create or replace function public.legal_documents_append_only() returns trigger
language plpgsql as $$
begin
  raise exception 'legal_documents is append-only: a published version is never changed or removed';
end $$;
drop trigger if exists legal_documents_no_change on public.legal_documents;
create trigger legal_documents_no_change before update or delete on public.legal_documents
  for each row execute function public.legal_documents_append_only();

-- The versions as of this file. `npm run legal:publish` rewrites the block between the two markers from
-- netlify/lib/legal-versions.json, and a test fails if they differ.
-- legal_documents:start
insert into public.legal_documents (document, version, number, effective_on, sha256, path) values
  ('cancellation', '2026-12-17', 1, '2026-12-17', '9779cff756c7b0c0e01f82ba6825767805eebc18a5c9d5b028310a55946a4a06', '/cancel/'),
  ('privacy', '2026-12-13', 1, '2026-12-13', 'faa5f605ca9a82f044f0ab153c72da7290527eac1fd0d30b3706e51b4c117f68', '/privacy/2026-12-13/'),
  ('privacy', '2026-12-17', 2, '2026-12-17', 'b7abcc86d725d117062ea237ba69b2d4744c9082e0328f134bf02a89e780aa78', '/privacy/'),
  ('terms', '2026-12-13', 1, '2026-12-13', '071a4f9f659a35d3bdf0595b6db49a6f15d6a85101e92e442939a36edce31e88', '/terms/2026-12-13/'),
  ('terms', '2026-12-17', 2, '2026-12-17', '931999cb69a7aa2ed6b4480201dc9e6bb0cd34c188c4ae9475e4df42803ecacc', '/terms/')
on conflict (document, version) do nothing;
-- legal_documents:end

-- ---------------------------------------------------------------
-- 2. agreements: the agreement log
-- ---------------------------------------------------------------
-- No foreign keys on purpose: a record of what was agreed outlives a deleted account (it is kept with
-- the billing records). Written only by the server; a client can read their own rows and change none.
create table if not exists public.agreements (
  id                   bigint generated always as identity primary key,
  agreed_at            timestamptz not null default now(),
  client_id            uuid,                    -- the client account (profiles.id)
  user_id              uuid,                    -- the person who agreed (auth user), when known
  email                text,
  kind                 text not null default 'agreed' check (kind in ('agreed','cancelled','cancel_withdrawn')),
  document             text not null check (document in ('terms','privacy','cancellation')),
  version              text not null,
  hash                 text,                    -- SHA-256 of that version's text. Null only on rows copied
                                                -- from consent_records for a version older than legal_documents.
  method               text not null check (method in ('checkout checkbox','portal','email reply','owner action')),
  ip                   text,
  user_agent           text,
  checkout_session_id  text,
  detail               text,                    -- the wording shown: the checkbox line, the renewal line, what a cancel does
  recorded_by          text,                    -- 'client', 'stripe', or the admin who recorded an emailed reply
  source_ref           text not null            -- one row per event: a checkout session, a re-accept, a cancellation
);
create index if not exists agreements_client_idx on public.agreements (client_id, agreed_at desc);
create unique index if not exists agreements_once on public.agreements (document, kind, source_ref);
alter table public.agreements enable row level security;
drop policy if exists "read own agreements" on public.agreements;
create policy "read own agreements" on public.agreements for select using (public.can_access_business(client_id));

create or replace function public.agreements_append_only() returns trigger
language plpgsql as $$
begin
  if tg_op = 'DELETE' and old.agreed_at < now() - interval '7 years' then
    return old;
  end if;
  raise exception 'agreements is append-only';
end $$;
drop trigger if exists agreements_no_change on public.agreements;
create trigger agreements_no_change before update or delete on public.agreements
  for each row execute function public.agreements_append_only();

-- 5. Every acceptance already on record, copied in: one row for the Terms and one for the Privacy Policy.
-- (A client's quote-form consent line, surface 'form', is their customer's, not an agreement with us.)
insert into public.agreements (agreed_at, client_id, user_id, email, kind, document, version, hash, method, ip, user_agent, checkout_session_id, detail, recorded_by, source_ref)
select c.at, c.business_id, c.user_id, c.email, 'agreed', d.document,
       case d.document when 'terms' then c.terms_version else c.privacy_version end,
       l.sha256,
       case c.surface when 'checkout' then 'checkout checkbox' else 'portal' end,
       c.ip, c.user_agent,
       case when c.surface = 'checkout' and c.source_ref like 'cs\_%' then c.source_ref end,
       c.consent_text,
       case c.surface when 'checkout' then 'stripe' else 'client' end,
       'consent:' || c.id
from public.consent_records c
cross join (values ('terms'), ('privacy')) as d(document)
left join public.legal_documents l
  on l.document = d.document and l.version = case d.document when 'terms' then c.terms_version else c.privacy_version end
where c.surface in ('signup','checkout','reaccept')
  and (case d.document when 'terms' then c.terms_version else c.privacy_version end) is not null
on conflict (document, kind, source_ref) do nothing;

-- ---------------------------------------------------------------
-- 3. legal_notices: who was sent which notice
-- ---------------------------------------------------------------
create table if not exists public.legal_notices (
  id            bigint generated always as identity primary key,
  sent_at       timestamptz not null default now(),
  client_id     uuid not null,
  email         text not null,
  notice        text not null,                 -- e.g. 'change:2026-12-17' (the version the notice is about)
  documents     text not null,                 -- 'terms,privacy'
  effective_on  date not null,                 -- the day the new version applies to this client (sent + 30 days)
  template      text not null,                 -- the email pack template that was sent
  sent_by       text not null,                 -- the admin who pressed Send
  unique (notice, client_id)
);
create index if not exists legal_notices_client_idx on public.legal_notices (client_id, sent_at desc);
alter table public.legal_notices enable row level security;
drop policy if exists "read own legal notices" on public.legal_notices;
create policy "read own legal notices" on public.legal_notices for select using (public.can_access_business(client_id));

create or replace function public.legal_notices_append_only() returns trigger
language plpgsql as $$
begin
  raise exception 'legal_notices is append-only';
end $$;
drop trigger if exists legal_notices_no_change on public.legal_notices;
create trigger legal_notices_no_change before update or delete on public.legal_notices
  for each row execute function public.legal_notices_append_only();

-- ---------------------------------------------------------------
-- 4. profiles: plan services paused for an unpaid invoice
-- ---------------------------------------------------------------
-- Set by the daily billing run when an invoice has been unpaid for 14 days; cleared when it is paid.
-- The profile guard is an allowlist, so a client can't write either column.
alter table public.profiles add column if not exists services_paused_at timestamptz;
alter table public.profiles add column if not exists services_paused_invoice text;

select public.enforce_mfa_policies();

-- ---------------------------------------------------------------
-- Check: what the migration left in place (the result to paste back)
-- ---------------------------------------------------------------
select
  (select count(*) from pg_tables where schemaname = 'public' and tablename in ('legal_documents', 'agreements', 'legal_notices') and rowsecurity) as new_tables_with_rls,
  (select count(*) from public.legal_documents) as legal_versions,
  (select count(*) from pg_trigger where tgname in ('legal_documents_no_change', 'agreements_no_change', 'legal_notices_no_change')) as append_only_triggers,
  (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'profiles' and column_name in ('services_paused_at', 'services_paused_invoice')) as profile_columns_added,
  (select count(*) from public.agreements) as agreements_copied_in,
  (select count(*) from public.consent_records where surface in ('signup','checkout','reaccept') and terms_version is not null) as acceptances_on_record,
  (select count(*) from pg_policies where tablename in ('agreements', 'legal_notices') and cmd <> 'SELECT') as client_write_policies,
  (select count(*) from pg_tables where schemaname = 'public' and not rowsecurity) as public_tables_without_rls;
-- Expected: new_tables_with_rls 3, legal_versions 5, append_only_triggers 3, profile_columns_added 2,
-- agreements_copied_in about twice acceptances_on_record, client_write_policies 0, public_tables_without_rls 0.
