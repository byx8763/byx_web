-- 營業額分析：前一天打烊前、打烊後都已清機的店，隔天提早 15 分鐘多抓一次（early）。
begin;
alter table public.pms_revenue_fetches drop constraint if exists pms_revenue_fetches_point_check;
alter table public.pms_revenue_fetches add constraint pms_revenue_fetches_point_check check (point in ('p16', 'early', 'pre', 'close', 'after', 'delivery'));
alter table public.pms_revenue_daily drop constraint if exists pms_revenue_daily_final_point_check;
alter table public.pms_revenue_daily add constraint pms_revenue_daily_final_point_check check (final_point in ('p16', 'early', 'pre', 'close', 'after', 'manual'));
commit;
