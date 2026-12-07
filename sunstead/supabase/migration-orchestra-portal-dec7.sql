-- Client portal + admin rebuild (Dec 7, 2026). ORCHESTRA phase 1: the data the portal reports from.
-- Run once in the Supabase SQL editor, after every earlier migration. Safe to re-run.
--
-- Who writes what: only server functions (service role) write these tables. Admins read them through
-- Row Level Security. Clients never read them directly: the portal-data function reads them for the
-- signed-in client and returns only what that client's plan includes (calls only on Front Desk,
-- follow-up status only on Autopilot and Front Desk). So every table here is admin read only.
--
--   audit_log          every outbound action and gate decision; append-only (updates and deletes refused)
--   form_routes        a client's website form -> their business (form-owners.js stays the seed and fallback)
--   leads              every client-site submission, classified once: real | test | spam | duplicate
--   calls              every Front Desk call answered for a client (summary + full transcript)
--   google_connections a client's GA4 property and Google Business Profile, and whether access is granted
--   google_metrics     the monthly numbers pulled from GA4 and the Business Profile (null = not pulled)
--   client_setup       onboarding checklist state that isn't derived (site live, domain, phone line)
--   plan_overrides     admin goodwill (one extra small update this month, and so on), audit-logged
--   value_reports      each client's monthly report (D8.1): the numbers, a note, and delivery state
--   payments           Stripe invoices paid or failed, refunds and disputes (billing history)
--   risk_flags         billing exceptions for the owner: failed payments, refunds, disputes
--   incidents          things that broke: a site down two checks in a row
-- Plus two request columns: allowance_month (which month's 2 small updates a request counts toward)
-- and counts_toward_allowance (fixes and quoted work never count).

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
  classification     text not null default 'real' check (classification in ('real','test','spam','duplicate')),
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
