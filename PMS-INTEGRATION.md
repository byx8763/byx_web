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

1. 在既有 Supabase 專案執行 `supabase/migrations/20261129000000_pms_settings.sql`，新增 `public.pms_settings`。SQL 不修改員工資料；已包含 RLS 及 authenticated 權限。
2. 部署共用 Azure API，包含 `src/pms.mjs`、`src/pms-stores.json`、`src/index.js`、`src/supabase-employees.js`。兩版前端皆呼叫此 API；不需另外部署 Supabase Edge Function。`supabase/functions/pms/` 保留為可選的獨立服務原始碼，目前前端未使用。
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

## 營業額分析（後端定時抓取）

側邊欄「PMS 營運 → 營業額分析」讀取由 Azure 定時函式抓好、存在 Supabase 的營業額，與「銷售報表」分開，頁面本身不直接問 PMS。

- 抓取時間（台北時間）：每店每天兩次，時間依店號與日期固定算出的隨機值，分散對 PMS 的請求：打烊前 3 分到打烊前 1 分之間一次（沒成功的在打烊時補抓一次）；打烊後 1 到 10 分之間一次，用來判斷清機。打烊時間依 `pms_store_hours`（每週固定，初始資料為 200 家門市官網營業時間），某天有 `pms_store_hours_override` 時以特殊設定為準，公休不抓。只抓 `pms_revenue_stores` 裡的門市，由管理員在頁面勾選。
- 提早抓（`early`）：前一天打烊前、打烊後兩次都是已清機的店，隔天在打烊前那次之前 15 分鐘再多抓一次（最多 3 次，+3、+6 分），抓到的營業額同樣依抓取時間由晚的覆蓋早的。migration `20261205000000_pms_revenue_early.sql`。
- 打烊前 1 小時（`h60`）、打烊前 30 分鐘（`h30`）：每店各抓一次，往後 0 到 2 分鐘隨機分散（最多 3 次，+3、+6 分），抓到的營業額同樣依抓取時間由晚的覆蓋早的。migration `20261206000000_pms_revenue_h60_h30.sql`。
- 重試：打烊前那次最多 2 次（第 2 次在打烊時），打烊後那次最多 3 次（+2、+4 分）；同時最多 2 家，同一輪連續 5 家失敗就停下等下一分鐘，避免被 PMS 封鎖。次數用完或超過時限標「無資料」。
- 外送平台：每店每天在打烊後 15 分鐘抓一次 PMS 外送訂單（`/store/v2/rawOrder/getDeliveryOrderListByDate`，`orderDate` 為營業日），最多 3 次（+5、+10 分）。跟「外送訂單」頁面同一套算法：FP、UE 各自只算未取消的單量與金額，其他平台不計。統計存在 `pms_revenue_delivery`（永久），原始訂單清單 `raw` 跟營業額原始資料一樣打包、保留 1 個月。新竹湖口餐廳（TWI203）沒有外送平台，不抓。頁面表格顯示 FP / UE 單量與營業額、外送營業額合計，以及總營業額（營業額 + 外送營業額）。立即更新也會一起更新外送資料。
- 外送訂單頁面沿用：`GET /api/pms/orders` 查詢某店某天時，若 `pms_revenue_delivery` 有當天排程（打烊後）抓成功的原始訂單就直接回傳（多帶 `storedAt`），頁面顯示「資料來自資料庫」；沒有（例如營業中、手動更新的中途資料、原始資料已超過 1 個月清空）或讀取失敗才即時問 PMS。
- 已清機：抓到營業額 0（或打烊後 PMS 已換到隔天）標「已清機」，不覆蓋當天最終數字。
- 立即更新：頁面「立即更新」呼叫 `PUT /api/revenue/refresh`，馬上抓已勾選的門市（一次最多 20 家，同一家店 1 分鐘內略過），營業日以 PMS 回傳的資料日期為準，記為 `manual`。
- 每店每天一筆（`pms_revenue_daily`）：依抓取時間最後一次成功且不是 0 的 PMS 回應，含原始資料 `raw`。每小時營業額、來客數、預算由半小時明細合併存在 `pms_revenue_hourly`，永久保留。
- 打包：每天台北 03:15 把前一天以前尚未打包的原始資料壓成 `YYYY/MM/YYYY-MM-DD.json.gz`，放進 Storage 的私有空間 `pms-revenue-archive`；打包後超過 1 個月的 `raw` 才清空。管理員可在頁面下載（5 分鐘有效的簽名連結）。
- 權限：8 張資料表都開 RLS 且不開放 anon / authenticated，只有 Azure 後端的資料庫帳號讀寫。API `/api/revenue/{overview|range|config|stores|override|archives|archive|refresh}`：查詢需登入（「報表只看所屬店」的帳號只看到自己的店），設定與下載只限管理員。
- 後端程式：`azure-backend/src/revenue.mjs`（timer `revenueTick` 每分鐘、`revenueArchive` 每日），測試 `test/revenue.test.js`；設 `REVENUE_TEST_PG` 指向已套用 `supabase/migrations/20261204000000_pms_revenue.sql` 的測試資料庫可跑整合測試。App Setting `REVENUE_FETCH_DISABLED=1` 可暫停抓取與打包。
