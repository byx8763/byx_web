-- 新品與促銷檔期：所有有效帳號都能在管理平台主畫面看到，新增、修改、刪除仍然只有管理員。
begin;
drop policy if exists "account readers" on public.promo_periods;
create policy "account readers" on public.promo_periods for select to authenticated
  using ((select public.current_account_id()) is not null);
commit;
