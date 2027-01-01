-- 外籍勞工：勾選後記錄工作證和居留證的到期日（都可以先不填，網站只提醒）。
alter table public.employees
  add column if not exists is_foreign boolean not null default false,
  add column if not exists work_permit_expiry date,
  add column if not exists residence_permit_expiry date;
