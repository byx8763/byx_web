/* 資料中心的表格：和管理平台的表格規則一致。
   - 點欄位標題排序：由小到大 → 由大到小 → 原本順序；空白或「—」一律排最後；合計列固定在最下面。
   - 「欄位設定」：勾選要顯示的欄位、用 ▲▼ 或拖曳調整順序；拖曳標題右側邊線調整寬度（雙擊邊線恢復）。
   - 欄位設定存在這台瀏覽器（localStorage），每種表格分開記。 */

const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const collator = new Intl.Collator('zh-Hant', { numeric: true, sensitivity: 'base' });
const blank = v => v === null || v === undefined || v === '' || (typeof v === 'number' && !Number.isFinite(v));
function compare(a, b) {
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  return collator.compare(String(a), String(b));
}

/**
 * @param {HTMLElement} host 放表格的容器
 * @param {object} o
 *   key: 記住欄位設定用的名稱
 *   columns: [{ id, title, num?, fixed?, value?(row) 排序用的值, html(row) 格子內容 }]
 *   toolbar: 放「欄位設定」按鈕的元素（可省略）
 *   rowClass?(row), empty: 沒資料時的文字, limit: 一次顯示幾列（排序看全部資料）
 *   sort: { id, dir } 預設排序；onSort?(sort) 排序改變時呼叫
 *   total?: 合計列 { [id]: html }（固定在最下面）
 */
export function dataTable(host, o) {
  const KEY = 'sd_cols_' + o.key;
  let prefs = { hidden: [], order: [], widths: {} };
  try { const s = JSON.parse(localStorage.getItem(KEY) || 'null'); if (s && Array.isArray(s.hidden) && s.widths) prefs = { order: [], ...s }; } catch {}
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(prefs)); } catch {} };
  const byId = new Map(o.columns.map(c => [c.id, c]));
  const order = () => {
    const saved = prefs.order.filter(id => byId.has(id));
    for (const [i, c] of o.columns.entries()) if (!saved.includes(c.id)) { const prev = o.columns.slice(0, i).reverse().find(p => saved.includes(p.id)); saved.splice(prev ? saved.indexOf(prev.id) + 1 : 0, 0, c.id); }
    return saved;
  };
  const visible = () => order().filter(id => byId.get(id).fixed || !prefs.hidden.includes(id)).map(id => byId.get(id));
  let sort = o.sort ? { ...o.sort } : null, rows = [], limit = o.limit || 300;

  if (o.toolbar) {
    o.toolbar.insertAdjacentHTML('beforeend', `<details class="cols"><summary class="btn btn-sm"><svg class="icon" aria-hidden="true"><use href="#i-columns"/></svg>欄位設定</summary><div class="colmenu"><p class="muted small">勾選要顯示的欄位；用 ▲▼ 或拖曳項目調整順序。拖曳欄位標題右側邊線可調整寬度，雙擊邊線恢復。</p><div class="col-list"></div><div class="row-buttons"><button type="button" class="btn btn-sm" data-all>全部顯示</button><button type="button" class="btn btn-sm" data-reset>重設寬度與順序</button></div></div></details>`);
    const menu = o.toolbar.lastElementChild, list = menu.querySelector('.col-list');
    const drawList = () => {
      const ids = order();
      list.innerHTML = ids.map((id, i) => { const c = byId.get(id); return `<div class="col-item" draggable="true" data-id="${id}"><label class="check" title="${c.fixed ? '這欄一律顯示' : ''}"><input type="checkbox" class="checkbox" data-toggle="${id}" ${c.fixed ? 'checked disabled' : prefs.hidden.includes(id) ? '' : 'checked'}>${esc(c.title)}</label><span><button type="button" class="btn btn-quiet btn-square btn-xs" data-up="${id}" aria-label="往上移" ${i === 0 ? 'disabled' : ''}><svg class="icon" aria-hidden="true"><use href="#i-up"/></svg></button><button type="button" class="btn btn-quiet btn-square btn-xs" data-down="${id}" aria-label="往下移" ${i === ids.length - 1 ? 'disabled' : ''}><svg class="icon" aria-hidden="true"><use href="#i-down"/></svg></button></span></div>`; }).join('');
    };
    const move = (id, to) => { const ids = order(); const from = ids.indexOf(id); if (to < 0 || to >= ids.length) return; ids.splice(from, 1); ids.splice(to, 0, id); prefs.order = ids; save(); drawList(); render(); };
    list.addEventListener('change', e => { const id = e.target.dataset.toggle; if (!id) return; prefs.hidden = e.target.checked ? prefs.hidden.filter(x => x !== id) : [...new Set([...prefs.hidden, id])]; save(); render(); });
    list.addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; const ids = order(); if (b.dataset.up) move(b.dataset.up, ids.indexOf(b.dataset.up) - 1); if (b.dataset.down) move(b.dataset.down, ids.indexOf(b.dataset.down) + 1); });
    let dragging = null;
    list.addEventListener('dragstart', e => { dragging = e.target.closest('.col-item')?.dataset.id || null; e.dataTransfer.effectAllowed = 'move'; });
    list.addEventListener('dragover', e => { if (dragging) e.preventDefault(); });
    list.addEventListener('drop', e => { e.preventDefault(); const over = e.target.closest('.col-item')?.dataset.id; if (!dragging || !over) return; move(dragging, order().indexOf(over)); dragging = null; });
    menu.querySelector('[data-all]').addEventListener('click', () => { prefs.hidden = []; save(); drawList(); render(); });
    menu.querySelector('[data-reset]').addEventListener('click', () => { prefs.widths = {}; prefs.order = []; save(); drawList(); render(); });
    drawList();
  }

  function sorted() {
    if (!sort || !sort.dir) return rows;
    const col = byId.get(sort.id); if (!col) return rows;
    const val = col.value || (r => r[col.id]);
    const idx = new Map(rows.map((r, i) => [r, i]));
    return [...rows].sort((a, b) => {
      const x = val(a), y = val(b), bx = blank(x), by = blank(y);
      if (bx || by) return bx === by ? idx.get(a) - idx.get(b) : bx ? 1 : -1;
      const c = compare(x, y);
      return (sort.dir === 'desc' ? -c : c) || idx.get(a) - idx.get(b);
    });
  }
  const width = id => prefs.widths[id] ? ` style="width:${prefs.widths[id]}px;min-width:${prefs.widths[id]}px;max-width:${prefs.widths[id]}px"` : '';
  function render() {
    const cols = visible(), list = sorted();
    const shown = list.slice(0, limit);
    const sortAttr = c => sort?.id === c.id && sort.dir ? ` aria-sort="${sort.dir === 'asc' ? 'ascending' : 'descending'}"` : '';
    host.innerHTML = `<table class="table dt${cols.length > 6 ? ' many' : ''}"><thead><tr class="table-row">${cols.map(c => `<th scope="col" data-col="${c.id}" class="table-heading table-heading-sortable ${c.num ? 'table-numeric' : ''} ${prefs.widths[c.id] ? 'sized' : ''}"${sortAttr(c)}${width(c.id)}><button type="button" class="table-sort" title="點一下排序">${esc(c.title)}</button><span class="grip" aria-hidden="true"></span></th>`).join('')}</tr></thead><tbody>
      ${shown.map(r => `<tr class="table-row ${o.rowClass ? o.rowClass(r) : ''}">${cols.map(c => `<td class="table-cell ${c.num ? 'table-numeric' : ''} ${prefs.widths[c.id] ? 'sized' : ''}" data-label="${esc(c.title)}"${width(c.id)}>${c.html(r)}</td>`).join('')}</tr>`).join('') || `<tr class="table-row"><td colspan="${cols.length}" class="table-cell dim">${esc(o.empty || '沒有資料')}</td></tr>`}
      ${o.total && rows.length ? `<tr class="table-row total">${cols.map(c => `<td class="table-cell ${c.num ? 'table-numeric' : ''}" data-label="${esc(c.title)}">${o.total[c.id] ?? ''}</td>`).join('')}</tr>` : ''}
    </tbody></table>${list.length > limit ? `<button type="button" class="btn more" data-more>再顯示 ${Math.min(o.limit || 300, list.length - limit)} 筆（目前 ${limit} / ${list.length}）</button>` : ''}`;
    host.querySelector('[data-more]')?.addEventListener('click', () => { limit += o.limit || 300; render(); });
    for (const th of host.querySelectorAll('th[data-col]')) {
      const id = th.dataset.col, grip = th.querySelector('.grip');
      const toggle = () => { const dir = sort?.id !== id || !sort.dir ? 'asc' : sort.dir === 'asc' ? 'desc' : null; sort = { id, dir }; o.onSort?.(dir ? sort : null); render(); };
      th.querySelector('.table-sort').addEventListener('click', toggle);
      grip.addEventListener('dblclick', e => { e.stopPropagation(); delete prefs.widths[id]; save(); render(); });
      grip.addEventListener('pointerdown', e => {
        e.preventDefault(); e.stopPropagation();
        const startX = e.clientX, startW = th.getBoundingClientRect().width;
        grip.setPointerCapture(e.pointerId); grip.classList.add('on');
        const mv = ev => { const w = Math.max(48, Math.min(600, Math.round(startW + ev.clientX - startX))); prefs.widths[id] = w; th.style.width = th.style.minWidth = th.style.maxWidth = w + 'px'; th.classList.add('sized'); };
        const up = () => { grip.classList.remove('on'); grip.removeEventListener('pointermove', mv); grip.removeEventListener('pointerup', up); grip.removeEventListener('pointercancel', up); save(); render(); };
        grip.addEventListener('pointermove', mv); grip.addEventListener('pointerup', up); grip.addEventListener('pointercancel', up);
      });
    }
  }
  return {
    setRows(next, { resetLimit = true } = {}) { rows = next; if (resetLimit) limit = o.limit || 300; render(); },
    rows: () => sorted(),
    columns: () => visible(),
  };
}
