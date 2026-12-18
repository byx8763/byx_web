/* 外觀：淺色、深色、跟隨系統。在畫面出現前先套用，避免閃一下。 */
(function () {
  var KEY = 'sd_theme';
  var get = function () { try { return localStorage.getItem(KEY) || 'system'; } catch (e) { return 'system'; } };
  var apply = function (v) { if (v === 'light' || v === 'dark') document.documentElement.setAttribute('data-theme', v); else document.documentElement.removeAttribute('data-theme'); };
  apply(get());
  window.sdTheme = { get: get, set: function (v) { try { localStorage.setItem(KEY, v); } catch (e) {} apply(v); } };
  // iOS 點輸入框時不要自動放大（官方建議，只在 iOS 加上 maximum-scale）。
  if (window.CSS && CSS.supports('-webkit-touch-callout', 'none')) {
    var vp = document.querySelector('meta[name="viewport"]');
    if (vp) vp.content += ', maximum-scale=1';
  }
})();
