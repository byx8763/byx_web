-- 外賣紀錄改成逐一帳號開通：「可瀏覽頁面」明確勾選 catering 的帳號，可以讀寫自己所屬店的資料；管理員維持全部。
-- pages 為 null 的舊帳號不會自動取得，和資料中心（storedata）相同。
begin;

alter table public.accounts drop constraint if exists accounts_pages_valid;
alter table public.accounts add constraint accounts_pages_valid check (
  pages is null or pages <@ array['staff','health','coupons','restaurants','delivery','sales','product','revenue','storedata','catering']::text[]
);

create or replace function public.ct_store_codes() returns setof text
language sql stable security definer set search_path = '' as $$
  select s.store_code from public.account_stores s join public.accounts a on a.id = s.account_id
  where a.id = public.current_account_id() and 'catering' = any(coalesce(a.pages, '{}'::text[]))
$$;
revoke all on function public.ct_store_codes() from public, anon;
grant execute on function public.ct_store_codes() to authenticated;

do $$ declare t text; rule text := '(select public.is_admin()) or store_code in (select public.ct_store_codes())'; begin
  foreach t in array array['ct_stores', 'ct_vendors', 'ct_meals', 'ct_orders'] loop
    execute format('drop policy if exists "admin only" on public.%I', t);
    execute format('drop policy if exists "admin or own stores" on public.%I', t);
    execute format('create policy "admin or own stores" on public.%I for all to authenticated using (%s) with check (%s)', t, rule, rule);
  end loop;
end $$;

commit;
