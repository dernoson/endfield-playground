# PLAN：E／Q 畫線的 R 轉折點、從既有線端點延伸與接合

分支：`dev/cake1207`（接續 [PLAN_dragRotateBeltPipeSelection.md](PLAN_dragRotateBeltPipeSelection.md) 第 2 步）｜工單：無（使用者 2026-12-07 指示；W1207 週總表尚未發出，發出後再對檔案歸屬）

## 1. 範疇判定

| 層 | 檔案 | 變更 |
|----|------|------|
| L1 | `src/store/layoutStore.ts`、`src/types/layout.ts` | 新增 `extendPipeline`：延伸一條管線，可選擇同時接上另一條的端點，一次歷史 |
| L1 | `src/utils/layout/`（新純函式或併入 `pipelineSplit.ts`） | 端點接合幾何：把畫出的路徑接到管線頭或尾、可再接另一條，壓縮成轉角點 |
| L2 | `src/editor/layout/LayoutView.vue` | 畫線中 R 改為轉折點；按在自由端點起拖改為延伸；放開在另一條自由端點時接合 |
| 測試 | `src/__tests__/` | 接合純函式、`extendPipeline` |

**不動：** L3 元件。（原列的 `GridCanvas.vue` 與「一般模式從埠拉線的 R 維持翻轉」已由 §7 追加改掉）

## 2. 既有介面盤點

- 畫線草稿 `lineDraft`：只有起點、`firstAxis`、游標；`drawCandidate` 用 `singleBendPath` 產生單轉角路徑。R 目前翻 `bendFlipped`
- 管線方向：waypoints 首格為上游、末格為下游；`resolveConnections` 以首格對輸出埠、末格對輸入埠
- 自由端：端點格沒有對上同媒質埠外側錨點（`resolveConnections` 的 `from`／`to` 為 null）
- L1 沒有改管線 waypoints 的 action；刪再加會變兩筆歷史，L2 不得自組 macro（§5）
- 自交路徑：`getPipelineOccupiedCells` 註明自交會被重疊偵測視為自身衝突，折返的轉折會被拒（顯示紅色），不另處理
- 拆段時已有 `compressCells`（`pipelineSplit.ts` 內部函式）可把逐格路徑壓成轉角點

## 3. 設計

### 第 1 步：畫線中按 R 在游標格建立轉折點

- `lineDraft` 新增 `fixed: Position[]`（已固定的路徑，含起點）與本段起點的螢幕座標
- 拖曳中按 R：
  - 以目前這段（上一個固定點 → 游標格，依本段 `firstAxis` 的單轉角）接到 `fixed` 後面，游標格成為新的固定點
  - 本段 `firstAxis` 歸 null，下一段依離開新固定點時位移較大的軸決定
  - 游標格與上一個固定點同格時不動作
- 候選路徑＝`fixed` ＋ 目前這段；預覽、預檢、提交流程不變（`canConnect`、`assessInvolving`、`addPipeline`）
- 畫線模式移除 `bendFlipped`；一般模式從埠拉線照舊翻轉（後由 §7 取代：從埠拉線也改用轉折點，`bendFlipped` 整個移除）
- 模式提示改為「R 加轉折點」
- 拖曳中不提供撤銷單一轉折點（使用者決定）；放棄用 Esc，提交後用 Ctrl+Z

### 第 2 步：從既有線的自由端點延伸

- 畫線模式按下時，若該格是同媒質管線的**自由端點**（首格或末格且沒接埠），本次為延伸：
  - 按在末格：畫出的路徑接在尾端，方向不變
  - 按在首格：畫出的路徑反轉後接在頭端（新段是上游，物料流向原線）
  - 單格管線首末同格時當作末格
  - 端點接著埠時不算自由端，照一般畫線處理（會因重疊被拒）
- 起點吸附輸出埠的優先順序：輸出埠熱區 > 自由端點 > 一般格
- 預檢：用接合後的整條管線（沿用原 id）做 `canConnect`＋`assessInvolving`，排除原管線本身
- 提交：`layoutStore.extendPipeline`

### 第 3 步：放開在另一條自由端點時接合成一條

- 放開格是另一條同媒質管線的自由端點時接合，方向必須一致：
  - 自 A 尾延伸、放在 B 頭：A ＋ 新段 ＋ B
  - 自 A 頭延伸、放在 B 尾：B ＋ 反轉新段 ＋ A
  - 一般畫線（不是從端點起）放在 B 頭：新段 ＋ B（等於從 B 頭延伸）
  - 方向相衝（尾接尾、頭接頭、一般畫線放在 B 尾）：拒絕並提示「兩條線方向相反，無法接合」
  - 放在自己另一端（成環）：拒絕
- 接合後沿用延伸起點那條的 id（一般畫線接 B 時沿用 B 的 id），另一條刪除；同一筆歷史

### L1 action 草案

```ts
extendPipeline({
    id: string;                     /** 被延伸的管線 */
    at: 'start' | 'end';            /** 從哪一端延伸 */
    path: Position[];               /** 從該端點格往外畫的路徑（首點＝端點格） */
    mergeWith?: { id: string; at: 'start' | 'end' }; /** 新段另一端接上的管線端點 */
}): PlacementResult
```

- 幾何交給純函式：反轉、去掉接點重複格、壓縮轉角點
- 驗證：id 找不到或不唯一、`path` 首點不是該端點格、端點不是自由端、媒質不同、方向相衝、`mergeWith` 是自己 → `invalid`；接合後的整條再過 `pipelineWaypointsValid`、`canConnect`、`assessInvolving`
- 一次歷史，undo 還原兩條原線
- 合併前告知 dernoson（同 `transformDevices`／`removeLayoutSelection`）

## 4. 明確排除

- 從管線中段拉出分支（遊戲需分流器）
- 拖曳中撤銷轉折點
- ~~一般模式從埠拉線的轉折點~~（§7 已納入）
- 從輸入埠往上游反向拉線
- 自動尋路繞開障礙

## 5. 驗證

- 每步四項驗證；Edge 實測：
  - 第 1 步：多個轉折、折返被拒、Esc 取消、Ctrl+Z
  - 第 2 步：從尾延伸、從頭延伸（方向正確）、端點接埠時不延伸、Ctrl+Z 還原原長度
  - 第 3 步：尾接頭成一條、方向相衝被拒、Ctrl+Z 還原兩條
- 對稿：轉折與延伸在稿上沒有對應 frame；若需提示文字樣式，請使用者去 Discord 問 paper

## 6. 使用者決策（2026-12-07）

1. ~~R 轉折點只在 E／Q 畫線模式；一般模式從埠拉線維持翻轉轉角~~（12-07 稍後改為從埠拉線也與畫線相同，見 §7）
2. 拖曳中不提供撤銷轉折點
3. 改管線 waypoints 的 L1 action 由 harry 補，PR 告知 dernoson
4. 延伸時放在另一條同媒質自由端點上：接合成一條

## 7. 追加（2026-12-07，使用者指示，取代決策 1）

- **從設備埠拉線改與 E／Q 畫線完全相同：** 一般模式按在埠熱區（設備外那半格，或設備內那半格往外拖）時，以該埠媒質開始同一套畫線草稿（`startLineDraft`）。預覽、R 轉折點、放開在空白成自由端、吸附輸入埠、放在自由線的頭併入都一樣
- 舊的從埠拉線分支（`connectionDraft`、`connectionCandidate`、R 翻轉、穿過端點設備時改走兩設備間空隙）移除；L1 `connectionWaypoints.ts` 仍供 dev 頁使用，不動
- 拖曳預覽改為對應媒質的半透明圖塊（50%，FIGMA_MAPPING 無對應值，待 paper 確認）；GridCanvas `connectionPreview` 拿掉 `points` 與虛線

## 8. 既有程式碼盤點（2026-12-07，使用者詢問是否重造輪子）

- **轉折點：** L1 沒有拖曳中加轉折點的程式；轉折點是手勢狀態（`lineDraft.fixed`＋目前這段），留在 L2，L1 只收到最後的 waypoints
- **延伸與接合：** 加 `extendPipeline` 前，store 沒有任何改既有管線 waypoints 的 action，`joinPipelinePath` 也沒有前例
- **重疊之一：** LayoutView 的 `singleBendPath`（12-06 為 E／Q 寫）與 L1 `buildConnectionWaypoints`（`connectionWaypoints.ts`）是同一段 L 形邏輯，約 10 行。L1 版依埠所在邊選先走的軸，沒有任意指定軸的參數，畫線需要依拖曳方向決定，故保留
- **重疊之二：** `compressCells`（`pipelineSplit.ts`）與 `buildPipelinePolyline` 的 `corners`（`pipelinePolyline.ts`）都在找轉角點；前者吃逐格清單，接合時本來就要逐格做自交檢查與去掉接點重複格，故保留
- **決定（使用者同意）：** 兩處都不改。若之後要共用，乾淨做法是 `buildConnectionWaypoints` 加可選的先走軸參數、刪掉 `singleBendPath`（屬 L1 變更，要告知 dernoson）
