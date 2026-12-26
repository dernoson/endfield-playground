# 0021_20261226_offline-tag-release

- **prev:** —
- **skill:** plan-history v3
- **status:** done

## 主題簡述

專案需要內測用的發佈方式：以打 tag 觸發，用 script 打包成離線版本。目前不上線。內測人員不需安裝 Node、不需 clone 專案，斷網也能操作正式頁 `/`。

**本計畫的約束**

- 產物不含 dev 頁面與其 chunk、stories、測試、文件、開發用 script，並須檢查實際產物內容。
- `pnpm dev` 仍須能開啟 `/dev`。
- 不擅自 push、建 PR、發 Release；`master` 的 push 與打 tag 一律須使用者明確指示。
- 只有打在 `master` 上的 tag 才可產生發佈；使用者稱「main」，本 repo 的主分支名稱為 `master`。
- `0020_20261226_pr113-unit-tests.md` 不混入本計畫的 commit。

## 規劃描述

使用者已同意以下方案，每一步完成後停下確認。

1. `src/router/index.ts`：dev 路由改為只在 `import.meta.env.DEV` 時註冊，使 build 不產生對應 chunk。
2. 圖示離線化：引入 `@iconify-json/lucide`，只註冊實際會用到的圖示（含 Nuxt UI 內建預設圖示）。
3. 離線打包：新增 release 專用的 Vite 設定，把 JS、CSS、字型、圖片、favicon 全部內嵌為單一 HTML；路由在此模式改用 hash history；版本字樣由 tag 注入。
4. 產物檢查 script：比對禁止字串與外部請求網址，不合格即失敗。
5. GitHub Actions：tag 觸發，先確認 tag 的 commit 在 `master` 上，再依序跑檢查、測試、打包、產物檢查、建立 Release。
6. README 補上發佈步驟與內測人員的開啟說明。

交付形式的比較：

| 形式 | 開啟方式 | 主要問題 |
| --- | --- | --- |
| 單一 HTML | 雙擊 | 檔案約 26 MB |
| 資料夾 zip，改為非 module script | 解壓後雙擊 | 未解壓就開啟會壞；字型與資源受各瀏覽器的 `file://` 限制 |
| zip 附本機伺服器 script | 執行 script | 執行原則與 SmartScreen 阻擋；各作業系統各需一份 |
| Electron／Tauri | 執行檔 | 體積、簽章與建置成本過高 |

## 觀察與推論

### O1 · 2026-12-26 07:48:01+08:00 — 現行 build 混入 dev 頁面

在 `dbc0484` 執行 `vite build`，產物共 186 檔、約 20 MB。其中有 `PaperFigMainField`（226 KB）、`L1ContractLab`、`FlowEngineTest`、`HistoryReplay` 等 dev chunk。檔名未見 stories、測試的 `.test` 檔、markdown 或 source map。

`src/router/index.ts` 的 `beforeEnter` 只擋導航，dynamic import 仍在模組圖內，因此 chunk 照樣輸出。

### O2 · 2026-12-26 07:48:02+08:00 — 現行產物無法以 file:// 開啟

headless Chrome 以 `file://` 開啟該產物為全白頁。資源路徑是絕對的 `/assets/...`，且 module script 被 CORS 擋下。

因此不能直接壓縮 `dist` 交付，必須改變打包形式。

### O3 · 2026-12-26 07:48:03+08:00 — 圖示在執行期向外部 API 取得

斷網載入時，頁面向 `api.iconify.design`、`api.unisvg.com`、`api.simplesvg.com` 請求 9 個 lucide 圖示並失敗，頂欄按鈕呈空白。專案未安裝 `@iconify-json/*`。字型與圖片皆為本機資源。

因此只改打包形式不夠，圖示必須內嵌，否則 console 必有錯誤。

### O4 · 2026-12-26 07:48:04+08:00 — 單一 HTML 原型可行

以 repo 外的原型（移除 dev 路由、memory history、資源全內嵌）打包，得到 25.8 MB 的單一 HTML，gzip 後 14.9 MB。Chrome 與 Edge 在斷網下以 `file://` 開啟，主畫面、字型、43 張圖片與 `localStorage` 均正常，產物內查無 dev 頁面名稱與 `/dev/` 路徑。

剩餘錯誤只有 O3 的圖示與未內嵌的 favicon。畫布操作、藍圖匯出入、Firefox 與 Safari 尚未測試。

### O5 · 2026-12-26 07:48:05+08:00 — repo 為公開，pre-release 任何人可下載

`gh api` 回報 repo 為 public，10 名 collaborator 皆有 push 權限。公開的 pre-release 附件不需登入即可下載；draft release 只有具 push 權限者看得到。

因此「只供內測」若指限制下載對象，要用 draft；若只是標示未正式，用 pre-release 即可。

### O6 · 2026-12-26 07:57:36+08:00 — build 已不含 dev 頁面

`src/router/index.ts` 改以 `import.meta.env.DEV` 三元式註冊 dev 路由後，產物由 186 檔減為 170 檔，JS 只剩 `index` 一個 chunk。以 sourcemap 列出全部 518 個來源模組，無一來自 `src/app/dev/`、stories、測試、`docs/` 或 `.storybook/`。

production 產物開啟 `/dev/flow-engine` 會導回 `/`。dev server 下 `/dev` 的全部子頁均可進入，console 無錯誤。type-check、lint-check、format-check 與 1207 個測試全部通過。

### O7 · 2026-12-26 08:07:28+08:00 — 圖示已內嵌，斷開外部網路無錯誤

`vite/inlineLucideIcons.ts` 在打包時從 chunk 蒐集圖示名稱（含 Nuxt UI 預設圖示），把 50 個圖示寫入 `index.html` 的 `IconifyPreload`，`index.html` 為 12.7 KB。圖示名稱不存在時打包會失敗。

封鎖 localhost 以外的主機後開啟產物，頂欄圖示全部顯示，外部請求為 0，console 無錯誤。type-check、lint-check、format-check、1207 個測試與 Storybook build 皆通過。

dev server 與 Storybook 開發模式仍於線上取得圖示。以樣板字串拼接的圖示名稱不會被蒐集，目前專案內無此用法。

### O8 · 2026-12-26 08:26:53+08:00 — 離線包可由單一指令產出並在 file:// 下操作

`pnpm build:offline v1.0.0-beta.1` 產出 25.9 MB 的單一 HTML。Chrome 與 Edge 在斷網下以 `file://` 開啟，載入、擺放設備、復原、重做、匯出藍圖、開啟設定、重新整理均正常，唯一的請求是檔案本身，console 無錯誤。未測試匯入藍圖。

`vite/singleHtml.ts` 以 chunk 的模組清單檢查禁止項目；刻意在 `main.ts` 引入 `DevLayout.vue` 時打包會失敗。`scripts/build-offline.mjs` 另檢查 tag 格式、產物只有一個檔案、沒有外部引用。

版本字樣在原位置會換行，改為靠右對齊且不換行，單行顯示。一般 build 維持 170 檔，dev server 顯示 `dev` 且 `/dev` 頁面可開啟。

### O9 · 2026-12-26 08:42:04+08:00 — release workflow 的步驟在 Linux 容器內通過

在 `node:24` 容器以乾淨 clone 依序執行 `.github/workflows/release.yml` 的全部 `run` 步驟：安裝、四項檢查（1207 個測試）與打包皆通過，actionlint 無錯誤。commit 不在 `master` 上時中止；同名 release 已存在時拒絕覆寫。

`gh` 以假指令取代，因此 GitHub 上的 tag 觸發、權限與 draft release 的建立尚未實測。

### O10 · 2026-12-26 08:45:46+08:00 — 發佈步驟與內測說明已完成

`README.md` 第 6 節為發佈步驟；`.github/release-notes.md` 為內測開啟說明，由 workflow 以 `--notes-file` 附在 Release，其後接自動產生的變更清單。actionlint 與全套檢查通過。

Release 頁面的實際呈現須等首次推送 tag 才能確認。

### O11 · 2026-12-26 08:50:28+08:00 — 首次推送 tag 觸發成功，但 checkout 失敗

#115 以 `4cfbbd5` 合入 `master`，`v1.0.0-beta.1` 打在該 commit 並推送。workflow 有觸發（run 51924064121），但在 checkout 步驟失敗，沒有建立 release。

原因是 `docs/paper/endfield-playground` 為 submodule 項目，卻沒有 `.gitmodules`。`persist-credentials: false` 會在 checkout 內執行 `git submodule foreach`，因此以 128 結束。本機 clone 可重現；移除該項目後即正常。O9 的模擬只執行 `run` 步驟，沒有涵蓋 `actions/checkout`，所以沒有發現。

### O12 · 2026-12-26 08:55:37+08:00 — v1.0.0-beta.2 發佈成功，附件實測通過

checkout 修正以 #116（`7bae904`）合入 `master`，推送 `v1.0.0-beta.2` 後 workflow 全部步驟通過（run 51924447147），建立標記為 pre-release 的 draft，附件 25.9 MB。未登入時從 API 查不到該 release。

下載該附件，於 Chrome 與 Edge 斷網以 `file://` 開啟，擺放、復原、重做、匯出、重新整理後匯入藍圖皆正常，無外部請求，console 無錯誤。Firefox 與 Safari 待內測人員回饋。

`v1.0.0-beta.1` 的 tag 保留，沒有對應的 release。

## 待辦

### 1 決定離線包的交付形式

- **state:** 完成
- **basis:** → O2、O4

採用單一 HTML 檔，雙擊開啟。比較見規劃描述。

**沿革**

- H1 · 2026-12-26 決斷 —— 採單一 HTML（使用者）

### 2 決定 tag 命名與版本字樣的來源

- **state:** 完成

採用 `v<major>.<minor>.<patch>-beta.<n>`，首個為 `v1.0.0-beta.1`。tag 是版本的唯一來源，打包時注入 `AppHeader` 的版本字樣；`package.json` 的 `0.0.0` 不動。非 tag 的開發環境顯示 `dev`。

**沿革**

- H1 · 2026-12-26 決斷 —— 採推薦的 tag 格式，版本由 tag 注入（使用者）

### 3 決定打包地點與產物的存放位置

- **state:** 完成
- **basis:** → O5

採用 GitHub Actions 由 tag 觸發，並呼叫可在本機執行的同一支 script。產物附在 draft release，由使用者確認後決定是否公開為 pre-release。

**沿革**

- H1 · 2026-12-26 決斷 —— 採 GitHub Actions 與 draft release；只認 `master` 上的 tag（使用者）

### 4 dev 路由只在開發環境註冊

- **state:** 完成
- **basis:** → O1、O6

production build 不得出現任何 `src/app/dev/` 的 chunk；`pnpm dev` 的 `/dev` 各頁照常。此項影響所有 build，不限離線包。

**沿革**

- H1 · 2026-12-26 決斷 —— 同意移除 build 中的 dev 路由（使用者）
- H2 · 2026-12-26 落地 —— dev 路由改為僅開發環境註冊 → O6

### 5 圖示改為內嵌

- **state:** 完成
- **needs:** 0021#1
- **basis:** → O3、O7

新增 devDependency `@iconify-json/lucide`，只註冊會用到的圖示。斷網時頁面不得發出任何外部請求，圖示皆須顯示。

**沿革**

- H1 · 2026-12-26 決斷 —— 同意新增 `@iconify-json/lucide`（使用者）
- H2 · 2026-12-26 落地 —— 打包時自動蒐集並內嵌 → O7

### 6 離線打包設定與產物檢查 script

- **state:** 完成
- **needs:** 0021#1、0021#2、0021#4、0021#5
- **basis:** → O2、O4、O8

本機一個指令即可產出離線包並檢查內容。以實際產物在斷網下驗證載入與基本操作，console 無錯誤。

**沿革**

- H1 · 2026-12-26 決斷 —— 操作功能由使用者實測認可；Firefox 與 Safari 等內測人員回饋（使用者）
- H2 · 2026-12-26 落地 —— `pnpm build:offline <tag>` 產出並檢查離線包 → O8

### 7 tag 觸發的 GitHub Actions workflow

- **state:** 完成
- **needs:** 0021#3、0021#6
- **basis:** → O5、O11、O12

workflow 第一步須驗證 tag 指向的 commit 已包含於 `origin/master`，不符即中止，不進入打包。`push.tags` 觸發條件本身無法限制分支，因此必須明確檢查。

推送者不在 workflow 內限制，由使用者以 GitHub tag ruleset（`v*`）保護。

任一檢查失敗就不得建立 Release。

**沿革**

- H1 · 2026-12-26 決斷 —— tag 必須打在 `master` 上才有效；push 與 tag 須使用者明確指示（使用者）
- H2 · 2026-12-26 決斷 —— workflow 不限制推送者，由 GitHub 端的 tag 保護處理（使用者）
- H3 · 2026-12-26 落地 —— workflow 完成並於容器內模擬通過，待首次推送 tag 實測 → O9
- H4 · 2026-12-26 決斷 —— 修正 checkout 後改用 `v1.0.0-beta.2`（使用者）
- H5 · 2026-12-26 落地 —— GitHub 上實跑成功，附件實測通過 → O12

### 8 發佈步驟與內測開啟說明

- **state:** 完成
- **needs:** 0021#6、0021#7
- **basis:** → O10

README 補上打 tag 的步驟；Release 說明附上開啟方式與支援的瀏覽器。

**沿革**

- H1 · 2026-12-26 落地 —— README 與 Release 說明補齊 → O10
