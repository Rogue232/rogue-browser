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
