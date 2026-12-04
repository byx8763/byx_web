-- 帳號與店家：一個帳號可屬於多間店，一間店可有多個帳號；同店帳號共用該店員工資料，管理員看得到全部。
-- 帳號只能由 Azure 後端（管理員專用 API）新增、修改、停用；瀏覽器只能讀自己的帳號資料。
-- 既有員工的 store_code 先保持空白（未分店），只有管理員看得到，之後由管理員在網頁上分店。
begin;

create table if not exists public.accounts (
  id uuid primary key default gen_random_uuid(),
  email text not null unique check (email = lower(trim(email)) and length(email) between 3 and 320),
  display_name text not null default '' check (length(display_name) <= 100),
  supabase_user_id uuid unique references auth.users(id) on delete set null,
  entra_object_id text unique check (entra_object_id is null or entra_object_id ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'),
  is_admin boolean not null default false,
  disabled boolean not null default false,
  -- 勾選後，銷售／商品／外送報表只能看所屬店號；預設不限制。
  reports_own_stores_only boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.account_stores (
  account_id uuid not null references public.accounts(id) on delete cascade,
  store_code text not null check (store_code ~ '^TW[A-Z][0-9]{3}$'),
  primary key (account_id, store_code)
);
create index if not exists account_stores_store_code_idx on public.account_stores (store_code);

alter table public.employees
  add column if not exists store_code text check (store_code is null or store_code ~ '^TW[A-Z][0-9]{3}$');
create index if not exists employees_store_code_idx on public.employees (store_code);
-- 員工編號改為「同一間店內」不可重複（原本是同一個登入者內）。
alter table public.employees drop constraint if exists employees_owner_id_employee_number_key;
create unique index if not exists employees_store_employee_number_key on public.employees (coalesce(store_code, ''), employee_number);

-- 目前登入者對應的有效帳號（停用的帳號視為沒有帳號）。
create or replace function public.current_account_id() returns uuid
language sql stable security definer set search_path = '' as $$
  select a.id from public.accounts a
  where a.supabase_user_id = (select auth.uid()) and not a.disabled
    and coalesce((select (auth.jwt()->>'is_anonymous')::boolean), false) = false
$$;
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select a.is_admin from public.accounts a where a.id = public.current_account_id()), false)
$$;
create or replace function public.my_store_codes() returns setof text
language sql stable security definer set search_path = '' as $$
  select s.store_code from public.account_stores s where s.account_id = public.current_account_id()
$$;
revoke all on function public.current_account_id(), public.is_admin(), public.my_store_codes() from public, anon;
grant execute on function public.current_account_id(), public.is_admin(), public.my_store_codes() to authenticated;

alter table public.accounts enable row level security;
alter table public.account_stores enable row level security;
revoke all on public.accounts, public.account_stores from anon, authenticated;
grant select on public.accounts, public.account_stores to authenticated;
drop policy if exists "read own or all as admin" on public.accounts;
create policy "read own or all as admin" on public.accounts for select to authenticated
  using (id = (select public.current_account_id()) or (select public.is_admin()));
drop policy if exists "read own or all as admin" on public.account_stores;
create policy "read own or all as admin" on public.account_stores for select to authenticated
  using (account_id = (select public.current_account_id()) or (select public.is_admin()));

-- 員工資料：管理員全部；其他帳號只限自己所屬的店（未分店的員工只有管理員看得到）。
drop policy if exists "owners manage employees" on public.employees;
drop policy if exists "store members manage employees" on public.employees;
create policy "store members manage employees" on public.employees for all to authenticated
  using ((select public.is_admin()) or store_code in (select public.my_store_codes()))
  with check ((select public.is_admin()) or store_code in (select public.my_store_codes()));

-- 既有員工資料的建立者就是目前唯一的管理員；先建立管理員帳號，套用後權限不會中斷。
insert into public.accounts (email, display_name, supabase_user_id, is_admin)
select lower(trim(u.email)), '管理員', u.id, true
from auth.users u
where u.id in (select distinct owner_id from public.employees) and u.email is not null
on conflict do nothing;

commit;
