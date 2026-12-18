# 步驟 05｜品質與交付

- **修改前基準**　2026-12-18 執行配方映射、FlowEngine 拓撲、正式畫布接線與 flowStore 四個既有 Vitest 測試檔，合計 46 個測試全數通過。這次只新增文件。
- **實作完成後**　檢查 diff 與正式頁驗收結果。依守則執行 `pnpm type-check`、`pnpm lint-check`、`pnpm format-check`、`pnpm test`，記錄各項結果。
- **交付摘要**　寫明 V1 代號來自 `edgeFlows`，Toby 接至 `LayoutView`，MBD 的畫布接線與圖示進度另列。V2 列出漏傳點與配方撞名，V3 列出缺少逐台存入品項清單。
- **完成條件**　接線範圍符合使用者決策，驗收記錄能對應到各工單條件及停點。
