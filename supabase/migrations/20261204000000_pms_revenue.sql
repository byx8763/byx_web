-- 營業額分析：後端（Azure 定時函式）抓 PMS 營業額後存放的資料表。
-- 只有後端的資料庫帳號會讀寫；瀏覽器一律經過 Azure API，所以不開放 anon / authenticated。
begin;

-- 各店每週營業時間（以分鐘表示，0 = 00:00，1440 = 24:00）；weekday 0 = 週一 … 6 = 週日。
create table if not exists public.pms_store_hours (
  rest_id text not null check (rest_id ~ '^TW[A-Z][0-9]{3}$'),
  weekday smallint not null check (weekday between 0 and 6),
  open_min smallint check (open_min between 0 and 1439),
  close_min smallint check (close_min between 1 and 1440),
  primary key (rest_id, weekday),
  check ((open_min is null) = (close_min is null) and (open_min is null or close_min > open_min))
);

-- 某店某天的特殊營業時間或公休，優先於每週固定時間。
create table if not exists public.pms_store_hours_override (
  rest_id text not null check (rest_id ~ '^TW[A-Z][0-9]{3}$'),
  day date not null,
  closed boolean not null default false,
  open_min smallint check (open_min between 0 and 1439),
  close_min smallint check (close_min between 1 and 1440),
  note text check (length(note) <= 200),
  updated_at timestamptz not null default now(),
  primary key (rest_id, day),
  check (closed or (open_min is not null and close_min is not null and close_min > open_min))
);

-- 要抓取營業額的門市（由管理員在頁面勾選）。
create table if not exists public.pms_revenue_stores (
  rest_id text primary key check (rest_id ~ '^TW[A-Z][0-9]{3}$'),
  added_at timestamptz not null default now()
);

-- 每店每天 4 個抓取點（p16 = 下午 4 點、pre = 打烊前 10 分、close = 打烊時、after = 打烊後 10 分）的排程與結果。
create table if not exists public.pms_revenue_fetches (
  rest_id text not null check (rest_id ~ '^TW[A-Z][0-9]{3}$'),
  business_date date not null,
  point text not null check (point in ('p16', 'pre', 'close', 'after')),
  due_at timestamptz not null,
  deadline_at timestamptz not null,
  next_try_at timestamptz not null,
  status text not null default 'pending' check (status in ('pending', 'ok', 'cleared', 'zero', 'no_data')),
  attempts smallint not null default 0 check (attempts between 0 and 10),
  fetched_at timestamptz,
  sales_total numeric(14, 2),
  tc_total integer,
  last_error text check (length(last_error) <= 300),
  primary key (rest_id, business_date, point)
);
create index if not exists pms_revenue_fetches_due on public.pms_revenue_fetches (next_try_at) where status = 'pending';

-- 每店每天一筆：最後一次成功且不是 0 的資料。raw 是 PMS 原始回應，打包後保留 1 個月再清空；其他欄位永久保留。
create table if not exists public.pms_revenue_daily (
  rest_id text not null check (rest_id ~ '^TW[A-Z][0-9]{3}$'),
  business_date date not null,
  final_point text not null check (final_point in ('p16', 'pre', 'close', 'after')),
  fetched_at timestamptz not null,
  sales_total numeric(14, 2) not null,
  tc_total integer not null,
  budget_sales numeric(14, 2) not null,
  budget_tc integer not null,
  cleared_at timestamptz,
  raw jsonb check (raw is null or octet_length(raw::text) <= 200000),
  archived_at timestamptz,
  primary key (rest_id, business_date)
);

-- 每小時營業額與來客數（由原始資料的半小時明細合併），永久保留。
create table if not exists public.pms_revenue_hourly (
  rest_id text not null check (rest_id ~ '^TW[A-Z][0-9]{3}$'),
  business_date date not null,
  hour smallint not null check (hour between 0 and 23),
  sales numeric(14, 2) not null,
  tc integer not null,
  budget_sales numeric(14, 2) not null,
  budget_tc integer not null,
  primary key (rest_id, business_date, hour)
);

-- 每日打包檔紀錄（壓縮檔放在 Storage 的 pms-revenue-archive 空間）。
create table if not exists public.pms_revenue_archives (
  business_date date primary key,
  path text not null,
  stores integer not null,
  bytes integer not null,
  created_at timestamptz not null default now()
);

do $$
declare t text;
begin
  foreach t in array array['pms_store_hours','pms_store_hours_override','pms_revenue_stores','pms_revenue_fetches','pms_revenue_daily','pms_revenue_hourly','pms_revenue_archives'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;

insert into storage.buckets (id, name, public) values ('pms-revenue-archive', 'pms-revenue-archive', false)
on conflict (id) do nothing;
-- 初始營業時間（200 家門市）由 Azure 後端第一次執行時從 store-hours.json 寫入。

commit;
