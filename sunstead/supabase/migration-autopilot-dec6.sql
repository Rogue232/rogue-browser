-- Autopilot engine (Dec 6, 2026). Built dark: nothing here runs until AUTOPILOT_ENABLED=on is set in
-- Netlify AND a business row in netlify/lib/form-owners.js has autopilot: true. Today only the test
-- business ("sunstead-autopilot-test") has it. Run once in the Supabase SQL editor, after
-- migration-fleet-dec6.sql. Safe to re-run.
--
-- Who writes what: only server functions (service role) write these tables: form-forward (new leads),
-- autopilot-tap (Won / Lost / Job done), autopilot-run (scheduled follow-ups), autopilot-reply (a lead
-- replied). Admins read them through Row Level Security. Nobody writes from the browser.
-- Email only: there is no text-message path anywhere in this engine.

-- One row per lead from an Autopilot business's website form.
create table if not exists public.autopilot_leads (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  business_key text not null,                -- the form name key in netlify/lib/form-owners.js
  business_name text,
  is_test boolean not null default false,    -- true for the test business; kept out of client reports
  lead_name text,
  lead_email text,
  lead_phone text,
  service text,                              -- what they asked about, when the form has a service field
  status text not null default 'open' check (status in ('open','won','lost','done')),
  status_at timestamptz,
  won_at timestamptz,
  lost_at timestamptz,
  done_at timestamptz,
  replied_at timestamptz,                    -- first reply from the lead (stops the sequence)
  next_step text check (next_step in ('instant','day2','day7')),
  next_due_at timestamptz,
  sequence_stopped_at timestamptz,
  stop_reason text,                          -- won | lost | done | reply | finished | no_email
  review_requested_at timestamptz
);
create index if not exists autopilot_leads_due_idx on public.autopilot_leads (next_due_at) where next_step is not null;
create index if not exists autopilot_leads_business_idx on public.autopilot_leads (business_key, created_at);

-- Every email the engine sends (or holds during a Fleet Pause). One row per lead per step, so a
-- step can never go out twice: the unique key is the claim.
create table if not exists public.autopilot_sends (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  lead_id uuid not null references public.autopilot_leads (id) on delete cascade,
  business_key text not null,
  kind text not null check (kind in ('instant','day2','day7','review')),
  to_address text not null,
  status text not null default 'sending' check (status in ('sending','sent','held','failed')),
  attempts integer not null default 0,
  provider_id text,
  error text,
  sent_at timestamptz,
  unique (lead_id, kind)
);
create index if not exists autopilot_sends_business_idx on public.autopilot_sends (business_key, created_at);

-- What happened to each lead, in order: lead, won, lost, done, reply. The monthly counts read this.
create table if not exists public.autopilot_events (
  id bigserial primary key,
  created_at timestamptz not null default now(),
  lead_id uuid references public.autopilot_leads (id) on delete cascade,
  business_key text not null,
  kind text not null check (kind in ('lead','won','lost','done','reply')),
  detail text
);
create index if not exists autopilot_events_business_idx on public.autopilot_events (business_key, created_at);

-- Monthly report numbers per business: leads, instant replies, follow-ups sent, review requests,
-- replies, won, lost. Test leads are left out.
create or replace view public.autopilot_monthly as
with months as (
  select business_key, date_trunc('month', created_at) as month from public.autopilot_events
  union
  select business_key, date_trunc('month', created_at) from public.autopilot_sends
)
select
  m.business_key,
  m.month,
  (select count(*) from public.autopilot_events e join public.autopilot_leads l on l.id = e.lead_id
     where e.business_key = m.business_key and date_trunc('month', e.created_at) = m.month and e.kind = 'lead' and not l.is_test) as leads,
  (select count(*) from public.autopilot_sends s join public.autopilot_leads l on l.id = s.lead_id
     where s.business_key = m.business_key and date_trunc('month', s.created_at) = m.month and s.kind = 'instant' and s.status = 'sent' and not l.is_test) as instant_replies,
  (select count(*) from public.autopilot_sends s join public.autopilot_leads l on l.id = s.lead_id
     where s.business_key = m.business_key and date_trunc('month', s.created_at) = m.month and s.kind in ('day2','day7') and s.status = 'sent' and not l.is_test) as follow_ups_sent,
  (select count(*) from public.autopilot_sends s join public.autopilot_leads l on l.id = s.lead_id
     where s.business_key = m.business_key and date_trunc('month', s.created_at) = m.month and s.kind = 'review' and s.status = 'sent' and not l.is_test) as review_requests,
  (select count(*) from public.autopilot_events e join public.autopilot_leads l on l.id = e.lead_id
     where e.business_key = m.business_key and date_trunc('month', e.created_at) = m.month and e.kind = 'reply' and not l.is_test) as replies,
  (select count(*) from public.autopilot_events e join public.autopilot_leads l on l.id = e.lead_id
     where e.business_key = m.business_key and date_trunc('month', e.created_at) = m.month and e.kind = 'won' and not l.is_test) as won,
  (select count(*) from public.autopilot_events e join public.autopilot_leads l on l.id = e.lead_id
     where e.business_key = m.business_key and date_trunc('month', e.created_at) = m.month and e.kind = 'lost' and not l.is_test) as lost
from months m;

alter table public.autopilot_leads enable row level security;
alter table public.autopilot_sends enable row level security;
alter table public.autopilot_events enable row level security;

drop policy if exists "autopilot_leads admin read" on public.autopilot_leads;
create policy "autopilot_leads admin read" on public.autopilot_leads for select using (public.is_admin());
drop policy if exists "autopilot_sends admin read" on public.autopilot_sends;
create policy "autopilot_sends admin read" on public.autopilot_sends for select using (public.is_admin());
drop policy if exists "autopilot_events admin read" on public.autopilot_events;
create policy "autopilot_events admin read" on public.autopilot_events for select using (public.is_admin());

-- The view runs with the caller's rights, so only admins see rows.
alter view public.autopilot_monthly set (security_invoker = true);
