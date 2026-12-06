-- 營業額分析：新增打烊前 1 小時（h60）、打烊前 30 分鐘（h30）兩個抓取點。
begin;
alter table public.pms_revenue_fetches drop constraint if exists pms_revenue_fetches_point_check;
alter table public.pms_revenue_fetches add constraint pms_revenue_fetches_point_check check (point in ('p16', 'h60', 'h30', 'early', 'pre', 'close', 'after', 'delivery'));
alter table public.pms_revenue_daily drop constraint if exists pms_revenue_daily_final_point_check;
alter table public.pms_revenue_daily add constraint pms_revenue_daily_final_point_check check (final_point in ('p16', 'h60', 'h30', 'early', 'pre', 'close', 'after', 'manual'));
commit;
