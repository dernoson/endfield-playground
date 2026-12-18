# 步驟 02｜接入源頭物品代號

- **目標**　讓 `LayoutView` 收到每條適用管線的物品 ID。
- **預計修改**　`src/app/layouts/MainLayout.vue` 與 `src/editor/layout/LayoutView.vue`。
- **處理**　由 `MainLayout` 使用目前的 `layoutStore.connections`，以 `Connection.id` 查 `flowStore.edgeFlows` 的 `itemId`。以管線 ID 索引查到的物品 ID，透過 prop 交給 `LayoutView`。交接時以管線 ID 為鍵、原始物品 ID 為值，prop 名稱待與 MBD 對齊。
- **限制**　只處理兩端都有接點且目前流量結果提供物品 ID 的管線。速率為 0 時照樣交代號。只接出料埠、另一端懸空或查無物品 ID 時，該管線沒有對應項。沿用畫布既有畫線判定。
- **驗收**　多條管線各自取得對應的物品 ID。重算完成後，斷開或刪除管線時舊代號消失，換料後代號更新。檢查零速率仍可傳遞有值的物品 ID。
- **下一步**　[交接畫布與圖示](./W1214-T1_step_03_canvas_handoff.md)。
