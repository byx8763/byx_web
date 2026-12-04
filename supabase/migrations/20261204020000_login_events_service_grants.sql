-- 登入服務（admin-login，用 service_role）要能查帳號是否存在、寫入登入紀錄。這個專案的 service_role 預設沒有資料表權限，需明確授權。
grant select on public.accounts to service_role;
grant select, insert on public.login_events to service_role;
grant usage on sequence public.login_events_id_seq to service_role;
