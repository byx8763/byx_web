-- 門店資料中心（store-data/）：D365 原物料進出存、POS 點購明細、銷售資料（3 種報表）、外送訂單（逐筆）。
-- 每種資料存在各自獨立的資料表，不互相混算。
-- 瀏覽權限：管理員，或帳號「可瀏覽頁面」明確勾選 storedata 的帳號（pages 為 null 的舊帳號「不會」自動取得）。
-- 匯入（覆蓋更新）只有管理員可以，經由下方的 sd_import_* 函式；瀏覽器不能直接寫入資料表。
begin;

-- 帳號可瀏覽頁面加入 storedata。
alter table public.accounts drop constraint if exists accounts_pages_valid;
alter table public.accounts add constraint accounts_pages_valid check (
  pages is null or pages <@ array['staff','health','coupons','restaurants','delivery','sales','product','revenue','storedata']::text[]
);

create or replace function public.sd_can_view() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select a.is_admin or 'storedata' = any(coalesce(a.pages, '{}'::text[]))
    from public.accounts a where a.id = public.current_account_id()), false)
$$;
-- 看得到哪一間店：管理員或未勾「只看所屬店」看全部，否則只看所屬店。
create or replace function public.sd_can_view_store(code text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select a.is_admin or (
      'storedata' = any(coalesce(a.pages, '{}'::text[]))
      and (not a.reports_own_stores_only
           or code in (select s.store_code from public.account_stores s where s.account_id = a.id)))
    from public.accounts a where a.id = public.current_account_id()), false)
$$;
revoke all on function public.sd_can_view(), public.sd_can_view_store(text) from public, anon;
grant execute on function public.sd_can_view(), public.sd_can_view_store(text) to authenticated;

/* ---------- D365 原物料進出存：一天一間店一個貨號一列 ---------- */
create table if not exists public.sd_d365_inventory (
  store_code text not null check (store_code ~ '^TW[A-Z][0-9]{3}$'),
  biz_date date not null,
  sku text not null check (length(sku) between 1 and 60),
  rc text, rc_name text, ac text, ac_name text, store_name text,
  category_code text, category text, subcategory_code text, subcategory text,
  item_name text, count_unit text, unit text,
  opening numeric, received numeric, returned numeric, transfer_in numeric, transfer_out numeric,
  waste numeric, count_diff numeric, other numeric, usage numeric, closing numeric,
  count_sheet_diff numeric, other_diff numeric, stock_days numeric, loss_total numeric, loss_pct numeric,
  note text,
  imported_at timestamptz not null default now(),
  primary key (store_code, biz_date, sku)
);

/* ---------- POS 點購明細（R1003）：一天一間店一列，商品與折扣以 JSON 存放 ---------- */
create table if not exists public.sd_pos_daily (
  store_code text not null check (store_code ~ '^TW[A-Z][0-9]{3}$'),
  biz_date date not null,
  store_label text,
  total_sales numeric, tax numeric,
  dine_qty numeric, dine_amt numeric, take_qty numeric, take_amt numeric,
  deliv_qty numeric, deliv_amt numeric, markout_qty numeric,
  groups jsonb not null default '[]'::jsonb,
  items jsonb not null default '[]'::jsonb,
  discounts jsonb not null default '[]'::jsonb,
  printed_at text,
  imported_at timestamptz not null default now(),
  primary key (store_code, biz_date)
);

/* ---------- 銷售資料（最終營業額）：三份相關報表，以店號＋日期相連 ---------- */
create table if not exists public.sd_sales_daily (
  store_code text not null check (store_code ~ '^TW[A-Z][0-9]{3}$'),
  biz_date date not null,
  weekday text, sales numeric, ly_sales numeric, sssg numeric, tc integer, ta numeric,
  imported_at timestamptz not null default now(),
  primary key (store_code, biz_date)
);
create table if not exists public.sd_sales_channel (
  store_code text not null check (store_code ~ '^TW[A-Z][0-9]{3}$'),
  biz_date date not null,
  channel text not null check (length(channel) between 1 and 40),
  sales numeric, share numeric, tc integer, ta numeric,
  imported_at timestamptz not null default now(),
  primary key (store_code, biz_date, channel)
);
create table if not exists public.sd_sales_period (
  store_code text not null check (store_code ~ '^TW[A-Z][0-9]{3}$'),
  biz_date date not null,
  period text not null check (length(period) between 1 and 40),
  sales numeric, tc integer,
  imported_at timestamptz not null default now(),
  primary key (store_code, biz_date, period)
);

/* ---------- 外送訂單（逐筆）：不存外送員、顧客電話等個資，只保留顧客詳細地址 ---------- */
create table if not exists public.sd_delivery_orders (
  reg_order_id text primary key check (reg_order_id ~ '^TW[A-Z][0-9]{3}-[0-9]{8}-[0-9]{3}-[0-9]{4}$'),
  store_code text not null,
  biz_date date not null,
  store_order_no text not null,
  rc text, ac text, store_name text, status text, dispatch_type text,
  ordered_at timestamp, eta_at timestamp, orig_eta_at timestamp, assigned_at timestamp,
  store_arrival_at timestamp, departed_at timestamp, arrived_at timestamp, returned_at timestamp,
  rider_wait_seconds integer, late_seconds integer, quote_minutes integer,
  payment text, delivery_fee numeric, meal_amount numeric, settle_amount numeric, distance_km numeric,
  service_rating text, speed_rating text, d7 text, d25 text,
  address_detail text,
  imported_at timestamptz not null default now()
);
create index if not exists sd_delivery_orders_store_date_idx on public.sd_delivery_orders (store_code, biz_date);

-- 讀取：依帳號權限；寫入只能透過下方函式。
do $$ declare t text; begin
  foreach t in array array['sd_d365_inventory','sd_pos_daily','sd_sales_daily','sd_sales_channel','sd_sales_period','sd_delivery_orders'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('drop policy if exists "store data readers" on public.%I', t);
    execute format('create policy "store data readers" on public.%I for select to authenticated using ((select public.sd_can_view_store(store_code)))', t);
  end loop;
end $$;

/* ---------- 匯入（覆蓋更新）：先刪除該店這些日期的舊資料，再寫入新資料，同一個交易內完成 ---------- */
create or replace function public.sd_import(kind text, store text, dates date[], rows jsonb)
returns integer language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  if not public.is_admin() then raise exception '只有管理員可以匯入資料' using errcode = '42501'; end if;
  if store !~ '^TW[A-Z][0-9]{3}$' then raise exception '店號格式不正確'; end if;
  if dates is null or cardinality(dates) = 0 then raise exception '沒有日期'; end if;
  if jsonb_typeof(rows) <> 'array' then raise exception '資料格式不正確'; end if;
  if exists (select 1 from jsonb_array_elements(rows) r
             where (r->>'biz_date')::date <> all(dates) or coalesce(r->>'store_code', store) <> store) then
    raise exception '資料的日期或店號和檔案不一致';
  end if;
  if kind = 'd365' then
    delete from public.sd_d365_inventory where store_code = store and biz_date = any(dates);
    insert into public.sd_d365_inventory select * from jsonb_populate_recordset(null::public.sd_d365_inventory,
      (select jsonb_agg(r || jsonb_build_object('store_code', store, 'imported_at', now())) from jsonb_array_elements(rows) r));
  elsif kind = 'pos' then
    delete from public.sd_pos_daily where store_code = store and biz_date = any(dates);
    insert into public.sd_pos_daily select * from jsonb_populate_recordset(null::public.sd_pos_daily,
      (select jsonb_agg(r || jsonb_build_object('store_code', store, 'imported_at', now())) from jsonb_array_elements(rows) r));
  elsif kind = 'sales_daily' then
    delete from public.sd_sales_daily where store_code = store and biz_date = any(dates);
    insert into public.sd_sales_daily select * from jsonb_populate_recordset(null::public.sd_sales_daily,
      (select jsonb_agg(r || jsonb_build_object('store_code', store, 'imported_at', now())) from jsonb_array_elements(rows) r));
  elsif kind = 'sales_channel' then
    delete from public.sd_sales_channel where store_code = store and biz_date = any(dates);
    insert into public.sd_sales_channel select * from jsonb_populate_recordset(null::public.sd_sales_channel,
      (select jsonb_agg(r || jsonb_build_object('store_code', store, 'imported_at', now())) from jsonb_array_elements(rows) r));
  elsif kind = 'sales_period' then
    delete from public.sd_sales_period where store_code = store and biz_date = any(dates);
    insert into public.sd_sales_period select * from jsonb_populate_recordset(null::public.sd_sales_period,
      (select jsonb_agg(r || jsonb_build_object('store_code', store, 'imported_at', now())) from jsonb_array_elements(rows) r));
  elsif kind = 'delivery' then
    delete from public.sd_delivery_orders where store_code = store and biz_date = any(dates);
    insert into public.sd_delivery_orders select * from jsonb_populate_recordset(null::public.sd_delivery_orders,
      (select jsonb_agg(r || jsonb_build_object('store_code', store, 'imported_at', now())) from jsonb_array_elements(rows) r));
  else
    raise exception '不認得的資料種類';
  end if;
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.sd_import(text, text, date[], jsonb) from public, anon;
grant execute on function public.sd_import(text, text, date[], jsonb) to authenticated;

-- 每種資料已匯入的日期（缺漏提醒用），只回傳看得到的店。
create or replace function public.sd_coverage(store text)
returns table(kind text, biz_date date) language sql stable security invoker set search_path = '' as $$
  select 'd365', biz_date from public.sd_d365_inventory where store_code = store group by biz_date
  union all select 'pos', biz_date from public.sd_pos_daily where store_code = store
  union all select 'sales', biz_date from public.sd_sales_daily where store_code = store
  union all select 'delivery', biz_date from public.sd_delivery_orders where store_code = store group by biz_date
$$;
revoke all on function public.sd_coverage(text) from public, anon;
grant execute on function public.sd_coverage(text) to authenticated;

-- 有資料的店（店別下拉選單用）。
create or replace function public.sd_stores()
returns table(store_code text) language sql stable security invoker set search_path = '' as $$
  select store_code from public.sd_sales_daily union select store_code from public.sd_pos_daily
  union select store_code from public.sd_d365_inventory union select store_code from public.sd_delivery_orders
$$;
revoke all on function public.sd_stores() from public, anon;
grant execute on function public.sd_stores() to authenticated;

commit;
