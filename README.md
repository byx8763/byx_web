# 管理系統

個人用。靜態網站走 GitHub Pages，資料在 Supabase，後端在 Azure Functions（Function App `byx`）。**金鑰一律不進 GitHub。**

## 文件

- [PMS-INTEGRATION.md](PMS-INTEGRATION.md)：PMS 四個看板、帳號設定、營業額定時抓取
- [vendor/msgreader/README.md](vendor/msgreader/README.md)：Outlook .msg 解析套件的來源與重建方式

## 資料夾

| 位置 | 內容 |
| --- | --- |
| `index.html`、`app.js`、`dashboard.js`、`staff.js`、`staff-import.js`、`style.css` | 管理平台：登入、主畫面、員工資料（職級、訓練、生日、體檢、外籍證件效期、批次匯入、匯出） |
| `samples/` | 網站上提供下載的匯入範例檔 |
| `pms/today-ranking/` | 今日營業額排行，只給 2026/12/31 用；選單到 2027/1/2 自動消失（`app.js` 的 `RANKING_ON`），之後可移除 |
| `accounts/`、`coupons/`、`restaurants/`、`pms/` | 管理平台的帳號與登入紀錄、優惠券、餐廳資料、PMS 看板 |
| `store-data/` | 資料中心（獨立頁面，共用登入）。「測試專區」的功能清單在 `lab-page.mjs`，各功能在 `lab/`（目前有外賣紀錄、新品與促銷檔期）；檔期提醒顯示在管理平台主畫面 |
| `catering/` | 管理平台「營運」的外賣紀錄：把 `store-data/lab/catering.mjs` 放進管理平台，資料和測試專區共用。一般帳號預設看不到，管理員在「帳號管理 › 可瀏覽頁面」逐一開通後可讀寫所屬店的資料 |
| `supabase/` | 資料庫 migration、第一次匯入的資料、登入用的 Edge Function |
| `vendor/`、`tools/` | 前端套件、圖示產生工具 |
| `azure-test/` | 舊網址，只負責轉到主網站 |

Azure 後端原始碼不在這個 repo，在電腦的 `kfc_web/azure-migration/azure-backend`。

## 部署

- 網站：推到 `main` 即上線，不需建置。
- Supabase：新專案先執行 `schema.sql`，再依檔名順序執行 `supabase/migrations/`；Auth 關閉公開註冊與匿名登入。售完歷史（`kfc-soldout-history.sql`）和 Google 打烊時間比對（`pms-revenue-google-compare.sql`）的 SQL 還沒放進 repo，在電腦的 `kfc_web/azure-migration/`。
- 登入：部署 `supabase/functions/admin-login`（允許無 JWT 請求，內部驗證帳密）。
- Azure：CORS 要允許網站來源（例如 `https://byx8763.github.io`）；Entra 應用程式的 SPA 重新導向 URI 要登記網站目錄（例如 `https://byx8763.github.io/byx_web/`）。

## Azure Function App 設定（機密用 Key Vault 參照）

- 登入驗證：`AUTH_ISSUER`、`AUTH_AUDIENCE`、`AUTH_JWKS_URI`、`ADMIN_OBJECT_IDS`
- 資料庫：`SUPABASE_POSTGRES_URL`、`SUPABASE_OWNER_ID`
- 帳號管理：`SUPABASE_SECRET_KEY`、`ENTRA_TENANT_ID`、`ENTRA_TENANT_DOMAIN`、`ENTRA_ADMIN_CLIENT_ID`、`ENTRA_ADMIN_CLIENT_SECRET`
- OneDrive：`ONEDRIVE_CLIENT_ID`（僅個人帳戶、允許公用用戶端流程、`Files.ReadWrite` `User.Read` `offline_access`）、`ONEDRIVE_TOKEN_KEY`（32 位元組 base64，換掉要重新連結）
- 選填：
  - `ONEDRIVE_FOLDER`（預設 `網站上傳`）、`ONEDRIVE_MAX_MB`（預設 250）、`ONEDRIVE_ALLOWED_EXTENSIONS`
  - `PLACES_KEY_SECRET`：加密 Google Places 金鑰用，沒設就用 `ONEDRIVE_TOKEN_KEY`
  - `REVENUE_FETCH_DISABLED=1`：暫停營業額抓取、打包與官網營業時間更新
  - `REVENUE_GOOGLE_COMPARE=0`：關閉 Google 打烊時間比對

## 前端套件與測試

版本記在 `package.json`，先 `npm install`：

- `npm run vendor:master-ui`：更新 `vendor/master-ui/` 的 CSS 和圖表 JS
- `npm run vendor:icons`：重建 `index.html` 和 `store-data/index.html` 的圖示 sprite（新圖示先加進 `tools/build-icons.mjs` 的對照表）
- `npm test`：資料中心的自動測試

PMS 看板在 shadow DOM 裡，用不到 Master UI 的元件 class，外觀由 `pms/master.css` 用同一套變數做出來。
