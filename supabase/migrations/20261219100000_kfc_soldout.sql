-- 官網售完＋代碼：Azure 後端定時抓肯德基官網各門市的售完標記、官網餐點代碼，並每天更新一次優惠券代碼。
-- 全部表格網頁端（anon、authenticated）都不能直接讀寫，一律經由 Azure 後端 /api/soldout。
create table if not exists public.kfc_soldout_settings (
  id smallint primary key default 1 check (id = 1),
  interval_hours integer not null default 3 check (interval_hours between 1 and 24),
  enabled boolean not null default false,
  running_since timestamptz,
  last_run_at timestamptz,
  last_result jsonb,
  coupons_fetched_at timestamptz,
  run_requested boolean not null default false,
  requested_by text,
  updated_at timestamptz not null default now()
);
-- 最新一份快照（只留一列）。
create table if not exists public.kfc_soldout_snapshot (
  id smallint primary key default 1 check (id = 1),
  taken_at timestamptz not null,
  data jsonb not null
);
-- 每次抓取的紀錄（後端只保留最近 200 筆）。
create table if not exists public.kfc_soldout_runs (
  id bigserial primary key,
  started_at timestamptz not null,
  finished_at timestamptz not null default now(),
  manual boolean not null default false,
  by_user text,
  result jsonb
);
-- 官網餐點代碼（線上點餐菜單看到的 Fcode）。
create table if not exists public.kfc_menu_codes (
  code text primary key check (code ~ '^[A-Z]{1,3}[0-9]{2,5}$'),
  name text not null,
  category text,
  price integer,
  first_seen timestamptz not null,
  last_seen timestamptz not null
);
-- 優惠券代碼（KCouper 整理的官網優惠券；product_code ＝ POS sku ＝ 官網 /meal/ 網址）。
create table if not exists public.kfc_coupon_codes (
  coupon_code integer primary key,
  product_code text not null,
  name text,
  price integer,
  start_date date,
  end_date date,
  first_seen timestamptz not null,
  last_seen timestamptz not null
);
alter table public.kfc_soldout_settings enable row level security;
alter table public.kfc_soldout_snapshot enable row level security;
alter table public.kfc_soldout_runs enable row level security;
alter table public.kfc_menu_codes enable row level security;
alter table public.kfc_coupon_codes enable row level security;
revoke all on public.kfc_soldout_settings, public.kfc_soldout_snapshot, public.kfc_soldout_runs, public.kfc_menu_codes, public.kfc_coupon_codes from anon, authenticated;
insert into public.kfc_soldout_settings (id) values (1) on conflict (id) do nothing;
