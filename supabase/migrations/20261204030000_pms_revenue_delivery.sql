-- 營業額分析：外送平台（Foodpanda / Uber Eats）每日單量與營業額。
-- 每店每天打烊後 1 小時內隨機抓一次 PMS 外送訂單，統計存永久，原始訂單清單跟營業額原始資料一樣保留 1 個月並打包。
begin;

alter table public.pms_revenue_fetches drop constraint if exists pms_revenue_fetches_point_check;
alter table public.pms_revenue_fetches add constraint pms_revenue_fetches_point_check check (point in ('p16', 'pre', 'close', 'after', 'delivery'));

create table if not exists public.pms_revenue_delivery (
  rest_id text not null check (rest_id ~ '^TW[A-Z][0-9]{3}$'),
  business_date date not null,
  fetched_at timestamptz not null,
  fp_orders integer not null,          -- 未取消單量
  fp_sales numeric(14, 2) not null,    -- 未取消金額
  fp_cancelled integer not null,
  ue_orders integer not null,
  ue_sales numeric(14, 2) not null,
  ue_cancelled integer not null,
  missing_amounts integer not null default 0,  -- 未取消但沒有金額的訂單數
  raw jsonb check (raw is null or octet_length(raw::text) <= 3000000),
  archived_at timestamptz,
  primary key (rest_id, business_date)
);

alter table public.pms_revenue_delivery enable row level security;
revoke all on public.pms_revenue_delivery from anon, authenticated;

commit;
