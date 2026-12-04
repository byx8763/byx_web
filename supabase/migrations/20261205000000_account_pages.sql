-- 每個帳號可瀏覽的頁面。null 表示全部頁面（既有帳號維持原本可看全部）。管理員一律可看全部。
alter table public.accounts add column if not exists pages text[];
alter table public.accounts drop constraint if exists accounts_pages_valid;
alter table public.accounts add constraint accounts_pages_valid check (
  pages is null or pages <@ array['staff','health','coupons','restaurants','delivery','sales','product','revenue']::text[]
);

create or replace function public.can_view_page(page text)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select a.is_admin or a.pages is null or page = any(a.pages)
    from public.accounts a where a.id = public.current_account_id()), false)
$$;
revoke all on function public.can_view_page(text) from public;
grant execute on function public.can_view_page(text) to authenticated;

-- 員工資料（員工資料管理、體檢兩頁共用）：除了所屬店，還要有其中一頁的瀏覽權限。
drop policy if exists "store members manage employees" on public.employees;
create policy "store members manage employees" on public.employees for all to authenticated
  using ((select public.is_admin()) or (store_code in (select public.my_store_codes())
    and ((select public.can_view_page('staff')) or (select public.can_view_page('health')))))
  with check ((select public.is_admin()) or (store_code in (select public.my_store_codes())
    and ((select public.can_view_page('staff')) or (select public.can_view_page('health')))));
