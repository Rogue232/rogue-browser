-- Sunstead — Dec 2, 2026 lineup migration (Core plan + launch-fee builds).
-- Run in Supabase BEFORE deploying the matching code: SQL Editor → New query → paste → Run.
-- Safe to re-run (drop-then-create). Existing rows are untouched: every value allowed before is still allowed.
--
-- Why: profiles.plan / pending_plan / build only accepted the old product keys, so the webhook's write of
-- plan = 'core' or build = 'website_launch' would be rejected and Stripe would retry forever.
-- portal_build is added too (it was sold before but was never in the build list).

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
