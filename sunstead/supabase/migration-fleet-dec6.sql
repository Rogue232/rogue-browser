-- Fleet (Dec 6, 2026): the owner's HQ app pushes its fleet data here, and the admin Fleet view
-- reads it. Run once in the Supabase SQL editor, after migration-plans-dec6.sql. Safe to re-run.
--
-- Who writes what:
--   fleet_clients, fleet_pods, fleet_queue, fleet_money, fleet_risks, fleet_sync_runs
--     -> only the fleet-sync function (service role), from signed HQ pushes.
--   fleet_controls (the Fleet Pause switch)
--     -> only the fleet-control function (service role), after it checks the signed-in admin.
--   outbox (emails held while the fleet is paused)
--     -> only server functions (service role).
-- Admins read everything through Row Level Security; nobody writes from the browser.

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
