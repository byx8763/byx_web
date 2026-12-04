-- 營業額分析：每日資料可以來自頁面上的「立即更新」（final_point = 'manual'）。
alter table public.pms_revenue_daily drop constraint if exists pms_revenue_daily_final_point_check;
alter table public.pms_revenue_daily add constraint pms_revenue_daily_final_point_check check (final_point in ('p16', 'pre', 'close', 'after', 'manual'));
