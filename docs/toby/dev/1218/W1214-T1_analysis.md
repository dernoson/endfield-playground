# W1214-T1｜問題與決策紀錄

2026-12-18。依 [Toby 開發守則](../../claude/AGENTS.md)、[工單](../../../work_dispatch/toby/1214/W1214-T1_depot_and_source_item.md)、[驗收說明](../../../work_dispatch/aaaaa/1214/ACCEPT_1214.md) 和 [MBD 工單](../../../work_dispatch/MBD/1214/W1214-M1_source_item_and_region_menu.md) 對照正式頁。分析基準為本機 `master`，HEAD 為 `3904102`，開始記錄前工作樹乾淨。後續順序見 [處理步驟](./W1214-T1_steps.md)。

| 驗收項 | 問題與證據 | 已確認的處理方式 |
| --- | --- | --- |
| V2 正在運作中 | `MainLayout` 已按設備實例 ID 讀取 `deviceRecipeLabels`。`toMachineCardProps` 將它放進 `selectedRecipe`，但 `regular` 分支呼叫 `toMachineCardFormulas` 時只傳機器與型態。配方列因此沒有 `isRunning`，卡片的既有置頂與標籤未觸發。 | 本次不修改 `toMachineCardProps.ts`，V2 記停點。週單只明列 Toby 負責該檔的 `depot-save` 分支。 |
| V2 配方標籤撞名 | 引擎標籤只含第一個產出品項與秒數。現有資料有 8 組同機器、同型態的標籤碰撞。例如精煉爐用蕎花、砂葉、芽針製作碳塊，三筆都產生 `碳塊(2s)`，配方本身已有不同 ID。 | 本次擱置撞名處理。日後若使用現有標籤接線，只有唯一命中時掛標籤，撞名時各列維持原順序且無標籤。要精確支援撞名，需上游結果提供實際匹配的既有配方 ID。 |
| V3 存貨口 | `sinkDeliveries` 依品項彙總所有 sink 的交付速率，沒有「存貨口設備 ID → 正在存入的品項」清單。 | 依工單記停點，`savingItems` 維持空清單。交付時說明缺欄位。 |
| V1 源頭代號 | 完整連線以 `Connection.id` 查 `edgeFlows`，以 `pipelineId` 對應畫布管線。只接出料埠的懸空管線不產生拓撲邊。 | 兩端接好且有 `itemId` 就交代號，速率為 0 也交。只接出料埠、另一端懸空時整條無圖。Toby 傳到 `LayoutView`，MBD 負責接進 `GridCanvas` 和繪製。 |

- V2 程式證據見 [正式頁取值](../../../../src/app/layouts/MainLayout.vue#L80)、[卡片轉接](../../../../src/app/layouts/toMachineCardProps.ts#L73)、[配方組裝](../../../../src/app/layouts/toMachineCardFormulas.ts#L47)、[置頂邏輯](../../../../src/app/MachineCard/Index.vue#L44)。
- 錯誤辨識案例中的碳塊配方 ID 為 `refinery_p_81e181b9f1_0`、`refinery_p_81e181b9f1_1`、`refinery_p_81e181b9f1_2`，分別對應蕎花、砂葉、芽針。見 [配方資料](../../../../src/data/products.ts#L362) 與 [引擎標籤格式](../../../../src/composables/useFlowEngine.ts#L1333)。
- V3 與 V1 程式證據見 [交付量彙總](../../../../src/composables/useFlowEngine.ts#L1382)、[存貨口空清單](../../../../src/app/layouts/toMachineCardProps.ts#L68)、[正式拓撲](../../../../src/utils/layout/toTopology.ts#L91) 與 [EdgeFlow 契約](../../../../src/types/flow.ts#L216)。
