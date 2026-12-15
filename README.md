# 管理系統

靜態網站，可由 GitHub Pages 發布。員工資料儲存在 Supabase；請勿將密碼、私密 API key 或 service_role key 提交至 GitHub。

## 設定

1. 在 Supabase Authentication 建立管理員帳號，關閉公開註冊及匿名登入。若開啟公開註冊，任何人都能建立帳號，即使無法讀取其他帳號資料。
2. 在指定 Supabase 專案執行 `schema.sql` 與 `supabase/migrations/` 內的檔案。員工依「所屬店」分享：同一間店的帳號看同一份員工資料，管理員看全部，未分店的員工只有管理員看得到。
3. 將網站檔案發布至 GitHub Pages，並部署 `supabase/functions/admin-login`。登入服務使用 Supabase Auth 驗證帳號密碼，成功後自動提供公開金鑰。此函式必須允許未持有 JWT 的登入請求，但會在內部驗證帳號密碼。公開金鑰不能當成保護資料的密碼。
4. 使用剛建立的帳號登入。GitHub 儲存庫不需要包含任何 API key。

## 帳號管理

管理員在網站「帳號管理」頁新增、停用、刪除帳號和重設密碼，不需要進 Supabase 或 Azure 後台。新增帳號時 Azure 後端會同時建立 Supabase Auth 與 Entra External ID 兩邊的登入（密碼相同），並記錄所屬店。每個帳號可勾選「銷售、商品、外送報表只看所屬店」。

帳號的管理金鑰只放在 Azure Function App 的設定（Key Vault 參照）：`SUPABASE_SECRET_KEY`、`ENTRA_TENANT_ID`、`ENTRA_TENANT_DOMAIN`、`ENTRA_ADMIN_CLIENT_ID`、`ENTRA_ADMIN_CLIENT_SECRET`。網頁和 GitHub 不含任何金鑰。

## 資料中心的公司登入

資料中心（`store-data/`）支援兩種登入：電子郵件密碼（Supabase，直接查詢，受 RLS 保護）與公司登入（Azure）。公司登入沿用管理平台的 Azure 登入：同一個分頁已在管理平台用公司登入時會自動進入；回呼網址使用管理平台首頁，不需要另外在 Entra 註冊。公司登入的資料讀寫經由 Azure 後端的 `store-data/{resource}` API，後端依帳號重做和資料庫相同的權限判斷（管理員或勾選「資料中心」、只看所屬店、匯入與忽略名單只限管理員）。

## 資料中心：上傳到 OneDrive（只有管理員）

資料中心左側「管理 → ☁️ 上傳到 OneDrive」可以把檔案上傳到指定的個人 OneDrive（outlook/hotmail）資料夾。只有管理員看得到這頁，Azure 後端的 `onedrive/{action}` API 也只接受管理員。

- 第一次使用時按「連結 OneDrive」，在微軟登入頁輸入畫面上的代碼，用要存放檔案的帳號登入並按「接受」。後端把更新權杖用 `ONEDRIVE_TOKEN_KEY` 加密後存進 Supabase 的 `onedrive_link` 資料表，之後自動換新；授權失效時頁面會提示重新連結。
- 檔案依類型和台北時間的月份自動放進子資料夾，例如 `/網站上傳/試算表/2026-12`。類型有試算表、PDF、文件、圖片、影片、音訊、壓縮檔、郵件、其他；資料夾不存在會自動建立。同名檔案自動改名，不會覆蓋。
- 後端只負責建立一次性的上傳網址，檔案由瀏覽器分段（每段 10 MB）直接傳到 OneDrive，不經過 Azure Functions。單檔上限預設 250 MB，執行檔與腳本（.exe、.bat、.ps1 等）一律不收。

Azure Function App 設定：

| 名稱 | 說明 |
| --- | --- |
| `ONEDRIVE_CLIENT_ID` | 個人帳號用的應用程式註冊（Client ID）。帳戶類型選「僅限個人 Microsoft 帳戶」，開啟「允許公用用戶端流程」，委派權限 `Files.ReadWrite`、`User.Read`、`offline_access`，不需要用戶端密碼。 |
| `ONEDRIVE_TOKEN_KEY` | 32 位元組隨機金鑰的 base64（Key Vault 參照），用來加密更新權杖。換掉金鑰後需要重新連結。 |
| `ONEDRIVE_FOLDER` | 選填，預設 `網站上傳`。 |
| `ONEDRIVE_MAX_MB` | 選填，預設 `250`。 |
| `ONEDRIVE_ALLOWED_EXTENSIONS` | 選填，例如 `xlsx,pdf`；空白表示除了執行檔以外都可以。 |

資料表：`supabase/migrations/20261215000000_onedrive_link.sql`。

### Outlook 郵件（.msg）預覽與分類

- 上傳 .msg 時，瀏覽器先解析郵件（`vendor/msgreader/msg.mjs`，用到時才載入），再依「📧 郵件分類規則」由上往下比對，符合第一條就放到該條的資料夾；都不符合放到 `郵件/未分類`。規則條件可比對寄件者、收件者、主旨、內文、有沒有附件、附件類型；資料夾可用 `{年-月}`、`{年}`、`{寄件者名稱}`。
- 上傳結果和「最近上傳」的郵件可以按 👁 預覽，看到主旨、寄件者、收件者、日期、內文和附件（附件可下載，附在信裡的 .msg 也能再開預覽）。內文在不能執行程式的沙箱裡顯示，外部圖片一律擋掉。
- 預覽視窗可以把郵件移到 `郵件/` 底下其他資料夾，或「移動並建立規則…」用這封信的寄件者預先填好一條規則。
- 「最近上傳」改由 Supabase 的 `onedrive_uploads` 記錄（只列資料中心上傳的檔案），規則存在 `onedrive_settings`：`supabase/migrations/20261215010000_onedrive_mail.sql`。後端只允許預覽與移動有記錄、而且在上傳資料夾底下的檔案。

## 到期日算法

輸入當前年齡，之後每年 1 月 1 日自動加一。勞工體檢以目前年齡套用：未滿 40 歲 5 年、40 至 64 歲 3 年、65 歲以上 1 年；年齡跨越門檻時會重新計算。供膳體檢為 1 年。距到期日 30 天內或已逾期顯示提醒；同一員工同時有逾期及即將到期，以逾期計數。閏日往後加年時使用該年 2 月最後一天。

年齡依曆年變動，並非依生日計算的實際足歲，與使用者指定規則一致。到期日為管理上的推估，不代表法律判定。
