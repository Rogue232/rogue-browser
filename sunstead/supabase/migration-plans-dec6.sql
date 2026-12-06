-- Sunstead — Dec 6, 2026 lineup migration: Core $150, Autopilot $250, Front Desk $500.
-- Run in Supabase BEFORE deploying the matching code: SQL Editor → New query → paste → Run.
-- Safe to re-run (drop-then-create). Existing rows are untouched: every value allowed before is still allowed.
--
-- Why: profiles.plan / pending_plan only accepted the Dec 2 keys, so the Stripe webhook's write of
-- plan = 'autopilot' or plan = 'front_desk' would be rejected and Stripe would retry forever.
-- Legacy keys (upkeep, upkeep_large, managed) stay allowed for grandfathered clients.

alter table public.profiles drop constraint if exists profiles_plan_check;
alter table public.profiles add constraint profiles_plan_check
  check (plan in ('upkeep','core','upkeep_large','managed','autopilot','front_desk'));

alter table public.profiles drop constraint if exists profiles_pending_plan_check;
alter table public.profiles add constraint profiles_pending_plan_check
  check (pending_plan in ('upkeep','core','upkeep_large','managed','autopilot','front_desk'));
