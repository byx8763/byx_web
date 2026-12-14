-- 資料中心「上傳到 OneDrive」：記錄連結的個人 OneDrive 帳號與加密後的更新權杖（只有一列）。
-- 權杖由 Azure 後端用 ONEDRIVE_TOKEN_KEY（AES-256-GCM）加密後才寫入；網頁端（anon、authenticated）完全不能讀寫。
create table if not exists public.onedrive_link (
  id smallint primary key default 1 check (id = 1),
  account text not null,
  token text not null,
  updated_at timestamptz not null default now()
);
alter table public.onedrive_link enable row level security;
revoke all on public.onedrive_link from anon, authenticated;
