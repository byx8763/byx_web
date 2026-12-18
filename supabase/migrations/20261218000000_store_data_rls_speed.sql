-- 資料中心：權限檢查改成每次查詢只算一次。
-- 原本的規則 (select sd_can_view_store(store_code)) 引用了每一列的店號，資料庫會逐列重算，
-- D365 表約 3 萬列就要 4~5 秒。改成先算出「可看全部店」與「可看的店號清單」，再用店號比對。
-- 權限邏輯和 sd_can_view_store 相同：
--   管理員：全部店；勾選 storedata 且沒勾「只看所屬店」：全部店；
--   勾選 storedata 且只看所屬店：account_stores 的店；其他：都不能看。

create or replace function public.sd_can_view_all_stores() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select a.is_admin or ('storedata' = any(coalesce(a.pages, '{}'::text[])) and not a.reports_own_stores_only)
    from public.accounts a where a.id = public.current_account_id()), false)
$$;

create or replace function public.sd_viewable_stores() returns text[]
language sql stable security definer set search_path = '' as $$
  select coalesce((select array(select s.store_code from public.account_stores s where s.account_id = a.id)
    from public.accounts a where a.id = public.current_account_id()
      and 'storedata' = any(coalesce(a.pages, '{}'::text[]))), '{}'::text[])
$$;

revoke all on function public.sd_can_view_all_stores(), public.sd_viewable_stores() from public, anon;
grant execute on function public.sd_can_view_all_stores(), public.sd_viewable_stores() to authenticated;

do $$
declare t text;
begin
  foreach t in array array['sd_d365_inventory', 'sd_pos_daily', 'sd_sales_daily', 'sd_sales_channel', 'sd_sales_period', 'sd_delivery_orders'] loop
    execute format('drop policy if exists "store data readers" on public.%I', t);
    execute format('create policy "store data readers" on public.%I for select to authenticated using ((select public.sd_can_view_all_stores()) or store_code = any(coalesce((select public.sd_viewable_stores()), ''{}''::text[])))', t);
  end loop;
end $$;
