/* 管理平台「營運 › 外賣紀錄」：和資料中心「測試專區」用同一個頁面模組、同一份資料。
   畫面放在 shadow DOM，樣式直接用資料中心的 style.css，兩邊外觀一致，也不會影響管理平台其他頁面。 */
import { show } from '../store-data/lab/catering.mjs?v=20270102a';
import { createCateringData } from '../store-data/lab/catering-data.mjs?v=20270102a';

const STYLES = ['../vendor/master-ui/base.css?v=2.4.0', '../vendor/master-ui/master-ui.css?v=2.4.0', '../store-data/style.css?v=20270102c'];
let root = null, token = 0;

async function prepare(section) {
  const host = document.createElement('div');
  root = host.attachShadow({ mode: 'open' });
  const styles = STYLES.map(path => { const link = document.createElement('link'); link.rel = 'stylesheet'; link.href = new URL(path, import.meta.url).href; return link; });
  // 圖示的 <use> 只找得到同一個 shadow root 裡的 symbol，所以帶一份進來。
  root.append(...styles, document.querySelector('.icon-sprite').cloneNode(true), document.createElement('div'));
  const loaded = Promise.all(styles.map(link => new Promise((ok, no) => { link.onload = ok; link.onerror = () => no(new Error('樣式載入失敗，請重新整理')); })));
  section.replaceChildren(host);
  try { await loaded; } catch (e) { root = null; throw e; }
}

export function clear() { token++; root?.lastElementChild.replaceChildren(); }

// params：網址 #catering? 後面的條件；stores：店號對店名。
export async function open({ section, params, stores, defaultStore, azure, client, backend }) {
  const current = ++token, isAlive = () => current === token;
  try {
    if (!root?.host.isConnected) { section.innerHTML = '<p class="blank">讀取中…</p>'; await prepare(section); }
    if (!isAlive()) return;
    const old = root.lastElementChild, view = document.createElement('div');
    view.innerHTML = '<p class="blank">讀取中…</p>';
    old.replaceWith(view);
    await show({ view, params, isAlive, base: '#catering?', catering: createCateringData({ azure, client, backend }), store: () => defaultStore, nameOf: code => stores[code] || code, storeNames: stores });
  } catch (e) {
    if (!isAlive()) return;
    const message = document.createElement('p'); message.className = 'card blank'; message.setAttribute('role', 'alert'); message.textContent = '外賣紀錄讀取失敗：' + e.message;
    if (root) root.lastElementChild.replaceChildren(message); else section.replaceChildren(message);
  }
}
