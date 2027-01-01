-- 生日和年齡都可以先不填，網站只提醒補填。原本的範圍檢查不變（空值會通過檢查）。
alter table public.employees alter column age_at_entry drop not null, alter column age_entry_year drop not null;
