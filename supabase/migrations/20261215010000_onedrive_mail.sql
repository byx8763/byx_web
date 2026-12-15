-- 資料中心「上傳到 OneDrive」第二版：上傳紀錄（最近上傳、預覽、移動）與郵件分類規則。
-- 只有 Azure 後端（資料庫擁有者帳號）讀寫；網頁端（anon、authenticated）完全不能碰。
create table if not exists public.onedrive_uploads (
  id bigint generated always as identity primary key,
  item_id text not null unique,
  name text not null,
  folder text not null default '',
  size bigint not null default 0,
  url text,
  uploaded_by text,
  rule text,
  created_at timestamptz not null default now()
);
create index if not exists onedrive_uploads_created_at on public.onedrive_uploads (created_at desc);
alter table public.onedrive_uploads enable row level security;
revoke all on public.onedrive_uploads from anon, authenticated;

create table if not exists public.onedrive_settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);
alter table public.onedrive_settings enable row level security;
revoke all on public.onedrive_settings from anon, authenticated;
