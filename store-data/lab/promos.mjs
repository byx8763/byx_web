/* 新品與促銷檔期設定（測試專區，只有管理員）：新增、修改、刪除檔期。
   開始前 7 天到結束日，檔期會顯示在管理平台主畫面的「目前新品及促銷活動」。 */
import { KINDS, SHOW_DAYS, MAX_ITEMS, taipeiToday, rangeText, stateOf, reminderOf, normalize } from './promo-model.mjs?v=20270102a';
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const STATE = { active: ['進行中', 'badge-success'], upcoming: ['即將開始', 'badge-warning'], ended: ['已結束', ''] };
const blankItem = () => ({ code: '', name: '', price: '' });

export async function show({ view, params, isAlive, promos, backend }) {
  let list = await promos.list(), filter = params.tab === 'history' ? 'ended' : 'current', message = '', menu = null;
  if (!isAlive()) return;
  const today = taipeiToday();
  const linked = params.id && list.find(p => p.id === params.id);
  if (linked) edit(linked); else { if (params.id) message = '找不到這個檔期，可能已經刪除。'; table(); }

  function table() {
    const count = { active: 0, upcoming: 0, ended: 0 };
    for (const p of list) count[stateOf(p, today)]++;
    const tabs = [['current', '', `目前檔期（${count.active + count.upcoming}）`], ['ended', '&tab=history', `歷史檔期（${count.ended}）`]];
    const rows = list.filter(p => (stateOf(p, today) === 'ended') === (filter === 'ended'))
      .sort((a, b) => filter === 'ended' ? b.end_date.localeCompare(a.end_date) : a.start_date.localeCompare(b.start_date));
    const history = filter === 'ended';
    // 網址記住目前在哪一頁，重新整理或分享連結時會回到同一頁。
    window.history.replaceState(null, '', '#lab?t=promos' + (history ? '&tab=history' : ''));
    view.innerHTML = `<nav class="ct-tabs" aria-label="檔期頁面">${tabs.map(([k, q, l]) => `<a href="#lab?t=promos${q}" data-f="${k}" ${filter === k ? 'aria-current="page"' : ''}>${l}</a>`).join('')}</nav><div class="card">
      <div class="sec-head"><h2>${history ? '歷史檔期' : '目前檔期'}</h2>${history ? '' : '<button type="button" class="btn btn-primary" id="prAdd">新增檔期</button>'}</div>
      <p class="muted">${history ? '過了結束日期的檔期會自動移到這裡。把結束日期往後改，就會回到目前檔期。' : `開始前 ${SHOW_DAYS} 天到結束日當天，檔期會顯示在管理平台主畫面的「目前新品及促銷活動」；結束後移到歷史檔期。`}</p>
      <p class="status" role="status"${message ? '' : ' hidden'}>${esc(message)}</p>
      ${rows.length ? `<div class="table-wrap"><table class="table pr-table"><thead><tr class="table-row">${['檔期', '期間', '商品', '狀態', '操作'].map(h => `<th class="table-heading">${h}</th>`).join('')}</tr></thead><tbody>${rows.map(row).join('')}</tbody></table></div>`
        : `<p class="blank">${filter === 'ended' ? '還沒有歷史檔期' : '目前沒有檔期，按「新增檔期」開始設定'}</p>`}
    </div>`;
    message = '';
    view.querySelector('#prAdd')?.addEventListener('click', () => edit(null));
    view.querySelectorAll('[data-f]').forEach(b => b.addEventListener('click', e => { if (e.ctrlKey || e.metaKey || e.shiftKey) return; e.preventDefault(); filter = b.dataset.f; table(); }));
    view.querySelectorAll('[data-edit]').forEach(b => b.addEventListener('click', () => edit(list.find(p => p.id === b.dataset.edit))));
  }
  function row(p) {
    const [label, cls] = STATE[stateOf(p, today)], r = reminderOf(p, today);
    return `<tr class="table-row"><td class="table-cell"><span class="badge">${KINDS[p.kind]}</span> <strong>${esc(p.name)}</strong>${p.note ? `<span class="why">${esc(p.note)}</span>` : ''}</td>
      <td class="table-cell nowrap">${rangeText(p)}</td>
      <td class="table-cell">${p.items.map(i => `<span class="pr-item">${esc(i.name)}${i.price == null ? '' : ` <span class="dim">$${Number(i.price).toLocaleString('en-US')}</span>`}</span>`).join('')}</td>
      <td class="table-cell nowrap"><span class="badge ${cls}">${label}</span>${r && r.label !== '進行中' ? `<span class="why">${r.label.replace('進行中，', '')}</span>` : ''}</td>
      <td class="table-cell"><button type="button" class="btn btn-sm" data-edit="${esc(p.id)}" aria-label="修改 ${esc(p.name)}">修改</button></td></tr>`;
  }

  function edit(p) {
    // 新增時先產生 id，連按兩次或重試也只會存成一筆。
    const id = p?.id || crypto.randomUUID();
    let items = p ? p.items.map(i => ({ ...i, price: i.price ?? '' })) : [blankItem()];
    view.innerHTML = `<form class="card pr-form" id="prForm" novalidate>
      <h2>${p ? '修改檔期' : '新增檔期'}</h2>
      <div class="pr-grid">
        <label class="field">類型<select class="select" name="kind">${Object.entries(KINDS).map(([k, l]) => `<option value="${k}" ${k === (p?.kind || 'promo') ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
        <label class="field pr-wide">檔期名稱<input class="input" name="name" maxlength="60" value="${esc(p?.name)}" placeholder="例如 春節分享餐"></label>
        <label class="field">開始日期<input class="input" type="date" name="start_date" value="${esc(p?.start_date)}"></label>
        <label class="field">結束日期（沒有就留空）<input class="input" type="date" name="end_date" value="${esc(p?.end_date)}"></label>
      </div>
      <p class="muted pr-hint">開始前 ${SHOW_DAYS} 天會出現在管理平台主畫面，結束日過後自動消失；沒有結束日期的會一直顯示。</p>
      <h3 class="pr-sub">商品</h3>
      <p class="muted" id="prHint">可以自己輸入。</p>
      <div id="prItems"></div><datalist id="prMenu"></datalist>
      <div><button type="button" class="btn btn-sm" id="prItemAdd">加一項商品</button></div>
      <label class="field">備註<textarea class="input" name="note" rows="2" maxlength="500">${esc(p?.note)}</textarea></label>
      <p class="status error" id="prError" role="alert"></p>
      <div class="row-buttons"><button type="submit" class="btn btn-primary">儲存</button><button type="button" class="btn" id="prCancel">取消</button>${p ? '<button type="button" class="btn btn-quiet danger-text" id="prDelete">刪除檔期</button>' : ''}</div>
    </form>`;
    const form = view.querySelector('#prForm'), box = form.querySelector('#prItems'), error = form.querySelector('#prError');
    const read = () => { items = [...box.children].map(el => Object.fromEntries(['code', 'name', 'price'].map(k => [k, el.querySelector(`[data-k=${k}]`).value]))); };
    const draw = () => {
      box.innerHTML = items.map((i, n) => `<div class="pr-row"><input class="input" data-k="name" list="prMenu" maxlength="100" value="${esc(i.name)}" placeholder="商品名稱" aria-label="第 ${n + 1} 項商品名稱"><input class="input" data-k="code" maxlength="20" value="${esc(i.code)}" placeholder="代碼（選填）" aria-label="第 ${n + 1} 項代碼"><input class="input" data-k="price" inputmode="numeric" maxlength="6" value="${esc(i.price)}" placeholder="價格（選填）" aria-label="第 ${n + 1} 項價格"><button type="button" class="btn btn-sm" data-del="${n}" aria-label="移除第 ${n + 1} 項">移除</button></div>`).join('');
      form.querySelector('#prItemAdd').disabled = items.length >= MAX_ITEMS;
    };
    draw();
    form.querySelector('#prItemAdd').addEventListener('click', () => { read(); items.push(blankItem()); draw(); box.lastElementChild.querySelector('input').focus(); });
    box.addEventListener('click', e => { const b = e.target.closest('[data-del]'); if (!b) return; read(); items.splice(Number(b.dataset.del), 1); if (!items.length) items.push(blankItem()); draw(); });
    // 選了官網餐點時，自動帶入代碼和價格。
    box.addEventListener('input', e => {
      if (e.target.dataset.k !== 'name') return;
      const hit = menu?.get(e.target.value); if (!hit) return;
      const el = e.target.closest('.pr-row'); e.target.value = hit.name;
      el.querySelector('[data-k=code]').value = hit.code; el.querySelector('[data-k=price]').value = hit.price ?? '';
    });
    form.querySelector('#prCancel').addEventListener('click', table);
    const run = async (work, done, next = filter) => { // next：存檔後要顯示的頁面（依檔期是否已結束）
      const buttons = form.querySelectorAll('button'); error.textContent = ''; buttons.forEach(b => { b.disabled = true; });
      try { await work(); list = await promos.list(); if (!isAlive()) return; message = done; filter = next; table(); }
      catch (err) { buttons.forEach(b => { b.disabled = false; }); error.textContent = err.message; }
    };
    form.addEventListener('submit', e => {
      e.preventDefault(); read();
      let data; try { data = normalize({ ...Object.fromEntries(new FormData(form)), id, items }); } catch (err) { error.textContent = err.message; return; }
      run(() => promos.save(data), `✓ 已儲存「${data.name}」`, stateOf(data, today) === 'ended' ? 'ended' : 'current');
    });
    // 第一下先改成確認文字，再按一次才刪除。
    form.querySelector('#prDelete')?.addEventListener('click', e => {
      if (!e.target.dataset.sure) { e.target.dataset.sure = '1'; e.target.textContent = '確定刪除？再按一次'; return; }
      run(() => promos.remove(id), `已刪除「${p.name}」`);
    });
    loadMenu(form);
  }
  async function loadMenu(form) {
    try { menu ||= new Map(((await backend('/soldout/codes')).menu || []).map(m => [`${m.name}（${m.code}）`, m])); } catch { return; } // 讀不到官網餐點時照樣可以手動輸入
    if (!form.isConnected || !menu.size) return;
    form.querySelector('#prMenu').innerHTML = [...menu.keys()].map(k => `<option value="${esc(k)}"></option>`).join('');
    form.querySelector('#prHint').textContent = '輸入名稱可以從官網餐點選，會自動帶入代碼和價格；還沒上官網的新品直接輸入即可。';
  }
}
