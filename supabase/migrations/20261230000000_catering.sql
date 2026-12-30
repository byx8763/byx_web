-- 外賣紀錄（資料中心「測試專區」）：門店設定、廠商、餐點、訂單。只有管理員可以讀寫。
-- 服務費 %、餐點名稱與價格在建立訂單時複製一份到訂單，之後改設定不會動到舊訂單。
begin;

create table if not exists public.ct_stores (
  store_code text primary key check (store_code ~ '^TW[A-Z][0-9]{3}$'),
  created_at timestamptz not null default now()
);

create table if not exists public.ct_vendors (
  id uuid primary key default gen_random_uuid(),
  store_code text not null references public.ct_stores (store_code),
  name text not null check (length(trim(name)) between 1 and 60),
  fee_pct numeric(5,2) not null check (fee_pct between 0 and 100),
  mode text not null default 'advance' check (mode in ('advance', 'sameday')), -- 預先訂餐／當天補登
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (store_code, name),
  unique (store_code, id)
);

create table if not exists public.ct_meals (
  id uuid primary key default gen_random_uuid(),
  store_code text not null references public.ct_stores (store_code),
  name text not null check (length(trim(name)) between 1 and 60),
  contents text not null default '' check (length(contents) <= 300),
  price integer not null check (price between 0 and 1000000),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (store_code, name)
);

create table if not exists public.ct_orders (
  id uuid primary key default gen_random_uuid(),
  store_code text not null,
  vendor_id uuid not null,
  kind text not null default 'advance' check (kind in ('advance', 'sameday')),
  status text not null default 'open' check (status in ('open', 'done')),
  meal_date date not null,
  meal_time time,
  fee_pct numeric(5,2) not null check (fee_pct between 0 and 100),
  -- meal_id 為 null 表示核對時手動輸入的餐點；核對時才加入的餐點 qty 為 0
  -- [{ meal_id, name, contents, price, qty 訂餐份數, pos_qty POS 份數（未核對為 null） }]
  items jsonb not null check (jsonb_typeof(items) = 'array' and jsonb_array_length(items) between 1 and 100),
  pos_no text not null default '' check (length(pos_no) <= 40),
  invoice_no text not null default '' check (length(invoice_no) <= 20),
  adjustment integer not null default 0 check (abs(adjustment) <= 10000000), -- 正數加收、負數扣除
  adjust_reason text not null default '' check (length(adjust_reason) <= 200),
  note text not null default '' check (length(note) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (store_code, vendor_id) references public.ct_vendors (store_code, id),
  check (status = 'open' or pos_no <> '' or invoice_no <> '') -- 完成時訂單號、發票號至少要有一個
);
create index if not exists ct_orders_store_date_idx on public.ct_orders (store_code, meal_date);

create or replace function public.ct_touch() returns trigger language plpgsql set search_path = '' as $$
begin new.updated_at := now(); return new; end $$;
revoke all on function public.ct_touch() from public, anon, authenticated;
drop trigger if exists ct_orders_touch on public.ct_orders;
create trigger ct_orders_touch before update on public.ct_orders for each row execute function public.ct_touch();

do $$ declare t text; begin
  foreach t in array array['ct_stores', 'ct_vendors', 'ct_meals', 'ct_orders'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select, insert, update on public.%I to authenticated', t);
    execute format('drop policy if exists "admin only" on public.%I', t);
    execute format('create policy "admin only" on public.%I for all to authenticated using ((select public.is_admin())) with check ((select public.is_admin()))', t);
  end loop;
end $$;
grant delete on public.ct_orders to authenticated; -- 只有訂單可以刪除；廠商、餐點、門店用停用

commit;
