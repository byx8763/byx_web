-- 餐廳資料：用 Google Places API 定時更新營業時間、電話、評分與評論數。
-- 設定只有一列：API 金鑰由 Azure 後端用 AES-256-GCM 加密後才寫入（PLACES_KEY_SECRET，沒有就用 ONEDRIVE_TOKEN_KEY）。
-- 兩張表網頁端（anon、authenticated）都不能直接讀寫，一律經由 Azure 後端 /api/places。
create table if not exists public.store_places_settings (
  id smallint primary key default 1 check (id = 1),
  api_key text,
  interval_hours integer not null default 168 check (interval_hours between 1 and 8760),
  enabled boolean not null default false,
  running_since timestamptz,
  last_run_at timestamptz,
  last_result jsonb,
  updated_at timestamptz not null default now()
);
alter table public.store_places_settings enable row level security;
revoke all on public.store_places_settings from anon, authenticated;

-- 每間店最新的 Google 資料；updated_at 是最後一次成功取得資料的時間，error 是最近一次失敗的原因。
create table if not exists public.store_places (
  store_id text primary key check (store_id ~ '^TW[A-Z]\d{3}$'),
  place_id text,
  google_name text,
  rating numeric(2,1),
  reviews integer,
  hours jsonb,
  phone text,
  map text,
  business_status text,
  error text,
  checked_at timestamptz,
  updated_at timestamptz
);
alter table public.store_places enable row level security;
revoke all on public.store_places from anon, authenticated;
