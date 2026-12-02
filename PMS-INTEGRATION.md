# PMS 營運整合

網站在側邊欄提供「PMS 營運」，下分外送訂單、銷售報表、產品管理三個頁面。首頁也提供功能入口。原有員工體檢與優惠券頁面保留。

## 原始碼位置

- 網站（合併登入）：此目錄的 `index.html`、`app.js`、`azure-config.js`、`dashboard.js`、`pms/`。預設使用 Supabase 電子郵件密碼登入；Supabase 無法回應（連線失敗、逾時 8 秒或 5xx）時自動切換為 Azure（Entra External ID）登入，也可手動切換。`azure-test/` 只保留轉址到主網站的頁面。
- Azure 登入的回呼網址固定為網站目錄（例如 `https://byx8763.github.io/byx_web/`），必須登記在 Entra 應用程式的 SPA 重新導向 URI。
- 共用 API：`../azure-migration/azure-backend/`。Azure 僅執行 API，資料庫全部使用原有 Supabase。
- 既有本機鏡像同步至 `kfc_web/`、`azure-migration/` 及 `azure-migration/azure-preview/`。

看板從 `pms_data` 匯入，來源資料夾不修改。`scripts/import-pms.py` 搭配 `scripts/pms_native.py` 可重新匯入及同步兩個版本；需 Python 3。共用導覽與登入維護於 `pms/host.js`，每頁設定及生命週期維護於 `pms/runtime.mjs`。

三個功能直接掛載為主網站同一份 document 內的原生元件，不使用 iframe、object 或另一個頁面的嵌入。版面共用主頁捲動；元件的 Shadow DOM 只隔離樣式與元素 ID。每次切頁會取消原頁計時器、停止舊查詢結果套用並關閉對話框。各頁以 mount(ctx) 初始化，沒有修改全域 fetch、沒有 parent-window 溝通。

外送訂單的整合版模板及計算邏輯維護於 `scripts/delivery/`，由匯入程式產生 `pms/delivery-orders/`。預設日期使用 Asia/Taipei 的當天；FP、UE 及合計金額均排除取消訂單，其他平台不計入合計。金額以整數分累加，缺漏金額會提示而不假設為零。明細篩選不改變摘要統計。窄版使用可展開的訂單卡片，桌面保留表格。

## 設定操作

登入後開啟銷售報表或產品管理，會先還原該帳號的雲端設定。修改後會在短暫停頓後自動儲存，成功後頁面頂端顯示「設定已自動儲存至帳號」；切換頁面時尚未送出的變更會立即儲存。自動儲存失敗時保留本次變更並顯示「重試」，此時離開頁面會提示。載入設定失敗時提供重新載入，避免用空設定覆蓋帳號資料。

- 銷售報表：所選門市（包括全數移除）、比較指標、趨勢圖指標、自動更新間隔。
- 產品管理：所選門市、報表期間、自動更新間隔、各門市手動產品開關與時間卡顯示設定。

設定不依賴瀏覽器 localStorage，不會自動匯入舊瀏覽器的設定，以免混用帳號。歷史營運資料及產品來源狀態仍由 PMS API 提供；手動開關只控制看板顯示，不修改 PMS 來源。

共用 API 分別驗證兩種登入：Supabase token 只送往固定專案的 Auth `/user` 驗證，拒絕匿名帳號；Azure token 沿用既有管理員 allowlist 與 scope 驗證。Supabase 設定依已驗證使用者 ID 隔離。Azure 設定以伺服器端既有 owner 與已驗證管理員 `oid` 分開儲存；兩種登入身分分開保存，沒有自動跨身分合併。儲存以設定 key 更新，不會覆蓋另一頁未修改的設定。同一 key 由多個裝置同時儲存時，以最後成功儲存者為準。

## 雲端啟用順序

部署使用既有 Supabase 專案及 Azure Functions，不建立 Azure 資料庫。啟用順序如下：

1. 在既有 Supabase 專案執行 `pms-settings.sql`，新增 `public.pms_settings`。SQL 不修改員工資料；已包含 RLS 及 authenticated 權限。
2. 部署共用 Azure API，包含 `src/pms.mjs`、`src/pms-auth.js`、`src/pms-stores.json`、`src/index.js`、`src/supabase-employees.js`。兩版前端皆呼叫此 API；不需另外部署 Supabase Edge Function。`supabase/functions/pms/` 保留為可選的獨立服務原始碼，目前前端未使用。
3. 沿用既有 Key Vault 連線、資料庫 CA 與管理員 allowlist，啟用 `AzureWebJobs.pms.Disabled=false`。目前既有資料庫帳號會繞過 RLS，API 對每項設定操作都以驗證後 owner 與 profile 限制。若日後改用非 bypassrls 的專用帳號，需另設最小權限政策，不可停用 RLS。設定表的 RLS 繼續保護 Supabase Data API 直接存取。
4. 發布靜態前端根目錄（`azure-test/` 只剩轉址頁）。Azure 的既有 CORS 必須涵蓋網站來源並允許 PUT。
5. 分別用兩版實際帳號驗證三頁查詢、儲存、重新登入、另一台電腦還原、不同帳號隔離及登出後拒絕查詢。

## 本機驗證

```text
node --test scripts/pms.test.mjs scripts/pms-auth.test.mjs scripts/pms-storage.test.mjs
node --test ../azure-migration/azure-backend/test/*.test.js
node scripts/preview-pms.mjs
```

預覽網址 `http://127.0.0.1:4180/index.html` 與 `/azure-test/index.html`。預覽替換登入並使用展示資料，設定僅存在預覽程序記憶體，兩版各用獨立測試帳號；不會連線或修改真實雲端帳號。不要把預覽伺服器用於正式服務。
