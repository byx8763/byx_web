/* 表格排序：點欄位標題切換「由小到大 → 由大到小 → 原本順序」。
 * 只在瀏覽器端重新排列畫面上的列，不改資料也不呼叫後端。
 * 表格重新繪製（篩選、重新整理、自動更新）後會自動套用目前的排序。 */
(() => {
  const CSS = `
th.sortable{cursor:pointer;user-select:none;-webkit-user-select:none}
th.sortable:hover{color:#1d1b1a;background-color:rgba(0,0,0,.035)}
th.sortable:focus-visible{outline:2px solid #c8102e;outline-offset:-2px}
th.sortable::after{content:'⇅';display:inline-block;margin-left:4px;font-size:.85em;opacity:.3}
th.sortable:hover::after{opacity:.6}
th.sortable[aria-sort=ascending]::after{content:'▲';opacity:.9}
th.sortable[aria-sort=descending]::after{content:'▼';opacity:.9}`;
  let sheet = null;
  try { sheet = new CSSStyleSheet(); sheet.replaceSync(CSS); } catch { sheet = null; }
  const addStyle = root => {
    if (sheet && 'adoptedStyleSheets' in root) { if (!root.adoptedStyleSheets.includes(sheet)) root.adoptedStyleSheets = [...root.adoptedStyleSheets, sheet]; }
    else if (root === document) { const s = document.createElement('style'); s.textContent = CSS; document.head.append(s); }
  };

  // 每個頁面（主頁面或 PMS 看板）各自記住排序；以欄位名稱組合辨識同一種表格，表格重畫後仍能沿用。
  const states = new WeakMap(); // root -> Map(tableKey -> {col, dir})
  const order = new WeakMap();  // row -> 原本的順序
  const SKIP = new Set(['', '操作', '員工異動']);
  const labelOf = th => [...th.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join('').trim() || th.textContent.trim();
  const headRow = table => (table.tHead && table.tHead.rows.length === 1) ? table.tHead.rows[0] : null;
  const keyOf = table => { const row = headRow(table); return row ? [...row.cells].map(labelOf).join('|') : null; };
  const canSort = th => !SKIP.has(labelOf(th)) && th.colSpan === 1 && !th.querySelector('input,button,select,a');
  const stateFor = (root, table) => { let m = states.get(root); if (!m) states.set(root, m = new Map()); return [m, keyOf(table)]; };

  function cellValue(cell) {
    if (!cell) return '';
    if (cell.dataset.sortValue != null) return cell.dataset.sortValue;
    const field = cell.querySelector('input,select');
    if (field && !cell.textContent.trim()) {
      if (field.type === 'checkbox' || field.type === 'radio') return field.checked ? '1' : '0';
      if (field.tagName === 'SELECT') return field.selectedOptions[0]?.textContent.trim() || '';
      return field.value;
    }
    return cell.textContent.replace(/\s+/g, ' ').trim();
  }
  const NUM = /^(?:NT\$|\$)?\s*([+\-−]?)\s*(?:NT\$|\$)?\s*(\d[\d,]*(?:\.\d+)?)\s*(?:%|元|人|筆|家|天|次|KB|MB|GB|kB)?$/i;
  const blank = v => v === '' || /^[—–\-]+$/.test(v);
  const collator = new Intl.Collator('zh-Hant', {numeric: true, sensitivity: 'base'});
  function compare(a, b) {
    const ba = blank(a), bb = blank(b);
    if (ba || bb) return ba === bb ? 0 : ba ? 1 : -1; // 空白或「—」一律排在最後
    const ma = a.match(NUM), mb = b.match(NUM);
    if (ma && mb) return (ma[1] ? -1 : 1) * parseFloat(ma[2].replace(/,/g, '')) - (mb[1] ? -1 : 1) * parseFloat(mb[2].replace(/,/g, ''));
    return collator.compare(a, b);
  }
  const isTotal = row => /^(合計|總計|小計)/.test(row.cells[0]?.textContent.trim() || '');
  const isMessage = row => row.cells.length === 1 && row.cells[0].colSpan > 1;

  function sortBody(tbody, col, dir) {
    const rows = [...tbody.rows];
    if (!rows.length || rows.some(isMessage)) return;
    rows.forEach((r, i) => { if (!order.has(r)) order.set(r, i); });
    const pinned = rows.filter(isTotal), body = rows.filter(r => !isTotal(r));
    const values = new Map(body.map(r => [r, cellValue(r.cells[col])]));
    const sorted = body.slice().sort((x, y) => {
      if (!dir) return order.get(x) - order.get(y);
      const vx = values.get(x), vy = values.get(y);
      const c = compare(vx, vy);
      if (blank(vx) || blank(vy)) return c || order.get(x) - order.get(y);
      return (dir === 'desc' ? -c : c) || order.get(x) - order.get(y);
    }).concat(pinned);
    if (sorted.every((r, i) => r === rows[i])) return; // 已經是正確順序，不動 DOM（避免無限重排）
    tbody.append(...sorted);
  }

  function apply(root, table) {
    const row = headRow(table);
    if (!row || !table.tBodies.length) return;
    const [m, key] = stateFor(root, table), state = m.get(key);
    [...row.cells].forEach((th, i) => {
      if (!canSort(th)) { th.classList.remove('sortable'); return; }
      if (!th.classList.contains('sortable')) { th.classList.add('sortable'); th.tabIndex = 0; th.title = '點一下排序'; }
      th.setAttribute('aria-sort', state && state.col === i && state.dir ? (state.dir === 'asc' ? 'ascending' : 'descending') : 'none');
    });
    if (state) for (const tbody of table.tBodies) sortBody(tbody, state.col, state.dir);
  }

  function toggle(th) {
    const table = th.closest('table'), root = th.getRootNode();
    if (!table || !canSort(th) || headRow(table) !== th.parentElement) return;
    const [m, key] = stateFor(root, table), col = th.cellIndex, prev = m.get(key);
    const dir = !prev || prev.col !== col || !prev.dir ? 'asc' : prev.dir === 'asc' ? 'desc' : null;
    m.set(key, {col, dir});
    for (const t of root.querySelectorAll('table')) if (keyOf(t) === key) apply(root, t);
  }

  // 用 composedPath 讀到 PMS 看板（shadow root）裡真正被點的標題。
  const headerFrom = event => event.composedPath().find(n => n instanceof Element && n.tagName === 'TH' && n.classList.contains('sortable'));
  document.addEventListener('click', event => { const th = headerFrom(event); if (th) toggle(th); });
  document.addEventListener('keydown', event => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    const th = headerFrom(event); if (!th) return;
    event.preventDefault(); toggle(th);
  });

  function watch(root) {
    addStyle(root);
    const scan = () => root.querySelectorAll('table').forEach(t => apply(root, t));
    let queued = false;
    new MutationObserver(records => {
      if (queued) return;
      // 只在表格有變動時處理。
      if (!records.some(r => r.target.closest?.('table') || [...r.addedNodes].some(n => n.nodeType === 1 && (n.tagName === 'TABLE' || n.querySelector?.('table'))))) return;
      queued = true;
      queueMicrotask(() => { queued = false; scan(); });
    }).observe(root === document ? document.body : root, {childList: true, subtree: true});
    scan();
  }

  window.TableSort = {watch};
  if (document.body) watch(document); else document.addEventListener('DOMContentLoaded', () => watch(document));
})();
