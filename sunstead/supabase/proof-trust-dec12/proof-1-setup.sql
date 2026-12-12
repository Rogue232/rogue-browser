-- PROOF, step 2 (see README.md in this folder): name the two test accounts and give each one data.
--
-- Run it AFTER step 1 (both accounts created in Authentication -> Users -> Add user -> Create new user,
-- "Auto Confirm User" ticked). Safe to run twice. proof-4-cleanup.sql removes everything it adds.
--
-- Test accounts (Resend test addresses: Resend accepts the email and delivers it to no one):
--   PROOF Client A  delivered+sunstead-proof-a@resend.dev
--   PROOF Client B  delivered+sunstead-proof-b@resend.dev
-- Each gets: 2 form leads (one real, one marked test), 1 answered call, 1 file record, 1 paid invoice.
-- Client B also gets a scheduled account deletion, so Client A can try to read it.
-- No phone numbers here are real (555-01xx is reserved for fiction).

begin;

do $$
declare a uuid; b uuid;
begin
  select id into a from auth.users where lower(email) = 'delivered+sunstead-proof-a@resend.dev';
  select id into b from auth.users where lower(email) = 'delivered+sunstead-proof-b@resend.dev';
  if a is null or b is null then
    raise exception 'Create both test accounts first (README step 1). Found A: %, B: %', a, b;
  end if;

  update public.profiles
     set business_name = 'PROOF Client A (test account)', owner_first_name = 'Proof',
         plan = 'core', plan_status = 'active', account_type = 'comp', domain = null
   where id = a;
  update public.profiles
     set business_name = 'PROOF Client B (test account)', owner_first_name = 'Proof',
         plan = 'core', plan_status = 'active', account_type = 'comp', domain = null
   where id = b;

  insert into public.leads (business_id, form_name, submission_id, contact_name, email, phone, service, message, classification, class_reason, source)
  values
    (a, 'sunstead-proof-a', 'proof-a-1', 'Proof Lead A1', 'delivered+proof-lead-a1@resend.dev', '555-0101', 'Repair', 'PROOF: Client A, real lead', 'real', null, 'form'),
    (a, 'sunstead-proof-a', 'proof-a-2', 'Proof Lead A2', 'delivered+proof-lead-a2@resend.dev', '555-0102', 'Repair', 'PROOF: Client A, test submission', 'test', 'proof: marked test, never counted', 'form'),
    (b, 'sunstead-proof-b', 'proof-b-1', 'Proof Lead B1', 'delivered+proof-lead-b1@resend.dev', '555-0103', 'Install', 'PROOF: Client B, real lead (A must never see this)', 'real', null, 'form'),
    (b, 'sunstead-proof-b', 'proof-b-2', 'Proof Lead B2', 'delivered+proof-lead-b2@resend.dev', '555-0104', 'Install', 'PROOF: Client B, test submission', 'test', 'proof: marked test, never counted', 'form')
  on conflict (submission_id) do nothing;

  insert into public.calls (business_id, retell_call_id, started_at, ended_at, duration_s, caller_name, caller_number, tag, is_lead, summary, transcript)
  values
    (a, 'proof-call-a', now() - interval '2 hours', now() - interval '2 hours' + interval '95 seconds', 95, 'Proof Caller A', '555-0111', 'New lead', true, 'PROOF: Client A call', 'PROOF transcript A'),
    (b, 'proof-call-b', now() - interval '1 hour',  now() - interval '1 hour'  + interval '80 seconds', 80, 'Proof Caller B', '555-0112', 'New lead', true, 'PROOF: Client B call (A must never see this)', 'PROOF transcript B')
  on conflict (retell_call_id) do nothing;

  insert into public.client_files (business_id, path, name, folder, mime, size_bytes, note)
  values
    (a, a::text || '/proof-a-logo.png', 'proof-a-logo.png', 'photos', 'image/png', 2048, 'PROOF file record'),
    (b, b::text || '/proof-b-contract.pdf', 'proof-b-contract.pdf', 'documents', 'application/pdf', 4096, 'PROOF file record (A must never see this)')
  on conflict (path) do nothing;

  insert into public.payments (stripe_event_id, business_id, kind, amount_cents, currency, stripe_object_id, description)
  values
    ('proof-evt-a', a, 'invoice_paid', 15000, 'usd', 'in_proof_a', 'PROOF: Core, Client A'),
    ('proof-evt-b', b, 'invoice_paid', 15000, 'usd', 'in_proof_b', 'PROOF: Core, Client B (A must never see this)')
  on conflict (stripe_event_id) do nothing;

  insert into public.deletion_requests (business_id, user_id, email, business_name, plan_ends_at, export_until, delete_after, detail)
  select b, b, 'delivered+sunstead-proof-b@resend.dev', 'PROOF Client B (test account)',
         now() + interval '30 days', now() + interval '60 days', now() + interval '90 days', 'PROOF: seeded for the isolation check'
   where not exists (select 1 from public.deletion_requests where business_id = b and status = 'scheduled');
end $$;

commit;

-- What was set up (this is the result to paste back):
select p.business_name, p.email, p.id as account_id,
       (select count(*) from public.leads l where l.business_id = p.id) as leads,
       (select count(*) from public.leads l where l.business_id = p.id and l.classification = 'real') as real_leads,
       (select count(*) from public.calls c where c.business_id = p.id) as calls,
       (select count(*) from public.client_files f where f.business_id = p.id) as files,
       (select count(*) from public.payments y where y.business_id = p.id) as payments,
       (select count(*) from public.deletion_requests d where d.business_id = p.id and d.status = 'scheduled') as scheduled_deletions
  from public.profiles p
 where lower(p.email) in ('delivered+sunstead-proof-a@resend.dev', 'delivered+sunstead-proof-b@resend.dev')
 order by p.business_name;
