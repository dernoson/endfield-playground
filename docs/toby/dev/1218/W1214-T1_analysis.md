# W1214-T1｜問題與決策紀錄

2026-12-18。依 [Toby 開發守則](../../claude/AGENTS.md)、[工單](../../../work_dispatch/toby/1214/W1214-T1_depot_and_source_item.md)、[驗收說明](../../../work_dispatch/aaaaa/1214/ACCEPT_1214.md) 和 [MBD 工單](../../../work_dispatch/MBD/1214/W1214-M1_source_item_and_region_menu.md) 對照正式頁。分析基準為本機 `master`，HEAD 為 `3904102`，開始記錄前工作樹乾淨。後續順序見 [處理步驟](./W1214-T1_steps.md)。

## 2026-12-25 開發者回覆後的修訂方案

本次以 `dev/toby` 的 `aaf4ab9` 為基準，只更新分析文件。實作與測試待執行。原[處理步驟](./W1214-T1_steps.md)第 4 步的管線函式抽取方案取消，第 5 步的測試與設定另列於下方。

### V2 預計修改的 6 個正式程式檔案

引擎特許限於前三個檔案的結果輸出。後三個檔案負責把識別傳到卡片。每個檔案只改表列內容。

| 檔案 | 允許的變更 |
| --- | --- |
| `src/composables/useFlowEngine.ts` | 在既有配方收集階段讀取已匹配的 `recipe.id`，與摘要標籤一併交給引擎結果。 |
| `src/types/flow.ts` | 僅在 `FlowEngineResult` 宣告 `deviceMatchedRecipeIds`。 |
| `src/store/flowStore.ts` | 初始化、接收、替換、重設並公開設備與配方 ID 的對照表。 |
| `src/app/layouts/MainLayout.vue` | 僅在選取設備的卡片資料組裝處，依設備實例 ID 讀取並傳遞配方 ID。保留原有管線 computed 和畫布 prop。 |
| `src/app/layouts/toMachineCardProps.ts` | 分開傳遞摘要標籤與配方 ID，維持存貨口及取貨口行為。 |
| `src/app/layouts/toMachineCardFormulas.ts` | 移除標籤反推與唯一命中判斷，直接比對配方 ID，保留原順序。 |

不新增 `src/app/layouts/toPipelineSourceItemIds.ts`，不修改 `LayoutView.vue`、`RecipeRow.vue`、卡片排序、配方資料或畫布圖示。

### 配方識別與資料契約

- 採用現有的 `RecipeDef.id`。同一機型與型態的配方可能有相同產出和週期，各配方 ID 仍彼此不同。引擎的 `recipeIndex` 則是該機型與型態篩選後的位置，會隨配方清單排序改變。這次只需把既有配方 ID 經由引擎結果傳給卡片。
- 新欄位命名為 `deviceMatchedRecipeIds`。索引鍵為設備實例 ID，值為這次匹配的 `RecipeDef.id`。正式引擎每次成功計算都輸出一份新 map，零筆匹配時輸出空 map。`flowStore.deviceMatchedRecipeIds` 初始化為空 map，`applyResult()` 整份替換，`reset()` 清空。
- `FlowEngineResult.deviceMatchedRecipeIds` 規劃為選填的 `Map<string, RecipeDef['id']>`，相容現有以舊欄位建立 `FlowEngineResult` 的測試資料和呼叫端。`applyResult()` 收到缺欄位的結果時寫入空 map，避免殘留前次配方。store 對外一律提供 map。
- 合用現有標籤收集流程的節點篩選和配方查找。引擎從有效、非源、非匯且 `recipeMatched` 的節點，依現有 `machineType`、`machineMode` 與 `recipeIndex` 取回 `RecipeDef`，在同一輪走訪產生兩份 map。ID 在取得配方時寫入，顯示標籤仍依第一個產出品項組成。保留 `collectDeviceRecipeLabels()` 的既有回傳格式，供目前的測試呼叫。
- `MainLayout` 依 `device.id` 取出標籤與 ID，各自交給 `toMachineCardProps`。既有 `selectedRecipe` 用於「目前配方」摘要，可另加第四個選填參數 `matchedRecipeId`。`toMachineCardFormulas` 在目前機器型態的配方清單中以 `recipe.id === matchedRecipeId` 標記 `isRunning`。配方資料保持原順序，由卡片既有邏輯置頂。沒有識別或識別未命中目前清單時，各列皆無運作中標記。

### 範圍與測試安排

- 引擎特許範圍涵蓋匹配結果的收集與輸出、`FlowEngineResult` 和 `flowStore` 接線。配方匹配、鏈路驗證、流量、堵塞與各項統計沿用現行邏輯。未接存貨口的設備沿用既有鏈路規則。
- 測試與設定依原單元測試需求及開發守則 A.12 另行處理，均不屬於引擎特許。本次不建立 `docs/toby/test/layoutFlowWiring.test.ts`，也不修改 `tsconfig.app.json`。後續補測試時需確認 Vitest 收錄新檔，並將 `docs/toby/test/**/*.ts` 納入型別檢查。
- V2 逐一驗證蕎花、砂葉、芽針三筆同名的 `碳塊(2s)`，每次僅標記對應輸入的配方。未知 ID、未傳 ID 均不標記。驗證引擎只輸出有效且匹配的加工設備，排除源、匯、無效及未匹配節點，並確認重算與重設後不殘留舊 ID。
- V1 保留 `MainLayout` 原有的 `pipelineSourceItemIds`。後續規劃以元件測試觀察 `LayoutView` 收到的 prop，避免在測試中複製映射邏輯。以不同的 `connection.id` 和 `pipelineId` 驗證多條管線各自對應、零速率保留、任一端懸空或無品項時省略。現有 Vitest 使用 Node 環境，尚待確認 Vue 單檔元件的載入方式。
- 配方清單、引擎與管線的具體案例列於 [修訂執行順序](./W1214-T1_steps.md#2026-12-25-修訂執行順序)。

## 2026-12-18 原交付紀錄

下表保留 `88540d5` 的決策與行為。實作修訂時以本頁上方方案為準。

| 驗收項 | 問題與證據 | 已確認的處理方式 |
| --- | --- | --- |
| V2 正在運作中 | `MainLayout` 已按設備實例 ID 讀取 `deviceRecipeLabels`。原本 `toMachineCardProps` 只將標籤放進 `selectedRecipe` 摘要，組裝配方列時缺少該值。 | 改依使用者確認的範圍，在 `regular` 分支把標籤傳給 `toMachineCardFormulas`，只標記唯一命中的列，沿用卡片的置頂。 |
| V2 配方標籤撞名 | 引擎標籤只含第一個產出品項與秒數。現有資料有 8 組同機器、同型態的標籤碰撞。例如精煉爐用蕎花、砂葉、芽針製作碳塊，三筆都產生 `碳塊(2s)`，配方本身已有不同 ID。 | 撞名時各列維持原順序且無標籤。要精確支援撞名，需上游結果提供實際匹配的既有配方 ID。 |
| V3 存貨口 | `sinkDeliveries` 依品項彙總所有 sink 的交付速率，沒有「存貨口設備 ID → 正在存入的品項」清單。 | 依工單記停點，`savingItems` 維持空清單。交付時說明缺欄位。 |
| V1 源頭代號 | 完整連線以 `Connection.id` 查 `edgeFlows`，以 `pipelineId` 對應畫布管線。只接出料埠的懸空管線不產生拓撲邊。 | 兩端接好且有 `itemId` 就交代號，速率為 0 也交。只接出料埠、另一端懸空時整條無圖。Toby 傳到 `LayoutView`，MBD 負責接進 `GridCanvas` 和繪製。 |

- V2 程式證據見 [正式頁取值](../../../../src/app/layouts/MainLayout.vue#L80)、[卡片轉接](../../../../src/app/layouts/toMachineCardProps.ts#L73)、[配方組裝](../../../../src/app/layouts/toMachineCardFormulas.ts#L47)、[置頂邏輯](../../../../src/app/MachineCard/Index.vue#L44)。
- 錯誤辨識案例中的碳塊配方 ID 為 `refinery_p_81e181b9f1_0`、`refinery_p_81e181b9f1_1`、`refinery_p_81e181b9f1_2`，分別對應蕎花、砂葉、芽針。見 [配方資料](../../../../src/data/products.ts#L362) 與 [引擎標籤格式](../../../../src/composables/useFlowEngine.ts#L1333)。
- V3 與 V1 程式證據見 [交付量彙總](../../../../src/composables/useFlowEngine.ts#L1382)、[存貨口空清單](../../../../src/app/layouts/toMachineCardProps.ts#L68)、[正式拓撲](../../../../src/utils/layout/toTopology.ts#L91) 與 [EdgeFlow 契約](../../../../src/types/flow.ts#L216)。
