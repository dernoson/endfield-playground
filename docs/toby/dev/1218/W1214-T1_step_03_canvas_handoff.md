# 步驟 03｜交接畫布與圖示

- **目標**　把 `LayoutView` 已收到的管線物品 ID 交給 MBD，讓圖示只出現在源頭接點。
- **交接範圍**　Toby 負責到 `LayoutView` 的資料。MBD 負責往 `GridCanvas.vue` 傳遞、宣告並消費 prop，以及實際繪製位置。
- **資料契約**　`LayoutView` 的 `pipelineSourceItemIds` 為可選的 `ReadonlyMap<string, string>`。用管線 ID 查原始物品 ID，例如 `藍鐵瓶-清水`。使用 `props.pipelineSourceItemIds?.get(pipeline.id)` 取得代號。缺少對應項時維持原畫面。
- **限制**　`GridCanvas` 依傳入的管線 ID 與物品 ID 呈現，沿用既有接點與畫線位置。無代號時保持原有畫面。
- **驗收**　有代號時，圖示只出現在連到出料埠的源頭接點。MBD 的圖示完成後，才可驗收整個 V1。
- **下一步**　[正式頁驗收](./W1214-T1_step_04_verification.md)。
