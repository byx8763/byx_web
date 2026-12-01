-- Records the pms_settings table that was created on 2026-11-29 by running pms-settings.sql.
-- Idempotent: safe to run on the existing project. Not yet registered in the project's migration history.
-- Additive setup for the existing Supabase project; does not modify employees.
begin;
create table if not exists public.pms_settings (
  owner_id uuid not null references auth.users(id) on delete cascade,
  profile_id text not null default 'supabase' check (length(profile_id) between 1 and 100),
  setting_key text not null check (length(setting_key) between 1 and 200),
  value jsonb not null check (octet_length(value::text) <= 500000),
  updated_at timestamptz not null default now(),
  primary key (owner_id, profile_id, setting_key)
);
alter table public.pms_settings enable row level security;
revoke all on public.pms_settings from anon, authenticated;
grant select, insert, update on public.pms_settings to authenticated;
drop policy if exists "owners manage pms settings" on public.pms_settings;
create policy "owners manage pms settings" on public.pms_settings for all to authenticated
using ((select auth.uid()) = owner_id and profile_id = 'supabase' and coalesce((select (auth.jwt()->>'is_anonymous')::boolean), false) = false)
with check ((select auth.uid()) = owner_id and profile_id = 'supabase' and coalesce((select (auth.jwt()->>'is_anonymous')::boolean), false) = false);
commit;
