# 管理系統

個人用。靜態網站走 GitHub Pages，資料在 Supabase，後端在 Azure Functions。**金鑰一律不進 GitHub。**

## 部署

- Supabase：執行 `schema.sql` 和 `supabase/migrations/`；Auth 關閉公開註冊與匿名登入。
- 部署 `supabase/functions/admin-login`（允許無 JWT 請求，內部驗證帳密）。
- 推到 GitHub Pages 即上線，不需建置。

## Azure Function App 設定（Key Vault 參照）

- 帳號：`SUPABASE_SECRET_KEY`、`ENTRA_TENANT_ID`、`ENTRA_TENANT_DOMAIN`、`ENTRA_ADMIN_CLIENT_ID`、`ENTRA_ADMIN_CLIENT_SECRET`
- OneDrive：`ONEDRIVE_CLIENT_ID`（僅個人帳戶、允許公用用戶端流程、`Files.ReadWrite` `User.Read` `offline_access`）、`ONEDRIVE_TOKEN_KEY`（32 位元組 base64，換掉要重新連結）
- 選填：`ONEDRIVE_FOLDER`（預設 `網站上傳`）、`ONEDRIVE_MAX_MB`（預設 250）、`ONEDRIVE_ALLOWED_EXTENSIONS`

## Master UI（管理平台、資料中心）

版本記在 `package.json`，檔案放 `vendor/`：

- `npm run vendor:master-ui`：更新 CSS 和圖表 JS
- `npm run vendor:icons`：重建 `index.html` 和 `store-data/index.html` 的圖示 sprite（新圖示先加進 `tools/build-icons.mjs` 的對照表）。PMS 看板在 shadow DOM 裡，維持自己的樣式
