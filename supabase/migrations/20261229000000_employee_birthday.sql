-- 員工生日（選填）。有生日的員工，年齡和體檢期限改用生日計算；沒有的照舊用 age_at_entry 推算。
alter table public.employees add column if not exists birthday date check (birthday >= date '1900-01-01');
