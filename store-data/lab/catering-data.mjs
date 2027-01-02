/* 外賣紀錄的資料存取，資料中心「測試專區」和管理平台「營運」共用同一份。
   Supabase 登入直接讀寫 ct_ 資料表（RLS：管理員全部，有開通的帳號只限所屬店），Azure 登入經由後端 catering API。
   azure、client 都傳函式：登入方式和連線在登入後才確定。 */
const qs = o => new URLSearchParams(o).toString();
const must = ({ data, error }) => {
  if (['42P01', 'PGRST205'].includes(error?.code)) throw new Error('外賣紀錄的資料表還沒建立，請先在 Supabase 執行 SQL');
  if (error?.code === '23505') throw new Error('名稱重複');
  if (error) throw error;
  return data;
};
// 資料庫一次最多回 1000 筆，分頁抓完整清單。
export async function fetchAll(make) {
  const out = [];
  for (let i = 0; ; i += 1000) { const { data, error } = await make().range(i, i + 999); if (error) throw error; out.push(...data); if (data.length < 1000) return out; }
}

export function createCateringData({ azure, client, backend }) {
  const orders = code => client().from('ct_orders').select('*').eq('store_code', code);
  return {
    stores: async () => (azure() ? await backend('/catering/stores') : must(await client().from('ct_stores').select('store_code').order('created_at'))).map(r => r.store_code),
    settings: async code => {
      if (azure()) return backend('/catering/settings?' + qs({ store: code }));
      const [vendors, meals] = await Promise.all(['ct_vendors', 'ct_meals'].map(async t => must(await client().from(t).select('*').eq('store_code', code).order('created_at').order('name'))));
      return { vendors, meals };
    },
    orders: (code, from, to) => azure() ? backend('/catering/orders?' + qs({ store: code, from, to })) : fetchAll(() => orders(code).gte('meal_date', from).lte('meal_date', to).order('meal_date').order('id')),
    openOrders: code => azure() ? backend('/catering/orders?' + qs({ store: code, open: 1 })) : fetchAll(() => orders(code).eq('status', 'open').order('meal_date').order('id')),
    order: async id => azure() ? backend('/catering/order?' + qs({ id })) : must(await client().from('ct_orders').select('*').eq('id', id).maybeSingle()),
    save: async (kind, rows) => { if (azure()) await backend('/catering/' + kind, 'PUT', { rows }); else must(await client().from('ct_' + kind).upsert(rows)); },
    remove: async id => { if (azure()) await backend('/catering/order?' + qs({ id }), 'DELETE'); else must(await client().from('ct_orders').delete().eq('id', id)); },
  };
}
