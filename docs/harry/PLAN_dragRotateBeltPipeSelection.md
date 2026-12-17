# PLAN：拿取旋轉、E／Q 畫傳送帶與管道、傳送帶與管道選取、埠點擊範圍

分支：`dev/cake1207`（自 `dev/cake1130_integration` `7da8ae1` 切出）｜工單：無（使用者 2026-12-06 指示；W1207 週總表尚未發出，發出後再對檔案歸屬）

## 1. 範疇判定

| 層 | 檔案 | 變更 |
|----|------|------|
| L1 | `src/store/layoutStore.ts`、`src/types/layout.ts` | 新增批次刪除 action（設備＋管線逐格，一次歷史） |
| L1 | `src/store/keybindingStore.ts` | 新增 `drawBelt`（E）、`drawPipe`（Q）兩個動作 |
| L1 | 新純函式（`src/utils/layout/` 下） | 管線扣掉指定格後拆成剩餘連續段 |
| L1 | `src/utils/layout/portHitTest.ts` | `hitTestPortAt` 新增方形熱區選項 |
| L2 | `src/editor/layout/LayoutView.vue` | 拿取旋轉、畫線模式、管線選取與刪除 |
| L2 | `src/editor/layout/GridCanvas.vue` | 拿取預覽傳旋轉、選取格藍色遮罩 |
| 測試 | `src/__tests__/` | L1 action、拆段純函式、keybinding 預設值 |

**不動：** L3 元件（`DeviceShape`、`PipelineShape`）、`MainLayout.vue`、`editorStore`、`useShortcuts.ts`（P 鍵維持現狀）。

## 2. 既有介面盤點

- **拖曳中旋轉已存在：** 拖曳已放置設備時按 R 會繞按住的格旋轉，放開一起提交（`LayoutView.vue` `rotateDevice` 的 `drag` 分支）。本次要補的是**工具列拿取**：`placementPreview` 與 `handleCellClick` 目前固定 `rotation: 0`
- **拉線只能從埠開始：** `handlePointerDown` 命中輸出埠才進 `connection`，媒質取自起點埠；`buildConnectionWaypoints` 產生正交折線
- **L1 已允許自由線：** `canConnect` 規則 7：兩端都沒接埠時放行；接到埠的一端仍檢查方向、媒質、單埠單線。`addPipeline` 可直接用
- **P 鍵：** `toggleConnectTool` 切 `editorStore.activeTool = 'connect'`，正式畫布沒有讀這個值，按了沒反應（舊畫布遺留）
- **管線刪除：** 只有 `removePipeline(id)` 整條刪；沒有「刪掉部分格、其餘拆段」且一次歷史的 action（§5 禁止 L2 自組）
- **單格管線合法：** `pipelineWaypointsValid` 只要求 ≥2 點且軸對齊，兩點相同即一格
- **管線佔格：** `getPipelineOccupiedCells` 把轉角展開成逐格；belt 在 z=0、pipe 在 z=1，可上下交疊
- **埠點擊範圍：** `LayoutView` 的 `portAt` 呼叫 L1 `hitTestPortAt`，熱區是以埠圓點（設備邊心）為圓心的圓，半徑刻意壓到可見圓點的 4px（`PORT_DOT_RADIUS_PX`）。L1 預設半徑為 0.5 格，但只支援圓形

## 3. 設計

### 第 0 步：埠點擊範圍改為一整格方形（使用者 12-06 追加）

- 熱區為以埠圓點為中心、邊長 1 格的正方形（圓點上下左右各半格），一半在設備外、一半在設備內
- L1 `hitTestPortAt` 新增選項 `hitShape: 'circle' | 'square'`（預設 circle，既有呼叫不變）。square 時以 `max(|dx|, |dy|) ≤ 半徑` 判定；多埠同時命中仍取歐氏距離最近者
- `LayoutView.portAt` 改傳 `hitShape: 'square'`、半徑 0.5 格；hover 亮起、起拖、落點都用同一熱區
- 按下的位置在設備外：照舊，直接拉線
- 按下的位置在設備內（熱區內側那半格；1×1 設備四邊熱區會蓋滿整台），**先不決定**（使用者 12-06 選「按住後的動作決定」）：
  - 未移動就放開：選取該設備
  - 移動超過拖曳門檻（4px）的當下，移動方向朝埠所在邊的外側（法線分量為正且不小於沿邊分量）：從該埠拉線
  - 其他方向：拖動設備
  - 原本寫「當下游標已在設備外」：Edge 實測從熱區內側往外拖時，4px 門檻到達時游標多半仍在設備內，會變成拖設備，故改看移動方向
- 補 L1 單元測試

### 第 1 步：工具列拿取時按 R 旋轉

- `LayoutView` 新增本地 `placementRotation`（0–3）。R 的處理順序：拖曳中 → **拿取中轉預覽** → 群組 → 單選
- `placementPreview` 與 `handleCellClick` 改用 `placementRotation`；預覽 `canPlaceDevice` 一併帶旋轉
- 游標格仍是設備左上角（與單選旋轉「左上角不動」一致）
- 放下或解除拿取（`armedMachineId` 變空）時歸 0
- `GridCanvas` 的 `placementPreview` 多帶 `rotation`，傳給 `DeviceShape`，佔格框用旋轉後寬高

### 第 2 步：E／Q 畫傳送帶／管道

- `keybindingStore` 新增 `drawBelt`（E）、`drawPipe`（Q），類別 canvas，快捷鍵設定介面自動列出
- `LayoutView` 本地 `drawMedia: 'belt' | 'pipe' | null`：
  - 按 E／Q 進入，再按同鍵離開，按另一鍵切換
  - 進入時解除拿取；工具列拿取機器時離開
  - 平移工具或設定面板開啟時不動作
- 畫線模式下左鍵按任一格開始，拖到另一格放開提交：
  - 路徑為一個轉角的正交折線，先走**拖曳起始方向**的軸（超過門檻時位移較大的軸），之後轉角不再翻動
  - **拖曳中按旋轉鍵（R）翻轉轉角**：先橫後直 ↔ 先直後橫（使用者 12-06 追加）。**12-07 已改為在游標格加轉折點，見 [PLAN_drawBendExtend.md](PLAN_drawBendExtend.md)**
- **從埠拉線也能按 R 翻轉轉角**（使用者 12-06 追加；**12-07 從埠拉線已改為與 E／Q 畫線同一套，本段與空隙改道一併移除，見 [PLAN_drawBendExtend.md](PLAN_drawBendExtend.md) §7**）：
  - 現行 `buildConnectionWaypoints` 依起點埠方向決定先走哪一軸
  - 拖曳中按 R 改走另一種 L 形
  - 預檢與提交照舊走 `canConnect`／`assessInvolving`／`addPipeline`
  - 若翻轉後的路徑會穿過起點或終點設備本身，就沿用原路徑並提示
  - 起點若是同媒質的輸出埠錨點、終點若是同媒質的輸入埠錨點就接上，否則為自由端
  - 預覽沿用既有 `connectionPreview` 的線（含不能放的紅色）
  - 提交走 `addPipeline`（L1 自行驗證與建歷史）；起訖同格時不建立
- 模式中游標為十字；提示文字（「傳送帶模式：拖曳畫線，再按 E 結束」）放在現有畫布回饋區
- Esc 離開：只在模式中攔下該次 Esc，不讓它同時開設定。若與 `useShortcuts` 的 Esc 順序衝突就不做，只靠再按 E／Q 離開，PR 註明

### 第 3 步：傳送帶與管道選取、刪除

- **選取狀態**（`LayoutView` 本地，不建 store）：選取的管線格集合，鍵為「管線 id＋格座標」
- **左鍵單擊管線格：** 選整條。命中順序為埠 → 設備 → 管線，同格有 pipe 與 belt 時取上層 pipe。單擊時清掉設備選取，單擊設備或空白時清掉管線選取
- **右鍵框選：** 框內設備照舊（1 台單選、多台群組），另把框內的管線格逐格加入選取（只選框到的格）
- **顯示：** `GridCanvas` 新 prop `selectedPipelineCells`，每格畫藍色半透明方塊（同拖曳遮罩做法，不改 `PipelineShape`）
- **刪除（Delete／Backspace）：**
  - 有管線格被選時，呼叫新 L1 action，一次刪除被選設備與管線格、一次歷史
  - 只有設備時沿用現行 `removeDevice`／`removeDevices`
- **群組拖曳／旋轉：** 只動設備，管線不動（與現行一致）；框內的管線格維持選取

**新 L1 action（草案）：** `removeLayoutSelection({ deviceIds, pipelineCells })`

- `pipelineCells`：`{ pipelineId, x, y }[]`
- 每條管線扣掉被選的格，剩下的連續段各自成為一條管線：
  - 第一段沿用原 id，其餘給新 id
  - waypoints 壓成轉角點；單格段以兩個相同點表示
- 驗證：
  - 任一 id 找不到、不唯一，或格不在該管線上時整批不刪，回 `invalid`
  - 全部被選格都不存在時為 no-op、不進歷史
- 拆段幾何放純函式，另寫單元測試
- 合併前要告知 dernoson（同 `transformDevices`／`removeDevices` 的做法）

## 4. 明確排除

- 移動或旋轉選取的管線格（使用者選「本輪只做刪除」）
- 管線選取進 store、跨元件共用
- 改 `PipelineShape` 外觀
- P 鍵與 `editorStore.activeTool = 'connect'` 的清理
- 畫線時自動繞開障礙物（與既有拉線一致，不做尋路）

## 5. 驗證

- 每步跑四項驗證，並在 Edge 實測：
  - 第 0 步：埠周圍一整格都能起拖與落點、設備中央仍能拖設備
  - 第 1 步：拿取、R、放下後的旋轉與佔格
  - 第 2 步：E／Q 進出、畫自由線、接埠、媒質不符被拒、Ctrl+Z
  - 第 3 步：單擊整條、框選逐格、Delete 拆段、Ctrl+Z 還原、刪設備＋管線一次復原
- 對稿：落子預覽 `2570:424`、框選 `2570:421`；管線選取在稿上的樣子若查不到，請使用者去 Discord 問 paper

## 6. 使用者決策（2026-12-06）

1. 拖曳中旋轉＝工具列拿取的預覽按 R 旋轉；放下後歸 0
2. E／Q＝自由畫線模式；P 鍵維持現狀
3. 管線選取本輪只做刪除，另補 L1 批次 action
4. 選取格以 `GridCanvas` 藍色遮罩顯示，不改 `PipelineShape`
5. 埠熱區為一整格方形；設備內側那半格依按住後的動作決定（見第 0 步）
6. 畫線轉角先走拖曳起始方向
7. 刪除管線中段後剩下的段保留，斷開的端點照常顯示斷線警示
8. 同格傳送帶與管道交疊時，單擊選上層管道
