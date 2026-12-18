# 步驟 02｜接入源頭物品代號

- **目標**　讓 `LayoutView` 收到每條適用管線的物品 ID。
- **修改檔案**　[MainLayout.vue](../../../../src/app/layouts/MainLayout.vue) 與 [LayoutView.vue](../../../../src/editor/layout/LayoutView.vue)。
- **處理**　`MainLayout` 使用目前的 `layoutStore.connections`，以 `Connection.id` 查 `flowStore.edgeFlows` 的 `itemId`。結果經由 `pipelineSourceItemIds` prop 交給 `LayoutView`，鍵為管線 ID，值為原始物品 ID。
- **限制**　只處理兩端都有接點且目前流量結果提供物品 ID 的管線。速率為 0 時照樣交代號。只接出料埠、另一端懸空或查無物品 ID 時，該管線沒有對應項。沿用畫布既有畫線判定。
- **驗證結果**　編譯確認正式頁模板傳入 `LayoutView` 宣告的 prop。以測試資料執行 `MainLayout` 的實際 computed，已確認多條管線各自對應品項、零速率保留代號、懸空與缺少代號時省略。連線斷開、移除或引擎結果換料時，對應值隨資料更新。
- **下一步**　[交接畫布與圖示](./W1214-T1_step_03_canvas_handoff.md)。
