// 把管理平台和資料中心用到的 Master Icons（16px soft）做成 SVG sprite，寫進各自 index.html 的 icons 標記之間。
// 用法：npm run vendor:icons
import { readFileSync, writeFileSync } from 'node:fs';
// 網站裡的代號 → Master Icons 名稱
const DATA_CENTER = {
  grid: 'dashboard', sales: 'chart-bar', delivery: 'truck', product: 'package', receipt: 'receipt', 'eye-off': 'eye-off',
  upload: 'upload', cloud: 'cloud', folder: 'folder', rules: 'filter', db: 'database', alert: 'alert-circle', lock: 'lock',
  logout: 'log-out', menu: 'menu', refresh: 'refresh', close: 'x', filter: 'filter', store: 'store', download: 'download',
  list: 'list', back: 'arrow-left', sun: 'sun', moon: 'moon', monitor: 'monitor', columns: 'layout-columns',
  up: 'arrow-up', down: 'arrow-down', file: 'file', mail: 'mail', external: 'external-link', search: 'search', flask: 'flask-conical',
};
const ADMIN = {
  grid: 'dashboard', home: 'home', health: 'heart-pulse', users: 'users', bell: 'bell', coupon: 'ticket', delivery: 'truck',
  revenue: 'trending-up', sales: 'chart-bar', product: 'package', menu: 'menu', plus: 'plus', logout: 'log-out', eye: 'eye',
  'eye-off': 'eye-off', close: 'x', filter: 'filter', refresh: 'refresh', store: 'store', pin: 'map-pin', clock: 'clock',
  map: 'map', list: 'list', phone: 'phone', star: 'star', shield: 'shield', download: 'download', db: 'database',
  sun: 'sun', moon: 'moon', monitor: 'monitor', upload: 'upload', meal: 'utensils',
};
const TARGETS = [['../store-data/index.html', DATA_CENTER, '../vendor/master-icons/LICENSE'], ['../index.html', ADMIN, 'vendor/master-icons/LICENSE']];
const KEEP = ['fill', 'stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin', 'stroke-miterlimit'];
const symbol = (id, name) => {
  const svg = readFileSync(new URL(`../node_modules/@master/icons/icons/16/soft/${name}.svg`, import.meta.url), 'utf8').replace(/<!--[\s\S]*?-->\s*/, '');
  const root = svg.match(/<svg([^>]*)>/)[1];
  const attrs = KEEP.map(a => { const m = root.match(new RegExp(` ${a}="([^"]*)"`)); return m ? ` ${a}="${m[1]}"` : ''; }).join('');
  const body = svg.replace(/^[\s\S]*?<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '');
  return `<symbol id="i-${id}" viewBox="0 0 16 16"${attrs}>${body}</symbol>`;
};
for (const [path, icons, license] of TARGETS) {
  const symbols = Object.entries(icons).map(([id, name]) => symbol(id, name)).join('');
  const block = `<!-- icons:start Master Icons 1.0.7（MIT，Hugeicons 繪製），見 ${license}；請用 npm run vendor:icons 重建 --><svg xmlns="http://www.w3.org/2000/svg" class="icon-sprite" aria-hidden="true" focusable="false"><defs>${symbols}</defs></svg><!-- icons:end -->`;
  const file = new URL(path, import.meta.url);
  const html = readFileSync(file, 'utf8');
  if (!html.includes('<!-- icons:start')) throw new Error(`${path} 裡找不到 icons 標記`);
  writeFileSync(file, html.replace(/<!-- icons:start[\s\S]*?<!-- icons:end -->/, block));
  console.log(`${path}：寫入 ${Object.keys(icons).length} 個圖示`);
}
