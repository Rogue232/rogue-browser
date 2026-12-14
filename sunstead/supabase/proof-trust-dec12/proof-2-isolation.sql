-- PROOF, step 3 (see README.md in this folder): Client A cannot read or change Client B's data.
--
-- Run it after proof-1-setup.sql. It changes nothing that stays: every check runs inside a block that
-- is rolled back at the end, including the extra rows it adds just for the check (a stored file in each
-- client's folder, a consent record for each, and a pretend authenticator for Client A).
--
-- How a check works: the SQL editor normally runs as the database owner, which skips Row Level
-- Security. Each check switches to the role the website's own API uses for a signed-in person
-- ("authenticated"), with that person's session details (who they are, and whether this session used
-- a two-step code: aal1 = password only, aal2 = password + code), runs one query, and switches back.
-- That is exactly what the database sees when that person's browser asks for data.
--
-- Dec 13, 2026: 25 more checks (a client can't move their own charge date, plan, rate or account type;
-- the previews, request limits, block list, email log and Google profile records are closed to clients
-- and to signed-out visitors, so a client can't mark their own Google profile "connected"). They need
-- supabase/migration-finish-dec13.sql; without it they report "skipped".
--
-- Dec 14, 2026 (the Fleet): 12 more. Fleet Pause, the held-email outbox, the vulnerability board and the
-- Google review drafts are closed to clients and to signed-out visitors, and the database itself
-- refuses two things even from the owner: closing a vulnerability without saying how it was verified,
-- and marking a review reply posted when nobody approved it. They need section 10 of the same
-- migration; without it they report "skipped".
--
-- The result has one row per check: who was signed in, the query, what should happen, what did, pass.
-- Paste the whole result back. Every row should say pass = true.
-- proof-4-cleanup.sql removes the sunstead_proof schema this creates.

create schema if not exists sunstead_proof;

-- Run one query as a signed-in person (or signed out, when uid is null). Returns its single value as
-- text, or 'refused: <the database's reason>'.
create or replace function sunstead_proof.as_user(uid uuid, aal text, q text) returns text
language plpgsql as $$
declare r text;
begin
  begin
    perform set_config('request.jwt.claims',
      case when uid is null then json_build_object('role', 'anon')::text
           else json_build_object('sub', uid, 'role', 'authenticated', 'aal', aal)::text end, true);
    perform set_config('role', case when uid is null then 'anon' else 'authenticated' end, true);
    execute q into r;
    perform set_config('role', 'none', true);
    perform set_config('request.jwt.claims', '', true);
    return coalesce(r, '(no row)');
  exception when others then
    -- Everything inside this block is undone here, the role switch included.
    return 'refused: ' || sqlerrm;
  end;
end $$;

-- Run a list of checks; each is {who, aal, q, want, note}. {A} and {B} stand for the two account ids.
create or replace function sunstead_proof.check(a uuid, b uuid, checks jsonb, first_step int, sim_files boolean, sim_mfa boolean)
returns jsonb
language plpgsql as $$
declare e jsonb; who uuid; q text; got text; want text; ok boolean; i int := first_step; out_acc jsonb := '[]'::jsonb;
begin
  for e in select x from jsonb_array_elements(checks) x loop
    i := i + 1;
    who := case e->>'who' when 'Client A' then a when 'Client B' then b else null end;
    q := replace(replace(e->>'q', '{A}', quote_literal(a::text) || '::uuid'), '{B}', quote_literal(b::text) || '::uuid');
    got := sunstead_proof.as_user(who, coalesce(nullif(e->>'aal', ''), 'aal1'), q);
    want := e->>'want';
    if want = 'FILES' then want := case when sim_files then '1' else 'skipped' end; end if;
    if want = 'MFA0' then want := case when sim_mfa then '0' else 'skipped' end; end if;
    if want = 'MFA2' then want := case when sim_mfa then '2' else 'skipped' end; end if;
    ok := case when want = 'refused' then got like 'refused:%'
               when want = 'skipped' then null
               else got = want end;
    out_acc := out_acc || jsonb_build_object(
      'step', i,
      'who', (e->>'who') || case when e ? 'note' then ' (' || (e->>'note') || ')'
                                 when coalesce(e->>'aal', '') = '' then '' else ' (' || (e->>'aal') || ')' end,
      'q', replace(replace(e->>'q', '{A}', '''<Client A id>'''), '{B}', '''<Client B id>'''),
      'want', case when want = 'skipped' then 'skipped: the test row could not be added from SQL' else want end,
      'got', got, 'ok', ok);
  end loop;
  return out_acc;
end $$;

create or replace function sunstead_proof.run()
returns table (step int, signed_in_as text, query text, expected text, got text, pass boolean)
language plpgsql as $$
declare
  a uuid; b uuid; adm uuid;
  acc jsonb := '[]'::jsonb;
  sim_files boolean := false;
  sim_mfa boolean := false;
  got text;
  main jsonb := jsonb_build_array(
    -- Client A, password-only session (Client A has no authenticator yet)
    jsonb_build_object('who', 'Client A', 'aal', 'aal1', 'q', 'select count(*) from public.leads where business_id = {B}', 'want', '0'),
    jsonb_build_object('who', 'Client A', 'aal', 'aal1', 'q', 'select count(*) from public.leads', 'want', '2'),
    jsonb_build_object('who', 'Client A', 'aal', 'aal1', 'q', 'select count(*) from public.leads where classification = ''real''', 'want', '1'),
    jsonb_build_object('who', 'Client A', 'aal', 'aal1', 'q', 'select count(*) from public.calls where business_id = {B}', 'want', '0'),
    jsonb_build_object('who', 'Client A', 'aal', 'aal1', 'q', 'select count(*) from public.calls', 'want', '1'),
    jsonb_build_object('who', 'Client A', 'aal', 'aal1', 'q', 'select count(*) from public.client_files where business_id = {B}', 'want', '0'),
    jsonb_build_object('who', 'Client A', 'aal', 'aal1', 'q', 'select count(*) from public.client_files', 'want', '1'),
    jsonb_build_object('who', 'Client A', 'aal', 'aal1', 'q', 'select count(*) from storage.objects where bucket_id = ''request-files'' and name like {B}::text || ''/%''', 'want', '0'),
    jsonb_build_object('who', 'Client A', 'aal', 'aal1', 'q', 'select count(*) from storage.objects where bucket_id = ''request-files'' and name like {A}::text || ''/%''', 'want', 'FILES'),
    jsonb_build_object('who', 'Client A', 'aal', 'aal1', 'q', 'select count(*) from public.payments where business_id = {B}', 'want', '0'),
    jsonb_build_object('who', 'Client A', 'aal', 'aal1', 'q', 'select count(*) from public.payments', 'want', '0'),
    jsonb_build_object('who', 'Client A', 'aal', 'aal1', 'q', 'select coalesce((select stripe_customer_id from public.profiles where id = {B}), ''(no row)'')', 'want', '(no row)'),
    jsonb_build_object('who', 'Client A', 'aal', 'aal1', 'q', 'select count(*) from public.profiles', 'want', '1'),
    jsonb_build_object('who', 'Client A', 'aal', 'aal1', 'q', 'select count(*) from public.consent_records where business_id = {B}', 'want', '0'),
    jsonb_build_object('who', 'Client A', 'aal', 'aal1', 'q', 'select count(*) from public.consent_records where business_id = {A}', 'want', '1'),
    jsonb_build_object('who', 'Client A', 'aal', 'aal1', 'q', 'select count(*) from public.deletion_requests where business_id = {B}', 'want', '0'),
    jsonb_build_object('who', 'Client A', 'aal', 'aal1', 'q', 'select count(*) from public.mfa_backup_codes', 'want', '0'),
    jsonb_build_object('who', 'Client A', 'aal', 'aal1', 'q', 'select count(*) from public.auth_attempts', 'want', '0'),
    jsonb_build_object('who', 'Client A', 'aal', 'aal1', 'q', 'select count(*) from public.auth_locks', 'want', '0'),
    jsonb_build_object('who', 'Client A', 'aal', 'aal1', 'q', 'with u as (update public.leads set contact_name = ''changed by A'' where business_id = {B} returning 1) select count(*) from u', 'want', '0'),
    jsonb_build_object('who', 'Client A', 'aal', 'aal1', 'q', 'with d as (delete from public.leads where business_id = {B} returning 1) select count(*) from d', 'want', '0'),
    jsonb_build_object('who', 'Client A', 'aal', 'aal1', 'q', 'with i as (insert into public.leads (business_id, form_name) values ({B}, ''forged'') returning 1) select count(*) from i', 'want', 'refused'),
    jsonb_build_object('who', 'Client A', 'aal', 'aal1', 'q', 'with u as (update public.profiles set business_name = ''changed by A'' where id = {B} returning 1) select count(*) from u', 'want', '0'),
    jsonb_build_object('who', 'Client A', 'aal', 'aal1', 'q', 'with u as (update public.profiles set is_admin = true where id = {A} returning 1) select count(*) from u', 'want', 'refused'),
    jsonb_build_object('who', 'Client A', 'aal', 'aal1', 'q', 'with i as (insert into public.consent_records (business_id, surface, consent_text) values ({A}, ''signup'', ''forged'') returning 1) select count(*) from i', 'want', 'refused'),
    -- Client B the other way round
    jsonb_build_object('who', 'Client B', 'aal', 'aal1', 'q', 'select count(*) from public.leads where business_id = {A}', 'want', '0'),
    jsonb_build_object('who', 'Client B', 'aal', 'aal1', 'q', 'select count(*) from public.calls where business_id = {A}', 'want', '0'),
    jsonb_build_object('who', 'Client B', 'aal', 'aal1', 'q', 'select count(*) from public.client_files where business_id = {A}', 'want', '0'),
    jsonb_build_object('who', 'Client B', 'aal', 'aal1', 'q', 'select count(*) from public.payments where business_id = {A}', 'want', '0'),
    -- Nobody signed in
    jsonb_build_object('who', 'Signed out', 'aal', '', 'q', 'select count(*) from public.leads', 'want', '0'),
    jsonb_build_object('who', 'Signed out', 'aal', '', 'q', 'select count(*) from public.consent_records', 'want', '0'));
  mfa jsonb := jsonb_build_array(
    jsonb_build_object('who', 'Client A', 'aal', 'aal1', 'note', 'two-step on, password only', 'q', 'select count(*) from public.leads where business_id = {A}', 'want', 'MFA0'),
    jsonb_build_object('who', 'Client A', 'aal', 'aal1', 'note', 'two-step on, password only', 'q', 'select count(*) from public.profiles', 'want', 'MFA0'),
    jsonb_build_object('who', 'Client A', 'aal', 'aal2', 'note', 'two-step on, with the code', 'q', 'select count(*) from public.leads where business_id = {A}', 'want', 'MFA2'),
    jsonb_build_object('who', 'Client A', 'aal', 'aal2', 'note', 'two-step on, with the code', 'q', 'select count(*) from public.leads where business_id = {B}', 'want', '0'));
  -- Dec 13, 2026. A client can't move their own charge date, plan or rate (the profile guard is an
  -- allowlist), can still edit the four fields that are theirs, and reads nothing from the tables behind
  -- the previews, the request limits, the block list, the email log and the Google profile records
  -- (so no client can mark their own profile "connected"). Run only once
  -- supabase/migration-finish-dec13.sql is in (until then these rows say "skipped").
  dec13 jsonb := jsonb_build_array(
    jsonb_build_object('who', 'Client A', 'aal', 'aal1', 'q', 'with u as (update public.profiles set trial_ends_at = now() + interval ''10 years'' where id = {A} returning 1) select count(*) from u', 'want', 'refused'),
    jsonb_build_object('who', 'Client A', 'aal', 'aal1', 'q', 'with u as (update public.profiles set go_live_at = now() where id = {A} returning 1) select count(*) from u', 'want', 'refused'),
    jsonb_build_object('who', 'Client A', 'aal', 'aal1', 'q', 'with u as (update public.profiles set plan = case plan when ''front_desk'' then ''core'' else ''front_desk'' end where id = {A} returning 1) select count(*) from u', 'want', 'refused'),
    jsonb_build_object('who', 'Client A', 'aal', 'aal1', 'q', 'with u as (update public.profiles set account_type = case account_type when ''comp'' then ''paid'' else ''comp'' end where id = {A} returning 1) select count(*) from u', 'want', 'refused'),
    jsonb_build_object('who', 'Client A', 'aal', 'aal1', 'q', 'with u as (update public.profiles set locked_rate_cents = coalesce(locked_rate_cents, 0) + 100 where id = {A} returning 1) select count(*) from u', 'want', 'refused'),
    jsonb_build_object('who', 'Client A', 'aal', 'aal1', 'q', 'with u as (update public.profiles set stripe_customer_id = ''cus_other'' where id = {A} returning 1) select count(*) from u', 'want', 'refused'),
    jsonb_build_object('who', 'Client A', 'aal', 'aal1', 'q', 'with u as (update public.profiles set phone = ''555 0100'' where id = {A} returning 1) select count(*) from u', 'want', '1'),
    jsonb_build_object('who', 'Client A', 'aal', 'aal1', 'q', 'select count(*) from public.previews', 'want', '0'),
    jsonb_build_object('who', 'Client A', 'aal', 'aal1', 'q', 'select count(*) from public.rate_events', 'want', '0'),
    jsonb_build_object('who', 'Client A', 'aal', 'aal1', 'q', 'select count(*) from public.ip_blocks', 'want', '0'),
    jsonb_build_object('who', 'Client A', 'aal', 'aal1', 'q', 'select count(*) from public.email_sends', 'want', '0'),
    jsonb_build_object('who', 'Client A', 'aal', 'aal1', 'q', 'with u as (update public.previews set status = ''paid'' returning 1) select count(*) from u', 'want', '0'),
    jsonb_build_object('who', 'Client A', 'aal', 'aal1', 'q', 'with d as (delete from public.ip_blocks returning 1) select count(*) from d', 'want', '0'),
    jsonb_build_object('who', 'Client A', 'aal', 'aal1', 'q', 'with d as (delete from public.rate_events returning 1) select count(*) from d', 'want', '0'),
    jsonb_build_object('who', 'Client A', 'aal', 'aal1', 'q', 'with i as (insert into public.ip_blocks (ip) values (''203.0.113.250'') returning 1) select count(*) from i', 'want', 'refused'),
    jsonb_build_object('who', 'Client A', 'aal', 'aal1', 'q', 'with i as (insert into public.email_sends (template, event_key) values (''F1'', ''forged'') returning 1) select count(*) from i', 'want', 'refused'),
    jsonb_build_object('who', 'Signed out', 'aal', '', 'q', 'select count(*) from public.previews', 'want', '0'),
    jsonb_build_object('who', 'Signed out', 'aal', '', 'q', 'select count(*) from public.rate_events', 'want', '0'),
    jsonb_build_object('who', 'Signed out', 'aal', '', 'q', 'select count(*) from public.ip_blocks', 'want', '0'),
    jsonb_build_object('who', 'Signed out', 'aal', '', 'q', 'with i as (insert into public.rate_events (bucket, key) values (''auth.recover'', ''forged'') returning 1) select count(*) from i', 'want', 'refused'),
    jsonb_build_object('who', 'Client A', 'aal', 'aal1', 'q', 'select count(*) from public.gbp_profiles', 'want', '0'),
    jsonb_build_object('who', 'Client A', 'aal', 'aal1', 'q', 'with u as (update public.gbp_profiles set manager_confirmed_at = now() returning 1) select count(*) from u', 'want', '0'),
    jsonb_build_object('who', 'Client A', 'aal', 'aal1', 'q', 'with i as (insert into public.gbp_profiles (business_id, manager_confirmed_at) values ({B}, now()) returning 1) select count(*) from i', 'want', 'refused'),
    jsonb_build_object('who', 'Signed out', 'aal', '', 'q', 'select count(*) from public.gbp_profiles', 'want', '0'),
    jsonb_build_object('who', 'Client A', 'aal', 'aal1', 'q', 'select count(*) from public.pod_switches', 'want', '0'),
    jsonb_build_object('who', 'Client A', 'aal', 'aal1', 'q', 'with u as (update public.pod_switches set stopped = false returning 1) select count(*) from u', 'want', '0'),
    jsonb_build_object('who', 'Client A', 'aal', 'aal1', 'q', 'with i as (insert into public.pod_runs (pod, outcome) values (''autopilot.activation'', ''ok'') returning 1) select count(*) from i', 'want', 'refused'),
    jsonb_build_object('who', 'Signed out', 'aal', '', 'q', 'select count(*) from public.pod_runs', 'want', '0'));
  -- Dec 14, 2026: the Fleet's tables (section 10 of supabase/migration-finish-dec13.sql).
  fleet jsonb := jsonb_build_array(
    jsonb_build_object('who', 'Client A', 'aal', 'aal1', 'q', 'select count(*) from public.fleet_controls', 'want', '0'),
    jsonb_build_object('who', 'Client A', 'aal', 'aal1', 'q', 'with u as (update public.fleet_controls set paused = not paused returning 1) select count(*) from u', 'want', '0'),
    jsonb_build_object('who', 'Client A', 'aal', 'aal1', 'q', 'select count(*) from public.outbox', 'want', '0'),
    jsonb_build_object('who', 'Client A', 'aal', 'aal1', 'q', 'select count(*) from public.vulnerabilities', 'want', '0'),
    jsonb_build_object('who', 'Client A', 'aal', 'aal1', 'q', 'with u as (update public.vulnerabilities set status = ''verified'', verified_at = now(), verified_how = ''forged'' returning 1) select count(*) from u', 'want', '0'),
    jsonb_build_object('who', 'Client A', 'aal', 'aal1', 'q', 'select count(*) from public.gbp_reviews', 'want', '0'),
    jsonb_build_object('who', 'Client A', 'aal', 'aal1', 'q', 'with i as (insert into public.gbp_reviews (business_id, review_id, draft, draft_status, decided_by) values ({A}, ''forged'', ''forged'', ''approved'', ''client'') returning 1) select count(*) from i', 'want', 'refused'),
    jsonb_build_object('who', 'Signed out', 'aal', '', 'q', 'select count(*) from public.vulnerabilities', 'want', '0'),
    jsonb_build_object('who', 'Signed out', 'aal', '', 'q', 'select count(*) from public.outbox', 'want', '0'));
  has_fleet boolean := to_regclass('public.fleet_controls') is not null and to_regclass('public.outbox') is not null
    and to_regclass('public.vulnerabilities') is not null and to_regclass('public.gbp_reviews') is not null;
  was_paused boolean;
  has_dec13 boolean := to_regclass('public.previews') is not null and to_regclass('public.rate_events') is not null
    and to_regclass('public.ip_blocks') is not null and to_regclass('public.email_sends') is not null
    and to_regclass('public.gbp_profiles') is not null and to_regclass('public.pod_switches') is not null
    and to_regclass('public.pod_runs') is not null;
begin
  select id into a from auth.users where lower(email) = 'delivered+sunstead-proof-a@resend.dev';
  select id into b from auth.users where lower(email) = 'delivered+sunstead-proof-b@resend.dev';
  if a is null or b is null then raise exception 'Run README steps 1 and 2 first (test accounts not found).'; end if;
  if (select count(*) from public.leads where business_id = b) < 2 then raise exception 'Run proof-1-setup.sql first.'; end if;
  if exists (select 1 from auth.mfa_factors where user_id = a and status = 'verified') then
    raise exception 'Client A already has two-step sign-in. Run this before the portal demo (README step 4).';
  end if;
  select id into adm from public.profiles where is_admin order by created_at limit 1;

  begin
    -- Rows that exist only for these checks (all rolled back at the end).
    begin
      insert into storage.objects (bucket_id, name) values
        ('request-files', a::text || '/proof-a-upload.jpg'),
        ('request-files', b::text || '/proof-b-upload.jpg');
      sim_files := true;
    exception when others then sim_files := false;
    end;
    insert into public.consent_records (business_id, user_id, email, surface, terms_version, privacy_version, consent_text, source_ref) values
      (a, a, 'delivered+sunstead-proof-a@resend.dev', 'reaccept', 'proof', 'proof', 'PROOF: seeded for the isolation check', 'proof-consent-a'),
      (b, b, 'delivered+sunstead-proof-b@resend.dev', 'reaccept', 'proof', 'proof', 'PROOF: seeded for the isolation check', 'proof-consent-b');

    acc := sunstead_proof.check(a, b, main, 0, sim_files, false);

    -- Dec 13: one row in each new table, so "0" below means "hidden", not "empty".
    if has_dec13 then
      insert into public.previews (token, business_name, email, preview_url, build, plan)
        values ('0123456789abcdef0123456789abcdef', 'PROOF Client B', 'delivered+sunstead-proof-b@resend.dev', 'https://example.com/proof', 'one_pager_launch', 'core');
      insert into public.rate_events (bucket, key) values ('auth.recover', 'ip:203.0.113.1');
      insert into public.ip_blocks (ip, reason) values ('203.0.113.1', 'PROOF: seeded for the isolation check');
      insert into public.email_sends (template, event_key, business_id, to_email, subject, status)
        values ('F1', 'proof-isolation', a, 'delivered+sunstead-proof-a@resend.dev', 'PROOF', 'sent');
      insert into public.gbp_profiles (business_id, details, details_confirmed_at) values (a, '{"name":"PROOF Client A"}'::jsonb, now())
        on conflict (business_id) do update set manager_confirmed_at = null;
      insert into public.pod_switches (pod, scope, stopped, reason) values ('proof.pod', 'all', true, 'PROOF: seeded for the isolation check')
        on conflict (pod, scope) do update set stopped = true;
      insert into public.pod_runs (pod, outcome, summary) values ('proof.pod', 'failed', 'PROOF: seeded for the isolation check');
      acc := acc || sunstead_proof.check(a, b, dec13, jsonb_array_length(acc), sim_files, false);
      -- Nothing Client A tried changed their own money fields or the seeded rows (read as the database owner).
      got := (select concat_ws(',', (trial_ends_at is null or trial_ends_at < now() + interval '5 years')::text, coalesce(account_type, ''), (select count(*) from public.ip_blocks where ip = '203.0.113.1')::text, (select status from public.previews where token = '0123456789abcdef0123456789abcdef'),
                (select (manager_confirmed_at is null)::text from public.gbp_profiles where business_id = a))
                from public.profiles where id = a);
      acc := acc || jsonb_build_object('step', jsonb_array_length(acc) + 1, 'who', 'Database owner, after A''s attempts (Dec 13)',
        'q', 'Client A''s charge date and account type, the seeded block and preview, and "Google profile not confirmed", read back',
        'want', 'true,' || coalesce((select account_type from public.profiles where id = a), '') || ',1,open,true', 'got', got,
        'ok', got = 'true,' || coalesce((select account_type from public.profiles where id = a), '') || ',1,open,true');
    else
      acc := acc || jsonb_build_object('step', jsonb_array_length(acc) + 1, 'who', 'Dec 13 checks',
        'q', '(the profile guard and the five new tables)', 'want', 'skipped: run supabase/migration-finish-dec13.sql first', 'got', 'skipped', 'ok', null);
    end if;

    -- Dec 14, the Fleet: one row in each table, so "0" means "hidden", not "empty".
    if has_fleet then
      insert into public.fleet_controls (id, paused) values (1, false) on conflict (id) do nothing;
      select paused into was_paused from public.fleet_controls where id = 1;
      insert into public.outbox (to_addresses, subject, body) values (array['delivered+sunstead-proof-b@resend.dev'], 'PROOF', 'PROOF: seeded for the isolation check');
      insert into public.vulnerabilities (check_key, scope, severity, title) values ('proof:isolation', 'proof', 'minor', 'PROOF: seeded for the isolation check');
      insert into public.gbp_reviews (business_id, review_id, stars, draft, draft_status) values (b, 'proof-review', 5, 'PROOF: seeded for the isolation check', 'drafted');
      acc := acc || sunstead_proof.check(a, b, fleet, jsonb_array_length(acc), sim_files, false);
      -- Two rules the database keeps even for the owner.
      begin
        update public.vulnerabilities set status = 'verified' where check_key = 'proof:isolation';
        got := 'closed';
      exception when check_violation then got := 'refused';
      end;
      acc := acc || jsonb_build_object('step', jsonb_array_length(acc) + 1, 'who', 'Database owner',
        'q', 'update public.vulnerabilities set status = ''verified'' (with no "how it was verified")', 'want', 'refused', 'got', got, 'ok', got = 'refused');
      begin
        update public.gbp_reviews set draft_status = 'posted' where review_id = 'proof-review';
        got := 'posted';
      exception when check_violation then got := 'refused';
      end;
      acc := acc || jsonb_build_object('step', jsonb_array_length(acc) + 1, 'who', 'Database owner',
        'q', 'update public.gbp_reviews set draft_status = ''posted'' (with nobody having approved it)', 'want', 'refused', 'got', got, 'ok', got = 'refused');
      -- Nothing Client A tried changed the pause, the board or the drafts.
      got := concat_ws(',', (select (paused = was_paused)::text from public.fleet_controls where id = 1),
        (select status from public.vulnerabilities where check_key = 'proof:isolation'),
        (select count(*) from public.gbp_reviews where review_id = 'forged')::text,
        (select draft_status from public.gbp_reviews where review_id = 'proof-review'));
      acc := acc || jsonb_build_object('step', jsonb_array_length(acc) + 1, 'who', 'Database owner, after A''s attempts (the Fleet)',
        'q', 'Fleet Pause unchanged, the seeded vulnerability, forged review rows, the seeded draft, read back',
        'want', 'true,open,0,drafted', 'got', got, 'ok', got = 'true,open,0,drafted');
    else
      acc := acc || jsonb_build_object('step', jsonb_array_length(acc) + 1, 'who', 'Dec 14 checks (the Fleet)',
        'q', '(Fleet Pause, the outbox, the vulnerability board, Google review drafts)', 'want', 'skipped: run supabase/migration-finish-dec13.sql (section 10) first', 'got', 'skipped', 'ok', null);
    end if;

    -- Client B's rows are untouched after everything Client A tried (read as the database owner).
    got := (select count(*)::text from public.leads where business_id = b and contact_name like 'Proof Lead B%');
    acc := acc || jsonb_build_object('step', jsonb_array_length(acc) + 1, 'who', 'Database owner, after A''s attempts',
      'q', 'select count(*) from public.leads where business_id = ''<Client B id>'' and contact_name like ''Proof Lead B%''',
      'want', '2', 'got', got, 'ok', got = '2');

    -- Two-step sign-in, enforced by the database: give Client A a verified authenticator.
    begin
      insert into auth.mfa_factors (id, user_id, friendly_name, factor_type, status, created_at, updated_at)
      values (gen_random_uuid(), a, 'sunstead-proof-check', 'totp', 'verified', now(), now());
      sim_mfa := true;
    exception when others then sim_mfa := false;
    end;
    acc := acc || sunstead_proof.check(a, b, mfa, jsonb_array_length(acc), sim_files, sim_mfa);

    -- The owner account reads every client's rows.
    if adm is not null then
      got := sunstead_proof.as_user(adm, 'aal2', format('select count(*) from public.leads where business_id in (%L::uuid, %L::uuid)', a, b));
      acc := acc || jsonb_build_object('step', jsonb_array_length(acc) + 1, 'who', 'Owner account (aal2)',
        'q', 'select count(*) from public.leads where business_id in (''<Client A id>'', ''<Client B id>'')',
        'want', '4', 'got', got, 'ok', got = '4');
    end if;

    raise exception using message = 'sunstead-proof-rollback';
  exception when others then
    if sqlerrm <> 'sunstead-proof-rollback' then raise; end if;
  end;

  return query
    select (x->>'step')::int, x->>'who', x->>'q', x->>'want', x->>'got', (x->>'ok')::boolean
      from jsonb_array_elements(acc) x
     order by (x->>'step')::int;
end $$;

select * from sunstead_proof.run();
