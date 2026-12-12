-- PROOF, step 6 (see README.md in this folder): remove the test accounts and everything the proof added.
--
-- Run it last. Safe to run twice. It finds everything by the three test addresses and the PROOF markers,
-- so it works whether or not the accounts were already deleted in the dashboard.
--
-- Kept on purpose: the audit log's record of the proof (the audit log is append-only; its sign-in
-- entries age out after 30 days like everyone's). Nothing outside the three test accounts is touched.

begin;

drop schema if exists sunstead_proof cascade;

create temp table proof_accounts on commit drop as
select u.id, lower(u.email) as email,
       encode(sha256(convert_to(lower(trim(u.email)), 'UTF8')), 'hex') as account_key
  from auth.users u
 where lower(u.email) in ('delivered+sunstead-proof-a@resend.dev',
                          'delivered+sunstead-proof-b@resend.dev',
                          'delivered+sunstead-proof-signup@resend.dev');

delete from public.leads
 where form_name in ('sunstead-proof-a', 'sunstead-proof-b')
    or submission_id in ('proof-a-1', 'proof-a-2', 'proof-b-1', 'proof-b-2')
    or business_id in (select id from proof_accounts);
delete from public.calls
 where retell_call_id in ('proof-call-a', 'proof-call-b') or business_id in (select id from proof_accounts);
delete from public.client_files
 where business_id in (select id from proof_accounts);
delete from public.payments
 where stripe_event_id in ('proof-evt-a', 'proof-evt-b') or business_id in (select id from proof_accounts);
delete from public.deletion_requests
 where lower(email) like 'delivered+sunstead-proof-%@resend.dev' or business_id in (select id from proof_accounts);
delete from public.auth_attempts
 where account_key in (select account_key from proof_accounts) or user_id in (select id from proof_accounts);
delete from public.auth_locks
 where lock_key in (select 'acct:' || account_key from proof_accounts);

-- Consent records are append-only (a trigger refuses deletes). Switched off for this one delete of
-- test rows only, and back on before the commit.
alter table public.consent_records disable trigger consent_records_no_update;
delete from public.consent_records
 where lower(email) like 'delivered+sunstead-proof-%@resend.dev' or business_id in (select id from proof_accounts);
alter table public.consent_records enable trigger consent_records_no_update;

-- The accounts: their profiles, authenticators, backup codes and step-ups go with them.
delete from auth.users where id in (select id from proof_accounts);

commit;

-- Everything should read 0 (this is the result to paste back):
select
  (select count(*) from auth.users where lower(email) like 'delivered+sunstead-proof-%@resend.dev') as test_accounts,
  (select count(*) from public.profiles where lower(email) like 'delivered+sunstead-proof-%@resend.dev') as profiles,
  (select count(*) from public.leads where form_name like 'sunstead-proof-%' or submission_id like 'proof-%') as leads,
  (select count(*) from public.calls where retell_call_id like 'proof-call-%') as calls,
  (select count(*) from public.payments where stripe_event_id like 'proof-evt-%') as payments,
  (select count(*) from public.consent_records where lower(email) like 'delivered+sunstead-proof-%@resend.dev') as consent_records,
  (select count(*) from public.deletion_requests where lower(email) like 'delivered+sunstead-proof-%@resend.dev') as deletion_requests,
  (select count(*) from information_schema.schemata where schema_name = 'sunstead_proof') as proof_schema,
  (select tgenabled <> 'D' from pg_trigger where tgname = 'consent_records_no_update') as consent_guard_back_on;
