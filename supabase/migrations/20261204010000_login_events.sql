-- 登入紀錄：每次登入嘗試（成功或失敗、帳號存不存在）都記一筆，只有管理員看得到。
-- 寫入只由伺服器端進行：Supabase 登入服務（admin-login）與 Azure 後端；瀏覽器不能新增或修改。
begin;

create table if not exists public.login_events (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  email text not null check (length(email) between 1 and 320),
  account_exists boolean not null,
  channel text not null check (channel in ('supabase', 'azure')),
  ip text check (ip is null or length(ip) <= 64),
  success boolean not null,
  detail text not null default '' check (length(detail) <= 200),
  -- Azure 登入紀錄的原始識別碼，避免同步時重複寫入。
  source_id text unique check (source_id is null or length(source_id) <= 100)
);
create index if not exists login_events_created_at_idx on public.login_events (created_at desc);

alter table public.login_events enable row level security;
revoke all on public.login_events from anon, authenticated;
grant select on public.login_events to authenticated;
drop policy if exists "admins read login events" on public.login_events;
create policy "admins read login events" on public.login_events for select to authenticated
  using ((select public.is_admin()));

commit;
