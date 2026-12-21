# 供電範圍判定純函式（powerRange）實作記錄

| 項目 | 內容 |
|------|------|
| 工單代號 | [W1207-Z1](../work_dispatch/azure9572/1207/W1207-Z1_power_range.md)、[W1214-Z1](../work_dispatch/azure9572/1214/W1214-Z1_power_range.md) |
| 對應規格 | [spec/10_power_calculation.md](../../spec/10_power_calculation.md) §2.2 |
| 主責人員 | azure9572 |
| 交付檔案 | `src/utils/layout/powerRange.ts`<br>`src/__tests__/utils/layout/powerRange.test.ts`<br>`docs/azure9572/PowerRange_do.md` |

---

## 1. 背景與目標

依 2026-12-06 會議與 12/08、12/14 派工裁決，「供電／缺電的範圍運算」**不進 POC**，正式頁（`LayoutView.vue` 的 `unpoweredDeviceIds`）維持「全場總供電小於總耗電」的全場比較，不替換為逐台範圍判定。

同時盤點現行資料層（`src/types/machine.ts`、`src/data/machines.ts` 及上游 `docs/aaaaa/data/machines.json`）：
- `power_pole`（供電樁）與 `xi_rang_power_pole`（息壤供電樁）目前僅定義 `width: 2, height: 2, power: 0`。
- **資料層沒有任何供電距離／範圍欄位**。

因此本任務定位為 **≤2h 獨立加分純函式切片**：
1. 在 `src/utils/layout/powerRange.ts` 實作純幾何判定函式 `devicesInPowerRange`，輸入設備佔格、供電樁佔格與**由呼叫端傳入的半徑**，輸出落在供電範圍內的設備 `id` 清單。
2. **不匯入** Vue、Pinia、`src/data`，亦**不自行定義任何官方預設半徑**。
3. 提供 15 組單元測試（涵蓋範圍內、範圍外、場上無供電樁、部分重疊、旋轉、多電樁聯集、邊界與非法半徑防呆），測試中明確標註半徑僅為測試用假設值。

---

## 2. 參考檔案與系統架構

| 檔案路徑 | 作用與參考內容 |
|----------|----------------|
| `docs/work_dispatch/azure9572/1207/W1207-Z1_power_range.md` | 原始工單規範：純函式邊界、半徑由呼叫端傳入、DoD 限制（diff 無 `.vue`）。 |
| `docs/work_dispatch/azure9572/1214/W1214-Z1_power_range.md` | 延續工單規範：再次確認不寫死正式半徑、不接正式頁、不做流程視角。 |
| `spec/10_power_calculation.md` | §2.2 供電範圍規則：方形供電範圍、多供電樁取聯集、設備**任一格**落在聯集內即算供電成功（部分重疊即算覆蓋）。 |
| `src/types/footprint.ts` | 幾何層純資料介面 `DeviceFootprint`（讓幾何純函式不依賴 `src/data` 機器定義表）。 |
| `src/types/euclideanSpace.ts` | 三維格子座標 `Position { x, y, z }`。 |
| `src/types/editor.ts` | 旋轉步數 `Rotation = 0 \| 1 \| 2 \| 3`（順時針 90° 為單位）。 |
| `src/utils/layout/deviceOccupancy.ts` | 既有佔格展開純函式 `getDeviceOccupiedCells`，負責處理旋轉 90°／270° 時的寬高對調與格點展開。 |
| `src/utils/layout/overlapDetection.ts` | 同目錄幾何層純函式設計參考（輸入 `DeviceFootprint[]`、支援負數藍圖座標、JSDoc 風格）。 |
| `src/utils/layout/toFootprint.ts` | 上層轉換器參考（未來若呼叫端需將 `PlacedDevice` 轉為 `DeviceFootprint` 時可直接銜接）。 |

---

## 3. 使用的資料結構

### 3.1 設備／供電樁佔格描述（`DeviceFootprint`）

沿用 `src/types/footprint.ts` 既有定義，不另創重複型別：

```typescript
interface DeviceFootprint {
    id: string;          // 設備實例 uid（回傳清單以此識別）
    position: Position;  // 佔格左上角格座標 { x, y, z }
    rotation: Rotation;  // 旋轉次數 0 | 1 | 2 | 3（1 與 3 時平面寬高對調）
    size: Position;      // 未旋轉時的佔格尺寸 { x: 寬, y: 高, z: 佔用深度 d }
}
```

### 3.2 供電樁平面覆蓋包圍盒（內部衍生結構 `PowerCoverageBox`）

在函式內部將每座有效供電樁的平面佔格向外擴張 `radius` 格後，表示為軸對齊包圍盒（Axis-Aligned Bounding Box, AABB）：

```typescript
interface PowerCoverageBox {
    minX: number; // 覆蓋區最小 X 格座標（含）
    maxX: number; // 覆蓋區最大 X 格座標（含）
    minY: number; // 覆蓋區最小 Y 格座標（含）
    maxY: number; // 覆蓋區最大 Y 格座標（含）
}
```

### 3.3 函式介面簽名

```typescript
export function devicesInPowerRange(
    devices: readonly DeviceFootprint[],
    poles: readonly DeviceFootprint[],
    radius: number,
): string[];
```

- `devices`：待判定的設備佔格清單。
- `poles`：場上供電樁的佔格清單。
- `radius`：自供電樁佔格邊緣向外四方擴張的格數（必填，無預設值）。
- 回傳值：落在任一供電樁覆蓋範圍內的設備 `id` 陣列（維持 `devices` 輸入順序，不重複）。

---

## 4. 演算法與判定邏輯

### 4.1 方形供電範圍與包圍盒等價推導

依據 `spec/10_power_calculation.md` §2.2，供電樁具有方形供電範圍，且多座供電樁取覆蓋範圍的**聯集**。

設單座供電樁在 XY 平面上佔用的連續矩形格點為 $[x_{\min}, x_{\max}] \times [y_{\min}, y_{\max}]$：
- 對供電樁內任一佔格 $(p_x, p_y)$ 向外四方（含斜角）擴張 $r = \text{radius}$ 格，即 Chebyshev 距離（棋盤距離）：
  $$\max(|x - p_x|, |y - p_y|) \le r$$
- 由於供電樁本身為實心矩形佔格，對樁內所有格點 $(p_x, p_y)$ 的 Chebyshev 鄰域取聯集，在數學上完全等價於單一閉區間矩形包圍盒：
  $$[x_{\min} - r,\; x_{\max} + r] \times [y_{\min} - r,\; y_{\max} + r]$$
  > **驗算範例**：以 $2 \times 2$ 供電樁置於 $(10, 10)$ 為例，其自身佔格為 $[10, 11] \times [10, 11]$；若呼叫端傳入測試半徑 $r = 3$，包圍盒即為 $[7, 14] \times [7, 14]$（共 $8 \times 8$ 格方形，電樁本體居中、四邊各外推 3 格）。

**為何採用包圍盒比對而非展開稀疏格點表（Set）？**
- 若將每座供電樁的覆蓋範圍逐格展開寫入 `Set<string>`，每座電樁需寫入 $(w + 2r)(h + 2r)$ 個字串 key，時間與空間皆為 $O(P \cdot r^2)$；當呼叫端傳入較大半徑時會產生大量字串配置。
- 改存 `PowerCoverageBox` 後，每座供電樁僅需 4 個數值（空間 $O(P)$，與 $r$ 完全無關），同時天然支援負數座標與任意非負半徑。

### 4.2 執行步驟

1. **前置邊界防呆**：
   - 若 `devices.length === 0`、`poles.length === 0`、`!Number.isFinite(radius)` 或 `radius < 0`，直接回傳 `[]`。
2. **建立供電樁覆蓋包圍盒清單**：
   - 逐一對 `poles` 呼叫 `getDeviceOccupiedCells(pole)` 展開佔格。
   - 若該電樁無有效佔格（例如尺寸 $\le 0$），略過不計；否則取所有佔格的 `minX, maxX, minY, maxY`，並向外擴張 `radius` 建立 `PowerCoverageBox`。
   - 若有效包圍盒數量為 0，提前回傳 `[]`。
3. **逐台設備交集判定（部分重疊即命中）**：
   - 以 `seenIds: Set<string>` 記錄已命中的 `device.id`，防止重複輸入時重複輸出。
   - 對每台 `device` 呼叫 `getDeviceOccupiedCells(device)` 取得旋轉後的實際佔格。
   - 使用 `.some()` 檢查是否存在**任一佔格** `(cell.x, cell.y)` 落在**任一包圍盒** `box` 內（`cell.x >= box.minX && cell.x <= box.maxX && cell.y >= box.minY && cell.y <= box.maxY`）；一旦命中立即短路（short-circuit），將 `device.id` 推入結果陣列。
4. **回傳結果**：
   - 回傳 `poweredIds`，順序與 `devices` 輸入順序一致。

### 4.3 複雜度分析

設待測設備數為 $D$、單台設備平均佔格數為 $C_d$，供電樁數為 $P$、單座供電樁平均佔格數為 $C_p$：
- **時間複雜度**：$O(P \cdot C_p + D \cdot C_d \cdot P)$，與半徑 `radius` 的數值大小無關（$O(1)$ 相對於 `radius`）。
- **空間複雜度**：$O(P + D)$（僅儲存 $P$ 個包圍盒與最多 $D$ 個輸出 ID）。

### 4.4 邏輯流程圖

```mermaid
flowchart TD
    Start(["開始: devicesInPowerRange(devices, poles, radius)"]) --> Guard{"devices 為空 或 poles 為空<br>或 radius 非有限數 或 radius < 0?"}
    Guard -- "是" --> ReturnEmpty(["回傳空陣列 []"])
    Guard -- "否" --> BuildBoxes["走訪 poles：以 getDeviceOccupiedCells 展開佔格<br>建立外擴 radius 格的 PowerCoverageBox 清單"]
    BuildBoxes --> HasBoxes{"coverageBoxes 是否為空?"}
    HasBoxes -- "是" --> ReturnEmpty
    HasBoxes -- "否" --> LoopDevices["依序走訪 devices 中的每個 device"]
    LoopDevices --> CheckSeen{"seenIds 已包含 device.id?"}
    CheckSeen -- "是 (略過重複 ID)" --> NextDevice["下一台 device"]
    CheckSeen -- "否" --> ExpandDevice["呼叫 getDeviceOccupiedCells(device)<br>取得考慮旋轉後的實際佔格"]
    ExpandDevice --> CheckOverlap{"是否存在任一佔格 (x, y)<br>落入任一 PowerCoverageBox 閉區間?"}
    CheckOverlap -- "是 (完全在內或部分重疊)" --> RecordId["seenIds.add(device.id)<br>poweredIds.push(device.id)"]
    CheckOverlap -- "否 (完全在供電範圍外)" --> NextDevice
    RecordId --> NextDevice
    NextDevice --> MoreDevices{"還有未檢查的 device?"}
    MoreDevices -- "是" --> LoopDevices
    MoreDevices -- "否" --> ReturnIds(["回傳 poweredIds"])
```

---

## 5. 做的假設與邊界決策 (Assumptions & Decisions)

1. **半徑 `radius` 不設預設值，完全由呼叫端傳入**：
   經查 `src/data/machines.ts` 與 `docs/aaaaa/data/machines.json`，供電樁與息壤供電樁均無範圍欄位。依工單 W1207-Z1 §1.2 與 W1214-Z1 §0 規範，函式不提供預設半徑常數，避免誤立「非官方規格數字」。
2. **輸入採用 `DeviceFootprint` 以對齊幾何層並零耦合 `src/data`**：
   `DeviceFootprint` 為 `src/types/footprint.ts` 既有的純幾何描述型別。採用此型別可直接複用 `getDeviceOccupiedCells` 處理多格尺寸與 90°／270° 旋轉寬高對調，且整條匯入鏈完全不碰 Vue、Pinia 與 `src/data`。
3. **半徑定義為「自供電樁佔格邊緣向外擴張的方形格數（Chebyshev 距離）」**：
   對齊 `spec/10_power_calculation.md` §2.2 的「N×N 方形供電範圍」：當 `radius = 0` 時僅涵蓋供電樁自身佔格；當 2×2 電樁傳入 `radius = r` 時，即向外四方各推 `r` 格形成 `(2 + 2r) × (2 + 2r)` 的對稱方形。
4. **部分重疊即視為在範圍內**：
   對齊 `spec/10_power_calculation.md` §2.2「設備任一格落在聯集內即視為供電成功」，多格設備只要有 1 格壓到覆蓋邊界即回傳其 `id`。
5. **只比較平面 `(x, y)` 座標，忽略佔用層 `z`**：
   供電覆蓋屬於畫布平面區域概念；即使設備位於不同佔用層（如 `z = 1`），只要平面投影 `(x, y)` 落入供電範圍即視為受供電覆蓋。
6. **非法半徑安全退回空陣列**：
   若傳入 `radius < 0`、`NaN` 或 `±Infinity`，函式不拋出例外，統一視為無有效覆蓋並回傳 `[]`。
7. **不內建機型過濾**：
   因純函式不依賴 `src/data` 且 `DeviceFootprint` 不含 `machineType`，待檢查設備（例如是否只傳耗電設備或排除供電樁自身）由呼叫端在組裝 `devices` 與 `poles` 時決定，職責單一且可測性最高。

---

## 6. 程式碼實作說明

檔案路徑：`src/utils/layout/powerRange.ts`

```typescript
import type { DeviceFootprint } from '@/types/footprint';
import { getDeviceOccupiedCells } from './deviceOccupancy';

interface PowerCoverageBox {
    minX: number;
    maxX: number;
    minY: number;
    maxY: number;
}

function buildPoleCoverageBox(pole: DeviceFootprint, radius: number): PowerCoverageBox | null {
    const cells = getDeviceOccupiedCells(pole);
    if (cells.length === 0) {
        return null;
    }

    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;

    for (const cell of cells) {
        if (cell.x < minX) minX = cell.x;
        if (cell.x > maxX) maxX = cell.x;
        if (cell.y < minY) minY = cell.y;
        if (cell.y > maxY) maxY = cell.y;
    }

    return {
        minX: minX - radius,
        maxX: maxX + radius,
        minY: minY - radius,
        maxY: maxY + radius,
    };
}

function isCellInCoverageBox(x: number, y: number, box: PowerCoverageBox): boolean {
    return x >= box.minX && x <= box.maxX && y >= box.minY && y <= box.maxY;
}

export function devicesInPowerRange(
    devices: readonly DeviceFootprint[],
    poles: readonly DeviceFootprint[],
    radius: number,
): string[] {
    if (devices.length === 0 || poles.length === 0 || !Number.isFinite(radius) || radius < 0) {
        return [];
    }

    const coverageBoxes: PowerCoverageBox[] = [];
    for (const pole of poles) {
        const box = buildPoleCoverageBox(pole, radius);
        if (box !== null) {
            coverageBoxes.push(box);
        }
    }

    if (coverageBoxes.length === 0) {
        return [];
    }

    const poweredIds: string[] = [];
    const seenIds = new Set<string>();

    for (const device of devices) {
        if (seenIds.has(device.id)) {
            continue;
        }

        const occupiedCells = getDeviceOccupiedCells(device);
        const inRange = occupiedCells.some((cell) =>
            coverageBoxes.some((box) => isCellInCoverageBox(cell.x, cell.y, box)),
        );

        if (inRange) {
            seenIds.add(device.id);
            poweredIds.push(device.id);
        }
    }

    return poweredIds;
}
```

---

## 7. 單元測試設計

檔案路徑：`src/__tests__/utils/layout/powerRange.test.ts`

> **測試半徑聲明**：測試檔頂部與各測試案例皆明確註記——`src/data` 無供電範圍欄位，測試中所傳入的 `0`、`1`、`2`、`3`、`4` 等數字**純屬測試用假設半徑**，並非正式規格半徑。

共 15 項測試案例：

| 編號 | 測試案例說明 | 測試半徑（測試用） | 預期結果 | 狀態 |
|------|-------------|-------------------|---------|------|
| **T1** | 場上沒有供電樁（`poles = []`） | `3` | `[]` | ✅ 通過 |
| **T2** | 場上沒有待檢查設備（`devices = []`） | `3` | `[]` | ✅ 通過 |
| **T3** | 設備完全落在供電範圍內 | `3` | `['inside']` | ✅ 通過 |
| **T4** | 設備完全在供電範圍外（上、下、左、右、斜角超出） | `2` | `[]` | ✅ 通過 |
| **T5** | 方形範圍四個角落邊界（恰好壓線 vs 外推 1 格） | `3` | 僅四角落壓線設備入列 | ✅ 通過 |
| **T6** | 多格設備（3×3）僅單一角落格壓入範圍（部分重疊） | `2` | `['touch-corner']` | ✅ 通過 |
| **T7** | 長方形設備（4×2）旋轉 90° 寬高對調後伸入範圍 | `1` | 僅旋轉後的 `['rect-r1']` 入列 | ✅ 通過 |
| **T8** | 多座供電樁取覆蓋範圍聯集，且維持輸入順序 | `2` | `['near-b', 'near-a']` | ✅ 通過 |
| **T9** | 同一組座標隨呼叫端傳入不同半徑動態變化 | `1` / `3` / `4` | `[]` / `[]` / `['target']` | ✅ 通過 |
| **T10** | 半徑為 `0` 時僅覆蓋供電樁自身平面佔格 | `0` | `['overlap-pole']` | ✅ 通過 |
| **T11** | 半徑為負數、`NaN`、`±Infinity` 防呆 | `-1` / `NaN` / `±Inf` | `[]` | ✅ 通過 |
| **T12** | 負數格子座標空間下的範圍判定 | `2` | `['neg-in']` | ✅ 通過 |
| **T13** | 跨佔用層 `z`（地面電樁 `z=0`、空中層設備 `z=1`） | `2` | `['air-device']` | ✅ 通過 |
| **T14** | 輸入含重複設備 `id` 時自動去重 | `2` | `['dup', 'other']` | ✅ 通過 |
| **T15** | 純函式驗證：不變異輸入物件、重複呼叫結果一致 | `3` | 輸入深拷貝相等、輸出一致 | ✅ 通過 |

---

## 8. 不做（本切片範圍外）

- ❌ 修改 `LayoutView.vue` 的 `unpoweredDeviceIds`（正式頁維持全場供電與全場耗電比較）
- ❌ 修改 `useFlowEngine.ts` 的總供電或總耗電計算
- ❌ 修改 `DeviceShape.vue` 的電池圖示或 `Electric.vue` 的虛線框
- ❌ 將此純函式接上正式頁或新增 W004／W005 偵測器
- ❌ 修改 `src/data/machines.ts` 或自行定義官方供電距離常數
- ❌ 涉及任何流程視角變更

---

## 9. 驗收核對（DoD Checklist）與 PR 備忘

### DoD 核對（W1207-Z1 & W1214-Z1）
- [x] `src/utils/layout/powerRange.ts` 純函式完成，未 import Vue、Pinia、`src/data`。
- [x] 函式能正確區分「在範圍內（含部分重疊）」、「在範圍外」、「場上沒有供電樁」。
- [x] 半徑由呼叫端傳入，未寫死正式／官方半徑；測試明確註明半徑僅供測試使用。
- [x] Git diff 不含任何 `.vue` 檔；正式頁缺電維持全場比較；未做流程視角。
- [x] `pnpm type-check`、`pnpm lint-check`、`pnpm format-check`、`pnpm test` 全數通過。

### PR 描述必寫聲明（依工單 §1.2 & §3 要求）
- **資料欄位現況**：`src/data`（及上游 `machines.json`）目前**資料沒有範圍欄位**，因此半徑由呼叫端參數傳入，測試中使用之半徑皆為測試用數值，未自行定義官方格數。
- **範圍聲明**：本 PR 僅交付 `src/utils/layout/powerRange.ts` 純函式與單元測試，**不進 POC、不接上正式頁、不取代正式頁現行的全場缺電比較**。
