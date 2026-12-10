-- 資料中心：忽略名單（只影響 D365 品項明細與 POS 商品明細的顯示，不影響匯入、合計與其他統計）。
-- 名單全站共用；能瀏覽資料中心的人都讀得到，只有管理員能開關。
begin;

create table if not exists public.sd_ignore (
  kind text not null check (kind in ('d365', 'pos')),
  sku text not null,
  name text,
  updated_at timestamptz not null default now(),
  primary key (kind, sku)
);
alter table public.sd_ignore enable row level security;
revoke all on public.sd_ignore from anon, authenticated;
grant select on public.sd_ignore to authenticated;
drop policy if exists "store data readers" on public.sd_ignore;
create policy "store data readers" on public.sd_ignore for select to authenticated using ((select public.sd_can_view()));

-- 開關一個品項（on = true 加入忽略名單，false 移出）。
create or replace function public.sd_set_ignore(kind text, sku text, name text, "on" boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception '只有管理員可以修改忽略名單' using errcode = '42501'; end if;
  if kind not in ('d365', 'pos') then raise exception '未知的資料類型：%', kind; end if;
  if "on" then
    insert into public.sd_ignore (kind, sku, name) values (kind, sku, name)
    on conflict on constraint sd_ignore_pkey do update set name = excluded.name, updated_at = now();
  else
    delete from public.sd_ignore i where i.kind = sd_set_ignore.kind and i.sku = sd_set_ignore.sku;
  end if;
end $$;
revoke all on function public.sd_set_ignore(text, text, text, boolean) from public, anon;
grant execute on function public.sd_set_ignore(text, text, text, boolean) to authenticated;

-- 目前資料裡出現過的所有品項（忽略名單的來源清單），只看得到有權限的店。
create or replace function public.sd_item_catalog()
returns table(kind text, sku text, name text, item_group text) language sql stable security invoker set search_path = '' as $$
  select 'd365', d.sku, max(d.item_name), max(d.category) from public.sd_d365_inventory d group by d.sku
  union all
  select 'pos', it->>'sku', max(it->>'name'), max(it->>'group')
  from public.sd_pos_daily p cross join lateral jsonb_array_elements(coalesce(p.items, '[]'::jsonb)) it
  where coalesce(it->>'sku', '') <> '' group by it->>'sku'
$$;
revoke all on function public.sd_item_catalog() from public, anon;
grant execute on function public.sd_item_catalog() to authenticated;

commit;
