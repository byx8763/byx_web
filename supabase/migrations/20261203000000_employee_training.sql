-- 員工資料管理：在既有 employees 表加上職級、已完成訓練與最後變更時間。
-- 只新增欄位，不動既有的體檢資料；既有員工預設「服務員、尚無訓練」。
-- trainings 代碼：orientation 迎新簡介、boh BOH廚房、moh MOH總配、foh FOH櫃台、las LAS、food_safety 食安複訓、delivery 外送。
begin;
alter table public.employees
  add column if not exists rank text not null default '服務員'
    check (rank in ('服務員','訓練員','組長','襄理','副理','餐廳經理')),
  add column if not exists trainings text[] not null default '{}'
    check (trainings <@ array['orientation','boh','moh','foh','las','food_safety','delivery']::text[]),
  add column if not exists updated_at timestamptz not null default now();

create or replace function public.set_employees_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;
revoke all on function public.set_employees_updated_at() from public, anon, authenticated;

drop trigger if exists employees_set_updated_at on public.employees;
create trigger employees_set_updated_at before update on public.employees
  for each row execute function public.set_employees_updated_at();
commit;
