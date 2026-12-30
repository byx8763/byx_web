-- 新品與促銷檔期（資料中心「測試專區」）：檔期名稱、日期期間、商品與提醒天數。測試期間只有管理員可以讀寫。
begin;

create table if not exists public.promo_periods (
  id uuid primary key default gen_random_uuid(),
  kind text not null default 'promo' check (kind in ('new', 'promo')), -- 新品／促銷
  name text not null check (length(trim(name)) between 1 and 60),
  start_date date not null,
  end_date date, -- null 表示沒有結束日期（例如長期販售的新品）
  items jsonb not null check (jsonb_typeof(items) = 'array' and jsonb_array_length(items) between 1 and 50), -- [{ code, name, price }]
  remind_days integer not null default 7 check (remind_days between 0 and 60), -- 開始前、結束前幾天在管理平台主畫面提醒
  note text not null default '' check (length(note) <= 500),
  created_at timestamptz not null default now(),
  check (end_date is null or end_date >= start_date)
);
create index if not exists promo_periods_dates_idx on public.promo_periods (start_date, end_date);

alter table public.promo_periods enable row level security;
revoke all on public.promo_periods from anon, authenticated;
grant select, insert, update, delete on public.promo_periods to authenticated;
drop policy if exists "admin only" on public.promo_periods;
create policy "admin only" on public.promo_periods for all to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));

commit;
