# W1214-T1｜處理步驟

依 2026-12-25 開發者回覆，V2 改用引擎實際匹配的配方 ID，並補 V1 與 V2 測試。V1 資料已接到 `LayoutView`，畫布圖示待 MBD 接續。欄位與取值依據見 [問題與決策紀錄](./W1214-T1_analysis.md)。

## 2026-12-25 修訂執行順序

目前已完成方案與步驟規劃，以下變更與驗證待執行。

| 順序 | 修改位置 | 工作與驗收 |
| --- | --- | --- |
| 1. 確認契約與範圍 | `W1214-T1_analysis.md` | 確認使用 `RecipeDef.id`，以設備實例 ID 索引 `deviceMatchedRecipeIds`。標籤繼續供摘要使用，引擎特許範圍限配方結果對接。 |
| 2. 接上引擎與 store | `src/composables/useFlowEngine.ts`、`src/types/flow.ts`、`src/store/flowStore.ts` | 在既有結果收集階段輸出 ID 與標籤。store 初始化、每輪替換與 reset 都有明確的空 map 行為。有效匹配可查到該筆配方 ID，源、匯、無效及未匹配節點均無條目。 |
| 3. 接上卡片 | `src/app/layouts/MainLayout.vue`、`src/app/layouts/toMachineCardProps.ts`、`src/app/layouts/toMachineCardFormulas.ts` | 分別傳入摘要與 ID，移除配方列的字串格式比對。只標記目前型態中 ID 命中的列，沿用卡片的置頂邏輯。 |
| 4. 抽出 V1 資料映射 | `src/app/layouts/MainLayout.vue`、L2 純函式 `toPipelineSourceItemIds` | 把現有邏輯移入純函式，正式頁 computed 使用它，傳給 `LayoutView` 的 prop 與資料規則沿用現況。 |
| 5. 補單元測試 | `docs/toby/test/layoutFlowWiring.test.ts`、`tsconfig.app.json` | 使用正式程式與配方資料，按下表驗證配方列、引擎結果與管線映射。確認新測試納入型別檢查與完整測試。 |
| 6. 驗收與交付 | 正式頁、變更差異與驗收紀錄 | 正式頁選取有匹配的設備，核對摘要及第一列的「正在運作中」。換到無匹配設備或斷開既有合法鏈並等候重算，確認標記消失。核對 `LayoutView` 收到的 V1 資料。執行品質檢查並記錄實際結果，保留 MBD 圖示與 V3 逐台欄位的交接狀態。 |

### 單元測試案例

| 對象 | 案例與預期 |
| --- | --- |
| `toMachineCardFormulas` | 真實配方 ID 命中時只標該列，保留配方原順序。傳入未知 ID、其他型態的 ID 或省略 ID 時各列皆無標記。 |
| 精煉爐碳塊三筆 | 分別傳入蕎花、砂葉、芽針的配方 ID。每次以配方列的輸入品項確認正確列有標記，其餘兩列無標記；三筆仍同為 `碳塊(2s)`。 |
| 引擎輸出與 store | 透過 `runFlowEngine()` 跑正式拓撲，驗證有效來源 → 加工設備 → 匯的配方 ID 寫入對應設備實例，摘要仍可讀取。分別涵蓋源、匯、無效設備，以及合法鏈上已接線但品項不符而未匹配的設備。重算後失去匹配與 `reset()` 都要清除舊識別。 |
| `pipelineSourceItemIds` | 多條管線各有代號，測試讓 `connection.id` 與 `pipelineId` 不同，驗證查流量與寫入結果使用正確的鍵。雙端接妥且有品項的零速率管線仍輸出。任一端懸空即使有舊流量也省略，缺少流量紀錄或缺少品項時同樣省略。 |

先執行 `pnpm exec vitest run docs/toby/test/layoutFlowWiring.test.ts`，再檢查 `git diff --check`、`pnpm type-check`、`pnpm lint-check`、`pnpm format-check`、`pnpm exec prettier --check docs/toby/test/` 和 `pnpm test`。

## 原交付步驟

下表記錄 `88540d5` 的交付狀態。V2 修訂驗收以本頁上方為準。

| 步驟 | 目標 | 目前狀態 |
| --- | --- | --- |
| [01 確認範圍](./W1214-T1_step_01_scope.md) | 先確認 V2，再確立 V3 停點與 V1 分工 | 已確認 |
| [02 接入源頭物品代號](./W1214-T1_step_02_source_data.md) | Toby 將既有引擎結果送到 `LayoutView` | 已完成並驗證資料接線 |
| [03 交接畫布與圖示](./W1214-T1_step_03_canvas_handoff.md) | MBD 接進 `GridCanvas`，只在源頭接點繪製圖示 | 已記錄 prop 契約，待 MBD 接續 |
| [04 正式頁驗收](./W1214-T1_step_04_verification.md) | 驗證 V1 管線案例與 V2 配方標籤、排序 | V1 待 MBD 圖示完成，V2 待正式頁驗收 |
| [05 品質與交付](./W1214-T1_step_05_quality_gate.md) | 檢查變更範圍、執行品質指令、記錄驗收和停點 | Toby 接線的品質檢查全數通過，畫面驗收待 MBD 接續 |
