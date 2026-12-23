-- 20261218000000_store_data_rls_speed.sql 改用 sd_can_view_all_stores 與 sd_viewable_stores 後，已沒有規則或程式使用這個函式。
-- 不加 cascade：如果還有東西依賴它，就直接失敗。
drop function if exists public.sd_can_view_store(text);
