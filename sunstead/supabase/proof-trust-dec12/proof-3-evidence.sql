-- PROOF, step 5 (see README.md in this folder): what the portal demo wrote to the database.
--
-- Run it after the portal demo (README step 4): the signup test, Client A accepting the Terms, turning
-- on two-step sign-in, and the wrong-code pause. It only reads. Paste the whole result back.
--
-- Shown: consent records (wording, versions, time, where, the browser, and the IP address with its last
-- part masked), the versions stored on each account, Client A's authenticator (never its secret), the
-- backup codes as stored (hashes only: the count, and that each is a scrypt hash), sign-in attempts and
-- the pause, and the audit log entries.

with proof as (
  select u.id, lower(u.email) as email,
         encode(sha256(convert_to(lower(trim(u.email)), 'UTF8')), 'hex') as account_key
    from auth.users u
   where lower(u.email) in ('delivered+sunstead-proof-a@resend.dev',
                            'delivered+sunstead-proof-b@resend.dev',
                            'delivered+sunstead-proof-signup@resend.dev')
)
select * from (
  select 1 as section_order, 'Consent record' as section, c.at, c.email as account,
         format('surface: %s | Terms %s, Privacy %s | portfolio ok: %s | wording: "%s" | IP: %s | browser: %s',
                c.surface, coalesce(c.terms_version, '-'), coalesce(c.privacy_version, '-'),
                coalesce(c.portfolio_ok::text, '-'), c.consent_text,
                coalesce(regexp_replace(c.ip, '[0-9a-fA-F]+$', 'x'), '-'), coalesce(left(c.user_agent, 80), '-')) as detail
    from public.consent_records c
   where lower(c.email) in (select email from proof) or c.business_id in (select id from proof)

  union all
  select 2, 'Versions on the account', p.legal_accepted_at, p.email,
         format('Terms %s, Privacy %s accepted | portfolio ok: %s | 2FA offer last shown: %s',
                coalesce(p.terms_version_accepted, 'none'), coalesce(p.privacy_version_accepted, 'none'),
                coalesce(p.portfolio_ok::text, '-'), coalesce(p.mfa_nudged_at::text, 'never'))
    from public.profiles p where p.id in (select id from proof)

  union all
  select 3, 'Authenticator', f.created_at, (select email from proof where id = f.user_id),
         format('%s, %s, named "%s"', f.factor_type, f.status, coalesce(f.friendly_name, ''))
    from auth.mfa_factors f where f.user_id in (select id from proof)

  union all
  select 4, 'Backup codes (as stored)', max(b.created_at), (select email from proof where id = b.user_id),
         format('%s codes, %s unused | every one stored as a scrypt hash: %s | shortest stored value: %s characters (a code itself is 11)',
                count(*), count(*) filter (where b.used_at is null),
                bool_and(b.code_hash like 'scrypt$%$%'), min(length(b.code_hash)))
    from public.mfa_backup_codes b where b.user_id in (select id from proof) group by b.user_id

  union all
  select 5, 'Sign-in attempt', a.at, (select email from proof where account_key = a.account_key),
         format('%s %s | IP: %s', a.kind, case when a.ok then 'right' else 'WRONG' end,
                coalesce(regexp_replace(a.ip, '[0-9a-fA-F]+$', 'x'), '-'))
    from public.auth_attempts a where a.account_key in (select account_key from proof)

  union all
  select 6, 'Sign-in pause', l.locked_at, l.label,
         format('paused until %s (level %s: 1 = 15 min, 2 = 1 hour, 3+ = 4 hours)%s', l.locked_until, l.level,
                case when l.cleared_at is not null then format(' | cleared %s by %s', l.cleared_at, l.cleared_by) else '' end)
    from public.auth_locks l where l.lock_key in (select 'acct:' || account_key from proof)

  union all
  select 7, 'Audit log', g.at, coalesce(g.target, (select email from proof where id = g.business_id), g.actor),
         format('%s | %s%s', g.kind, g.outcome, case when g.detail is not null then ' | ' || left(g.detail, 120) else '' end)
    from public.audit_log g
   where g.business_id in (select id from proof)
      or g.actor in (select id::text from proof)
      or lower(g.target) in (select email from proof)
) evidence
order by section_order, at;
