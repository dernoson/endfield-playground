# PR Description 草稿：W1207-H1 認領的畫布功能＋頂欄格線開關（`dev/cake1207`）

以下內容可直接複製進 GitHub PR 描述欄。

---

## Summary

分支 `dev/cake1207` → `master`。自 `dev/cake1130_integration`（`7da8ae1`，#102）切出；#102 已合入 master，並已 merge master（#107），diff 只含本分支。對應工單 [W1207-H1](../work_dispatch/harry/1207/W1207-H1_nav_grid_and_icons.md)：

1. **認領的畫布功能**（範圍同 #107 回覆，見下方「認領功能」）
2. **接口整理**：逐項列出復用的既有接口與新接口的理由（見「接口盤點」），並把延伸預檢抽成 L1 共用、設備 id 檢查共用
3. **頂欄格線開關**（見「頂欄」）
4. **樣式：停在等稿**（第 3 項四點都未做，見「頂欄」）

### 認領功能

- **埠點擊範圍：** 由埠圓點 4px 改為以埠為中心、邊長一格的正方形（一半在設備外、一半在設備內）。按在設備內那半格時，依按住後的動作決定：
    - 不動放開：選取設備
    - 移動方向朝埠的外側：從該埠拉線
    - 其他方向：拖動設備
- **工具列拿取時按 R 旋轉：** 預覽隨之旋轉（佔格框用旋轉後寬高），落子套用該旋轉。換拿、放下或解除時歸 0；游標格仍是設備左上角
- **E／Q 畫線模式：** E 為傳送帶、Q 為管道（可在快捷鍵設定改鍵）。
    - **進出：** 同鍵再按、或按 Esc 離開，按另一鍵切換；進入時解除工具列拿取，拿取機器時離開
    - **畫線：** 左鍵從任一格拖到另一格，畫正交折線；每段先走該段拖曳起始方向的軸
    - **轉折點：** 拖曳中按 R，在游標所在格固定一個轉折點，之後從該格繼續畫，一次拖曳可有多個轉折。折返蓋到自己畫過的格時判為重疊、不建立
    - **吸附：** 按在同媒質輸出埠熱區時起點吸附該埠，放在同媒質輸入埠熱區時終點吸附；其餘為自由端
    - **延伸：** 按在同媒質管線的自由端（首格或末格且沒接埠）起拖時延伸該線。從末格延伸時新段接在下游；從首格延伸時新段是上游（物料流向原線），終點改吸附輸出埠。起點優先序：輸出埠 > 自由端 > 一般格
    - **接合：** 放開在另一條同媒質管線的自由端時併成一條，方向須一致（尾接頭、頭接尾），沿用被延伸那條的 id。一般畫線放在另一條的頭等於從那條的頭延伸。方向相衝（尾接尾、頭接頭、一般畫線放在另一條的尾）與成環被拒，提示「兩條線方向相反，無法接合」
    - **提交：** 新線走 `addPipeline`，延伸與接合走新的 `extendPipeline`，皆一次歷史、可 Ctrl+Z（接合的 undo 還原兩條原線）；整條只有一格時不建立。畫面頂欄下方顯示模式提示
    - **預覽：** 拖曳中以對應媒質（傳送帶／管道）的圖塊、50% 不透明度顯示將建立的格，兩端接埠時畫成進出埠的彎道；不合法時每格鋪紅色（同拿取預覽的不可放色）。延伸與接合只畫新的格
- **從設備埠拉線（一般模式）與 E／Q 畫線行為相同：** 按在埠熱區後以該埠的媒質畫線，同樣有圖塊預覽、R 轉折點、放開在空白成為自由端（起點仍接在埠上）、放在輸入埠接上、放在自由線的頭併入。原本的 R 翻轉轉角與「穿過端點設備時改走兩設備間空隙」移除，路徑改由使用者用轉折點決定
- **管線選取與刪除：**
    - **選取：** 左鍵單擊管線選整條（命中順序：埠 → 設備 → 管線；同格有管道與傳送帶時選上層管道）；右鍵框選時，框內設備照舊，管線只選框到的格。選取格以藍色半透明方塊標示
    - **刪除：** Delete／Backspace 一次刪除被選設備與管線格，一次歷史；同一條管線剩下的段各自成為一條，斷開的端點照常顯示斷線警示

### 頂欄

- **取景框鈕改為格線開關：** 原本 `i-lucide-crop`、`aria-label`「重置視角」、呼叫 `viewport.reset()`；改為 `i-lucide-grid-3x3`、「顯示格線」，呼叫既有的 `canvasStore.toggleGrid()`，以 `aria-pressed` 反映狀態。`GridCanvas` 新增 `showGrid` prop，格線那一組 `v-if`；基地邊界虛線、設備與管線不受影響。按一下格線消失、再按出現，不再置中
- **重置視角改由快捷鍵：** 主畫面原本只有這顆鈕能重置視角，改為新增快捷鍵 `resetView`（預設 Home，可在快捷鍵設定改鍵），由 LayoutView 監聽並呼叫既有的 `reset`
- **圖示對照（設計稿 Main `2041:15` 頂欄截圖）：**

| 按鈕 | 原圖示 | 改為 | 理由 |
|------|--------|------|------|
| 取景框（稿內 `button frame`） | `i-lucide-crop` | `i-lucide-grid-3x3` | 稿上是無外框的井字，功能改為格線開關。專案全用 lucide，選有外框的 `grid-3x3`，與稿略有差異 |
| 設定 | `i-lucide-settings` | 不改 | 齒輪，與稿、功能一致 |
| 匯入／匯出 | `i-lucide-folder-down`／`folder-up` | 不改 | 資料夾加下／上箭頭，與稿一致 |
| 區域 | `i-lucide-layout-panel-left` | 不改 | 稿為 L 形方塊，相近 |
| 復原／重做 | `i-lucide-undo-2`／`redo-2` | 不改 | 一致 |
| 縮放 | `i-lucide-zoom-in` | 不改 | 一致 |

- **樣式（工單第 3 項）停在等稿：** 標題 `font-light`、地區與復原間的 `w-px` 白線、按鈕陰影、地區按鈕 `rounded-none` 四點都未改，等 paper 的稿（W1207-P1）

## 接口盤點（W1207-H1 第 1 項）

| 功能 | 走的接口 | 新接口與理由 |
|------|----------|--------------|
| 新畫的線（E／Q、從埠拉線） | 既有 `addPipeline`；預檢沿用 `canConnect`＋`assessInvolving` | 無 |
| 延伸、接合 | 新 `extendPipeline` | 既有接口沒有改管線 waypoints 的 action；用 `removePipeline`＋`addPipeline` 會變兩到三筆歷史，L2 又不得自組 macro（§5）。判定抽成 L1 純函式 `planPipelineExtension`（比照 `canPlaceDevice`），`extendPipeline` 與 L2 預覽共用同一套；內部沿用 `canConnect`、`assessInvolving`、`pipelineWaypointsValid` |
| 刪除設備＋管線格 | 只有設備時沿用既有 `removeDevice`／`removeDevices`；有管線格時用新 `removeLayoutSelection` | `removePipeline` 只能刪整條、`removeDevices` 只收設備，扣部分格並拆段要一筆歷史，既有接口組不出來。設備 id 檢查與 `removeDevices` 共用 store 內部 helper |
| 逐格展開路徑 | `pipelineCellsInOrder` 包既有 `getPipelineOccupiedCells` | 無新幾何 |
| 旋轉預覽、落子 | 既有 `addDevice`（帶 rotation）、`resolveDisplayGrid` | 無 |
| 埠熱區 | 既有 `hitTestPortAt` 加選項 `hitShape` | 預設 circle，既有呼叫不變 |
| 歷史 | 全部經 L1 action；L2 只用 `undo`／`redo` | 無 |
| 格線開關 | 既有 `canvasStore.showGrid`／`toggleGrid` | 無 |
| 重置視角鍵 | 既有 `useGridViewport().reset`、`onComboTriggered` | `keybindingStore` 新增一筆動作 |

刻意保留的重疊見「範圍外／待決定」第一點。

## 變更檔案

| 層 | 檔案 | 變更 |
|----|------|------|
| L1 | `src/utils/layout/portHitTest.ts` | `hitTestPortAt` 新增選項 `hitShape: 'circle' \| 'square'`（預設 circle，既有呼叫不變） |
| L1 | `src/store/keybindingStore.ts` | 新增 `drawBelt`（E）、`drawPipe`（Q），類別 canvas |
| L1 | `src/utils/layout/pipelineSplit.ts`（新） | `splitPipelineCells`：管線扣掉指定格後剩下的連續段；`pipelineCellsInOrder` |
| L1 | `src/store/layoutStore.ts`、`src/types/layout.ts` | 新增 `removeLayoutSelection({ deviceIds, pipelineCells })` 與型別 `PipelineCellRef`／`LayoutSelectionRemoval`；新增 `extendPipeline({ id, at, path, mergeWith? })` 與型別 `PipelineEnd`／`PipelineExtension` |
| L1 | `src/utils/layout/pipelineJoin.ts`（新） | `joinPipelinePath`：從頭或尾延伸、可再接另一條的端點，回傳壓縮後的 waypoints；方向相衝或自交回 null。`planPipelineExtension`：延伸預檢（自由端、`canConnect`、`assessInvolving`），store 與 L2 共用。`pipelineSplit.ts` 的 `compressCells` 改為 export 共用 |
| L1 | `src/store/keybindingStore.ts` | 新增 `resetView`（Home），類別 canvas |
| L3 | `src/components/AppHeader/Index.vue` | 新增 `showGrid` prop；emit `reset-view` 改為 `toggle-grid`；圖示改 `i-lucide-grid-3x3` |
| L2 | `src/editor/navbar/Navbar.vue` | 傳 `showGrid`、`toggle-grid` 接 `canvasStore.toggleGrid()` |
| L2 | `src/editor/layout/LayoutView.vue` | 方形埠熱區與設備內半格判定、拿取旋轉、畫線模式（R 轉折點、自由端延伸與接合）、從埠拉線併入同一套畫線（移除舊拉線分支）、管線選取與刪除；傳 `showGrid`、監聽 `resetView` |
| L2 | `src/editor/layout/GridCanvas.vue` | 拿取預覽帶 `rotation`；新增 `showGrid`、`modeHint`、`selectedPipelineCells`；`connectionPreview` 改為 `{ invalid, pipeline }`，以 `PipelineShape` 50% 不透明度畫圖塊（拿掉 `points` 與虛線） |
| 文件 | `docs/harry/PLAN_dragRotateBeltPipeSelection.md`（新）、`docs/harry/PLAN_drawBendExtend.md`（新）、本檔 | 計畫 |
| 文件 | `docs/harry/FIGMA_MAPPING.md` | §3 補上管線拖曳預覽、管線格選取（稿內沒有，暫定值）；§5 待決事項第 7 項 |

測試：`portHitTest.test.ts`（方形熱區 3 項）、`keybindingStore.test.ts`（E／Q、Home 預設、預設鍵位不衝突）、`pipelineSplit.test.ts`（新）、`layoutStore.batch.test.ts`（`removeLayoutSelection` 7 項、`extendPipeline` 6 項）、`pipelineJoin.test.ts`（新，`joinPipelinePath` 16 項、`planPipelineExtension` 6 項）。

## 改到其他人的檔案（請各位 review）

| 誰 | 檔案 | 改了什麼 |
|----|------|----------|
| dernoson（L1） | `portHitTest.ts` | 新增 `hitShape` 選項；square 以 `max(|dx|, |dy|) ≤ 半徑` 判定，多埠同時命中仍取歐氏距離最近者 |
| dernoson（L1） | `layoutStore.ts`、`types/layout.ts`、`pipelineSplit.ts`（新） | 新增 `removeLayoutSelection`。每條管線扣掉被選的格，剩下的連續段第一段沿用原 id、其餘給新 id（寫入前產生，redo 一致）；任一 id 或格不合法時整批不刪、回 invalid；兩者皆空時 no-op。L2 不自組 mutation，故補此 action |
| dernoson（L1） | `layoutStore.ts`、`types/layout.ts`、`pipelineJoin.ts`（新）、`pipelineSplit.ts` | 判定在純函式 `planPipelineExtension`（L2 預覽也呼叫），store 只負責寫入與歷史。新增 `extendPipeline`：從管線自由端延伸，可同時接上另一條的自由端，一次歷史。接合後沿用被延伸的 id、被併入的刪除。id 不合法、接自己、媒質不同、端點接著埠、方向相衝、自交、違反 `canConnect` 回 invalid；重疊回 overlap。改 waypoints 原本沒有 L1 action，刪再加會變兩筆歷史，故補此 action。`compressCells` 改為 export |
| dernoson（L1） | `keybindingStore.ts` | 新增三個動作（E、Q、Home），設定介面自動列出 |
| dernoson（L1） | `layoutStore.ts` | `removeDevices` 的 id 檢查抽成內部 helper `findInvalidDeviceIds`，與 `removeLayoutSelection` 共用；行為不變 |
| MBD | `GridCanvas.vue` | `showGrid`（格線那一組，週總表鎖給 harry）；`placementPreview.rotation`；`modeHint`（中性底色，頂欄下方置中）；`selectedPipelineCells`（沿用框選色 `#1CAEFD`／`#1BADFC`，35% 底）；`connectionPreview` 改為 `{ invalid, pipeline }`（拖曳預覽改畫半透明圖塊，拿掉 `points` 與虛線；`PipelineShape` 本身未改） |

## 風險

1. **設備內的埠熱區：** 1×1 設備四邊的熱區會蓋滿整台，在設備上按下後要靠移動方向判斷拉線或拖設備；朝外側斜拖時可能和預期不同
2. **Esc 攔截：** 畫線模式中，Esc 以 window 捕獲階段攔下並停止傳遞（`useShortcuts` 的 `openSettings` 先註冊，冒泡階段搶不到）。只在畫線模式且設定面板未開時攔截
3. **管線 id 變動：** 刪除管線中段後，後段是新 id；接合後被併入的那條 id 消失。有依管線 id 記錄狀態的地方（目前沒有）要注意
4. **從埠拉線的行為改變：** 放開在空白不再取消，而是建立一條起點接埠、終點自由的線；不想建立時按 Esc 或 Ctrl+Z。原本會自動走兩設備間空隙的情況，現在要用 R 自己加轉折點
5. **重置視角換位置：** 頂欄不再有重置視角鈕，改按 Home。不知道快捷鍵的人可能找不到；設定面板會列出
6. **畫線的拒絕原因看不到：** 方向相衝、重疊等原因寫在既有的錯誤回饋區，被頂欄蓋住（見下方已知問題）；拖曳中只看得到預覽變紅

## 範圍外／待決定

- **與既有 L1 的重疊（刻意保留）：** LayoutView 的 `singleBendPath` 與 `buildConnectionWaypoints` 是同一段 L 形邏輯（約 10 行），但 L1 版依埠所在邊選軸、無法指定任意軸；`compressCells` 與 `buildPipelinePolyline` 的轉角都在找轉角點，但接合需要逐格清單。若要共用，可在 `buildConnectionWaypoints` 加可選的先走軸參數，請 dernoson 決定

- 移動或旋轉選取的管線格（本輪只做刪除）；管線選取不進 store
- 畫線不繞障礙物（與既有拉線一致）
- 拖曳中撤銷單一轉折點、從管線中段拉出分支（遊戲需分流器）、從輸入埠往上游反向拉線（目前會被判方向錯誤）
- P 鍵（`toggleConnectTool`）在正式畫布沒有作用，未清理
- 管線選取、畫線模式提示、拖曳預覽的不透明度（目前 50%）在設計稿上沒有找到（FIGMA_MAPPING 無對應），目前自定；待 paper 確認

## 已知問題（未改）

- `GridCanvas` 的紅色錯誤回饋（`connectionFeedback`）在畫布左上 `top-3 left-3`，畫布鋪滿整個視窗，被頂欄標題蓋住，看不到拒絕原因。模式提示已另放頂欄下方，錯誤回饋的位置待決定

## 驗證

- `pnpm type-check`／`pnpm lint-check`／`pnpm format-check`／`pnpm test`：全過（67 個測試檔、1175 個測試）
- 接口整理後（2026-12-13）Edge 重測：格線鈕按一下 103 條格線全隱藏、`aria-pressed` false，再按恢復；滾輪放大後按 Home 縮放回 1 倍；E 畫線、從尾延伸、第二條線、延伸到旁邊格不接合、Ctrl+Z 後延伸到頭格接合成一條、折返預覽標紅且不寫入、Ctrl+Z 還原兩條；console 無錯誤
- Edge 在 `pnpm dev` 實測，console 無錯誤：
  - 埠熱區：設備外半格直接拉線、設備內半格往外拉線、往內拖動設備、點一下選取
  - 拿取旋轉：灌裝機 6×4 按 R 後預覽 4×6，落子 rotation 為 1，再拿取歸 0
  - 畫線：E／Q 進出與切換、Esc 離開且不開快捷鍵設定、自由線、吸附兩台分流器的埠（連線 A→B）、Q 模式接到傳送帶埠被拒、Ctrl+Z、拿取機器離開模式；
  - 轉折點：一次拖曳兩個轉折（`10,5 14,5 14,8 18,8`）、起點未移動時按 R 不動作、折返被判重疊、Ctrl+Z
  - 預覽圖塊：自由線兩個轉折、折返標紅、尾接頭只畫新格、從頭延伸箭頭流向原線、Q 管道素材、從埠拉線全程為圖塊
  - 從埠拉線：R 轉折後放在空白（起點接 A、終點自由）、直拉到 B 埠（A→B）、設備內半格往外拉、轉折兩次後放在自由線的頭併入（併入後起點接 A）、設備內往內拖仍是拖設備
  - 延伸與接合：從尾延伸、從頭延伸（新段在上游）、尾接頭併成一條且 Ctrl+Z 還原兩條、尾接尾被拒並提示、一般畫線（含轉折）放在另一條的頭併入、從頭延伸吸附分流器輸出埠（連線成立）、Q 模式按在傳送帶端點另建管道
  - 選取：單擊選整條、交疊處選管道、單擊空白或設備清除、框選逐格、Delete 拆段、Ctrl+Z 還原、框住設備＋管線一次刪除與一次復原

## 對應文件

| 文件 | 連結 |
|------|------|
| 工單 | [W1207-H1](../work_dispatch/harry/1207/W1207-H1_nav_grid_and_icons.md)、[WEEK_20261207](../work_dispatch/WEEK_20261207.md) |
| 計畫 | [PLAN_dragRotateBeltPipeSelection.md](./PLAN_dragRotateBeltPipeSelection.md)、[PLAN_drawBendExtend.md](./PLAN_drawBendExtend.md) |
| 前置 PR | #102（`dev/cake1130_integration`，已合入） |
| 設計稿對照 | [FIGMA_MAPPING.md](./FIGMA_MAPPING.md)（落子預覽 `2570:424`、框選 `2570:421`、頂欄 `button frame` `2167:195`） |
