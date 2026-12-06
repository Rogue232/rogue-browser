-- Per-client vendor costs (Dec 6, 2026): what Sunstead pays a vendor for each client, inside the plan
-- price (a Retell phone number and agent for Front Desk, a domain registered at Porkbun), so nothing
-- keeps billing after a client leaves. Run once in the Supabase SQL editor. Safe to re-run.
--
--   vendor_resources   one row per thing a vendor bills Sunstead for, per client. Recording a new kind
--                      of per-client cost here is all it takes for the monthly audit to watch it.
--   vendor_teardowns   every release attempt when Front Desk ends (cancellation or a move down):
--                      client, what, when, and the vendor's answer. Failures stay flagged until resolved.
--   vendor_audit_runs  the monthly audit's result. Exceptions are named by client; an empty list means
--                      everything matched and no email went out.
-- Fixed overhead (Netlify, Google Workspace, Claude) is not tracked here. Only server functions write
-- these tables; admins read them through Row Level Security.

create table if not exists public.vendor_resources (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  account_id uuid references public.profiles (id) on delete set null,
  business_name text,
  vendor text not null,                 -- retell | porkbun | (any future per-client vendor)
  kind text not null,                   -- phone_number | agent | llm | domain | ...
  external_id text not null,            -- +18135550123 | agent_... | llm_... | example.com
  label text,
  needs_plan text,                      -- the plan that pays for it (front_desk); null = any active plan
  status text not null default 'active' check (status in ('active','released','release_failed','transferred')),
  released_at timestamptz,
  transfer_started_at timestamptz,      -- domains: when the free transfer back to the client began
  last_error text,
  unique (vendor, kind, external_id)
);
create index if not exists vendor_resources_account_idx on public.vendor_resources (account_id, status);

create table if not exists public.vendor_teardowns (
  id bigserial primary key,
  created_at timestamptz not null default now(),
  account_id uuid references public.profiles (id) on delete set null,
  business_name text,
  vendor text not null,
  kind text,
  external_id text,
  trigger text,                         -- subscription_ended | moved_off_front_desk
  ok boolean not null,
  attempts integer not null default 1,
  result text,                          -- the vendor's answer, or the error
  resolved_at timestamptz               -- set by hand once a failed release has been cleaned up
);
create index if not exists vendor_teardowns_open_idx on public.vendor_teardowns (ok, resolved_at);

create table if not exists public.vendor_audit_runs (
  id bigserial primary key,
  ran_at timestamptz not null default now(),
  month text not null,                  -- YYYY-MM
  exceptions jsonb not null default '[]'::jsonb,
  checked jsonb not null default '{}'::jsonb,
  emailed boolean not null default false
);
create index if not exists vendor_audit_runs_month_idx on public.vendor_audit_runs (month, ran_at desc);

alter table public.vendor_resources enable row level security;
alter table public.vendor_teardowns enable row level security;
alter table public.vendor_audit_runs enable row level security;

drop policy if exists "vendor_resources admin read" on public.vendor_resources;
create policy "vendor_resources admin read" on public.vendor_resources for select using (public.is_admin());
drop policy if exists "vendor_teardowns admin read" on public.vendor_teardowns;
create policy "vendor_teardowns admin read" on public.vendor_teardowns for select using (public.is_admin());
drop policy if exists "vendor_audit_runs admin read" on public.vendor_audit_runs;
create policy "vendor_audit_runs admin read" on public.vendor_audit_runs for select using (public.is_admin());
