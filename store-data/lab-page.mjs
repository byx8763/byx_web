/* 測試專區：還沒正式上線的功能先放這裡試用，只有管理員看得到。
   新增一個測試功能：在 LABS 加一筆，程式寫在自己的檔案，匯出 show({ view, params, isAlive, ...ctx })。
   點進去才會載入那個檔案，出錯也只影響它自己的畫面。功能正式上線後，把那一筆移除、改成一般頁面。
   例：{ id: 'demo', name: '功能名稱', desc: '一句話說明', updated: '2026-12-30', load: () => import('./lab/demo.mjs?v=20261230a') } */
export const LABS = [
  { id: 'catering', name: '外賣紀錄', desc: '廠商訂餐單、當天補登、POS 核對、期間查詢與月結', updated: '2026-12-30', load: () => import('./lab/catering.mjs?v=20270102d') },
  { id: 'promos', name: '新品與促銷檔期', desc: '設定新品和促銷的日期期間與商品，並在管理平台主畫面提醒', updated: '2026-12-30', load: () => import('./lab/promos.mjs?v=20270102b') },
];

const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const SUBTITLE = '還沒正式上線的功能先在這裡試用，只有管理員看得到';

export function listHtml(labs) {
  if (!labs.length) return '<div class="card blank">目前沒有測試中的功能</div>';
  return `<div class="lab-grid">${labs.map(l => `<a class="card lab-card" href="#lab?t=${encodeURIComponent(l.id)}"><span class="sec-head"><strong>${esc(l.name)}</strong><span class="badge badge-warning">測試中</span></span><span class="muted">${esc(l.desc)}</span>${l.updated ? `<span class="muted small">更新於 ${esc(l.updated)}</span>` : ''}</a>`).join('')}</div>`;
}

export function createLabPage({ view, head, isAlive, params = {}, labs = LABS, ctx = {} }) {
  async function show() {
    const lab = labs.find(l => l.id === params.t);
    if (!lab) {
      head('管理', '測試專區', SUBTITLE);
      view.innerHTML = (params.t ? '<p class="note">找不到這個測試功能，可能已經移除或正式上線。</p>' : '') + listHtml(labs);
      return;
    }
    head('測試專區', lab.name, esc(lab.desc));
    view.innerHTML = '<div><a class="btn btn-sm" href="#lab">回測試專區</a></div><div id="labBody"><p class="blank">讀取中…</p></div>';
    const body = view.querySelector('#labBody');
    try {
      const mod = await lab.load();
      if (!isAlive()) return;
      body.innerHTML = '';
      await mod.show({ ...ctx, view: body, params, isAlive });
    } catch (e) {
      if (isAlive()) body.innerHTML = `<p class="card blank status error">這個測試功能發生錯誤：${esc(e.message)}</p>`;
    }
  }
  return { show };
}
