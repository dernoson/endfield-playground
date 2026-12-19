/**
 * 供電範圍判定純函式（W1207-Z1／W1214-Z1）
 *
 * 依呼叫端傳入的設備佔格、供電樁佔格與方形外擴半徑，計算落在供電範圍聯集內的設備 id。  \
 * 僅依賴幾何佔格描述 {@link DeviceFootprint} 與 {@link getDeviceOccupiedCells}，
 * **不**匯入 Vue、Pinia 或 `src/data`，亦不寫死任何官方供電半徑。
 *
 * 範圍幾何對齊 `spec/10_power_calculation.md` §2.2：
 * - 每座供電樁自其平面佔格邊緣向外四方擴張 `radius` 格，形成方形覆蓋區（Chebyshev 距離 `<= radius`）
 * - 取所有供電樁覆蓋區的聯集；設備**任一佔格**落在聯集內即視為在供電範圍內（部分重疊即算覆蓋）
 */

import type { DeviceFootprint } from '@/types/footprint';
import { getDeviceOccupiedCells } from './deviceOccupancy';

/** 單座供電樁展開後的平面軸對齊覆蓋包圍盒（含邊界格） */
interface PowerCoverageBox {
    /** 覆蓋區最小 X 格座標（含） */
    minX: number;
    /** 覆蓋區最大 X 格座標（含） */
    maxX: number;
    /** 覆蓋區最小 Y 格座標（含） */
    minY: number;
    /** 覆蓋區最大 Y 格座標（含） */
    maxY: number;
}

/**
 * 由單座供電樁的佔格展開並外擴 `radius` 格，建立平面方形覆蓋包圍盒。
 *
 * 供電樁佔格為連續矩形 `[minX, maxX] × [minY, maxY]`，對樁內每一格取 Chebyshev 距離 `<= radius`
 * 的聯集，等價於將矩形邊界向外各推 `radius` 格：`[minX - radius, maxX + radius] × [minY - radius, maxY + radius]`。
 *
 * @param pole 供電樁的佔格描述
 * @param radius 向外擴張的格數（非負有限數）
 * @returns 覆蓋包圍盒；若該供電樁無有效佔格則回傳 `null`
 */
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

/**
 * 檢查單一平面格點是否落在指定覆蓋包圍盒內（含邊界）。
 *
 * @param x 格點 X 座標
 * @param y 格點 Y 座標
 * @param box 供電樁覆蓋包圍盒
 * @returns `true` 表示落在該供電樁範圍內
 */
function isCellInCoverageBox(x: number, y: number, box: PowerCoverageBox): boolean {
    return x >= box.minX && x <= box.maxX && y >= box.minY && y <= box.maxY;
}

/**
 * 列出落在任一供電樁供電範圍內的設備 id。
 *
 * - `poles` 為空、或所有供電樁皆無有效佔格 → 回傳 `[]`
 * - `radius < 0` 或非有限數（`NaN`、`±Infinity`） → 回傳 `[]`
 * - `radius === 0` → 僅覆蓋供電樁自身佔用的平面格
 * - 供電範圍判定僅看平面 `(x, y)`，不受佔用層 `z` 影響
 * - 設備只要有**任一格**落入任一供電樁的覆蓋範圍即計入（部分重疊視為在範圍內）
 * - 回傳順序維持 `devices` 輸入順序，重複 id 只回報一次
 *
 * @param devices 待檢查的設備佔格清單
 * @param poles 場上供電樁的佔格清單
 * @param radius 自供電樁佔格邊緣向外擴張的方形半徑（格）；由呼叫端傳入，不內建預設值
 * @returns 落在供電範圍聯集內的設備 id 清單
 * @example
 * devicesInPowerRange(devices, poles, 3);
 */
export function devicesInPowerRange(
    devices: readonly DeviceFootprint[],
    poles: readonly DeviceFootprint[],
    radius: number,
): string[] {
    /** 無設備、無供電樁，或半徑為負數／非有限數時不可能覆蓋任何設備 */
    if (devices.length === 0 || poles.length === 0 || !Number.isFinite(radius) || radius < 0) {
        return [];
    }

    /** 先算出所有有效供電樁的覆蓋包圍盒，避免大半徑展開成稀疏格點表造成 O(radius^2) 記憶體消耗 */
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
