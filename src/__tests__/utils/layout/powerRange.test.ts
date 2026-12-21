/**
 * 供電範圍判定純函式單元測試（W1207-Z1／W1214-Z1）
 * 測試對象：src/utils/layout/powerRange.ts
 *
 * 重要說明：
 * `src/data` 目前沒有供電距離／範圍欄位，以下各案例傳入的 `radius`（如 0、1、2、3、4 等）
 * **皆為純測試用的假設格數**，用來驗證呼叫端傳入不同半徑時的幾何行為，並非寫死的官方／正式半徑。
 */

import { describe, expect, it } from 'vitest';
import type { Rotation } from '@/types/editor';
import type { DeviceFootprint } from '@/types/footprint';
import { devicesInPowerRange } from '@/utils/layout/powerRange';

/** 建立測試用設備佔格（預設 1×1、z=0、d=1、rotation=0） */
function makeDevice(
    id: string,
    x: number,
    y: number,
    options: {
        w?: number;
        h?: number;
        z?: number;
        d?: number;
        rotation?: Rotation;
    } = {},
): DeviceFootprint {
    const { w = 1, h = 1, z = 0, d = 1, rotation = 0 } = options;
    return {
        id,
        position: { x, y, z },
        rotation,
        size: { x: w, y: h, z: d },
    };
}

/** 建立測試用 2×2 供電樁佔格 */
function makePole(id: string, x: number, y: number, z = 0): DeviceFootprint {
    return makeDevice(id, x, y, { w: 2, h: 2, z, d: 2 });
}

describe('devicesInPowerRange', () => {
    it('T1：場上沒有供電樁時回傳空陣列', () => {
        /** 測試用半徑（非正式規格常數） */
        const testRadius = 3;
        const devices = [makeDevice('d1', 0, 0), makeDevice('d2', 5, 5, { w: 3, h: 3 })];

        expect(devicesInPowerRange(devices, [], testRadius)).toEqual([]);
    });

    it('T2：場上沒有待檢查設備時回傳空陣列', () => {
        /** 測試用半徑（非正式規格常數） */
        const testRadius = 3;
        const poles = [makePole('pole-1', 10, 10)];

        expect(devicesInPowerRange([], poles, testRadius)).toEqual([]);
    });

    it('T3：設備完全落在供電範圍內時回傳該設備 id', () => {
        /**
         * 2×2 電樁於 (10, 10) → 佔格 x=10..11, y=10..11
         * 傳入測試半徑 3 → 覆蓋方形 x=7..14, y=7..14
         */
        const testRadius = 3;
        const poles = [makePole('pole-1', 10, 10)];
        const devices = [makeDevice('inside', 8, 9, { w: 2, h: 2 })];

        expect(devicesInPowerRange(devices, poles, testRadius)).toEqual(['inside']);
    });

    it('T4：設備完全在供電範圍外（四方與斜角超出）時不計入', () => {
        /** 2×2 電樁於 (10, 10)，測試半徑 2 → 覆蓋 x=8..13, y=8..13 */
        const testRadius = 2;
        const poles = [makePole('pole-1', 10, 10)];
        const devices = [
            makeDevice('left-out', 5, 10, { w: 2, h: 2 }), // x=5..6 < 8
            makeDevice('right-out', 14, 10), // x=14 > 13
            makeDevice('top-out', 10, 7), // y=7 < 8
            makeDevice('bottom-out', 10, 14), // y=14 > 13
            makeDevice('diag-out', 14, 14), // 斜角外 1 格
        ];

        expect(devicesInPowerRange(devices, poles, testRadius)).toEqual([]);
    });

    it('T5：方形覆蓋區的四個角落邊界（Chebyshev 距離恰好等於測試半徑）皆視為在範圍內', () => {
        /** 2×2 電樁於 (10, 10)，測試半徑 3 → 覆蓋閉區間 [7, 14] × [7, 14] */
        const testRadius = 3;
        const poles = [makePole('pole-1', 10, 10)];
        const devices = [
            makeDevice('nw-corner', 7, 7),
            makeDevice('ne-corner', 14, 7),
            makeDevice('sw-corner', 7, 14),
            makeDevice('se-corner', 14, 14),
            makeDevice('nw-outside-by-1', 6, 7),
            makeDevice('se-outside-by-1', 14, 15),
        ];

        expect(devicesInPowerRange(devices, poles, testRadius)).toEqual([
            'nw-corner',
            'ne-corner',
            'sw-corner',
            'se-corner',
        ]);
    });

    it('T6：多格設備僅單一格壓到供電範圍邊界（部分重疊）即視為在範圍內', () => {
        /**
         * 2×2 電樁於 (10, 10)，測試半徑 2 → 覆蓋 [8, 13] × [8, 13]
         * 3×3 設備放在 (5, 5) → 佔格 [5, 7] × [5, 7]（全在外）
         * 3×3 設備放在 (6, 6) → 佔格 [6, 8] × [6, 8]（僅右下角 (8, 8) 一格壓進範圍）
         */
        const testRadius = 2;
        const poles = [makePole('pole-1', 10, 10)];
        const fullOut = makeDevice('full-out', 5, 5, { w: 3, h: 3 });
        const touchCorner = makeDevice('touch-corner', 6, 6, { w: 3, h: 3 });

        expect(devicesInPowerRange([fullOut, touchCorner], poles, testRadius)).toEqual([
            'touch-corner',
        ]);
    });

    it('T7：長方形設備旋轉 90°（寬高對調）後伸入範圍內時可正確判定', () => {
        /**
         * 電樁於 (10, 10)，測試半徑 1 → 覆蓋 [9, 12] × [9, 12]
         * 4×2 設備左上角在 (10, 5)：
         * - rotation=0（4×2）：佔 x=10..13, y=5..6 → y 最大 6 < 9（範圍外）
         * - rotation=1（2×4）：佔 x=10..11, y=5..8 → y 最大 8 < 9（仍差 1 格在外）
         * 若放在 (10, 6)：
         * - rotation=0（4×2）：y=6..7（範圍外）
         * - rotation=1（2×4）：y=6..9（y=9 壓入範圍內）
         */
        const testRadius = 1;
        const poles = [makePole('pole-1', 10, 10)];
        const unrotated = makeDevice('rect-r0', 10, 6, { w: 4, h: 2, rotation: 0 });
        const rotated = makeDevice('rect-r1', 10, 6, { w: 4, h: 2, rotation: 1 });

        expect(devicesInPowerRange([unrotated, rotated], poles, testRadius)).toEqual(['rect-r1']);
    });

    it('T8：多座供電樁取覆蓋範圍聯集，並維持輸入設備順序', () => {
        /**
         * 測試半徑 2：
         * - poleA 於 (0, 0) → 覆蓋 [-2, 3] × [-2, 3]
         * - poleB 於 (20, 20) → 覆蓋 [18, 23] × [18, 23]
         */
        const testRadius = 2;
        const poles = [makePole('pole-a', 0, 0), makePole('pole-b', 20, 20)];
        const devices = [
            makeDevice('near-b', 23, 18),
            makeDevice('middle-gap', 10, 10),
            makeDevice('near-a', 3, 3),
        ];

        expect(devicesInPowerRange(devices, poles, testRadius)).toEqual(['near-b', 'near-a']);
    });

    it('T9：半徑由呼叫端動態決定（同一組座標隨不同測試半徑改變結果）', () => {
        /** 2×2 電樁於 (0, 0) → 佔 [0, 1] × [0, 1]；設備於 (5, 0) 距離電樁右緣 4 格 */
        const poles = [makePole('pole-1', 0, 0)];
        const devices = [makeDevice('target', 5, 0)];

        expect(devicesInPowerRange(devices, poles, 1)).toEqual([]);
        expect(devicesInPowerRange(devices, poles, 3)).toEqual([]);
        expect(devicesInPowerRange(devices, poles, 4)).toEqual(['target']);
    });

    it('T10：測試半徑為 0 時僅覆蓋供電樁自身平面佔格', () => {
        const poles = [makePole('pole-1', 10, 10)];
        const onPole = makeDevice('overlap-pole', 11, 11);
        const adjacent = makeDevice('adjacent', 12, 11);

        expect(devicesInPowerRange([onPole, adjacent], poles, 0)).toEqual(['overlap-pole']);
    });

    it('T11：半徑為負數或非有限數（NaN、Infinity）時安全回傳空陣列', () => {
        const poles = [makePole('pole-1', 0, 0)];
        const devices = [makeDevice('d1', 0, 0)];

        expect(devicesInPowerRange(devices, poles, -1)).toEqual([]);
        expect(devicesInPowerRange(devices, poles, Number.NaN)).toEqual([]);
        expect(devicesInPowerRange(devices, poles, Number.POSITIVE_INFINITY)).toEqual([]);
        expect(devicesInPowerRange(devices, poles, Number.NEGATIVE_INFINITY)).toEqual([]);
    });

    it('T12：支援負數格子座標的平面範圍判定', () => {
        /** 電樁於 (-10, -10) 佔 [-10, -9] × [-10, -9]，測試半徑 2 → 覆蓋 [-12, -7] × [-12, -7] */
        const testRadius = 2;
        const poles = [makePole('neg-pole', -10, -10)];
        const inNeg = makeDevice('neg-in', -12, -12);
        const outNeg = makeDevice('neg-out', -13, -12);

        expect(devicesInPowerRange([inNeg, outNeg], poles, testRadius)).toEqual(['neg-in']);
    });

    it('T13：平面範圍判定不受佔用層 z 差異影響', () => {
        const testRadius = 2;
        const poles = [makePole('ground-pole', 0, 0, 0)];
        const upperLayerDevice = makeDevice('air-device', 2, 2, { z: 1, d: 1 });

        expect(devicesInPowerRange([upperLayerDevice], poles, testRadius)).toEqual(['air-device']);
    });

    it('T14：輸入含重複設備 id 時回傳結果自動去重', () => {
        const testRadius = 2;
        const poles = [makePole('pole-1', 0, 0)];
        const devices = [
            makeDevice('dup', 1, 1),
            makeDevice('dup', 2, 2),
            makeDevice('other', 0, 2),
        ];

        expect(devicesInPowerRange(devices, poles, testRadius)).toEqual(['dup', 'other']);
    });

    it('T15：純函式特性——不變異傳入參數且重複呼叫輸出一致', () => {
        const testRadius = 3;
        const devices = [makeDevice('d1', 2, 2), makeDevice('d2', 20, 20)];
        const poles = [makePole('p1', 0, 0)];
        const devicesSnapshot = structuredClone(devices);
        const polesSnapshot = structuredClone(poles);

        const first = devicesInPowerRange(devices, poles, testRadius);
        const second = devicesInPowerRange(devices, poles, testRadius);

        expect(first).toEqual(['d1']);
        expect(second).toEqual(first);
        expect(devices).toEqual(devicesSnapshot);
        expect(poles).toEqual(polesSnapshot);
    });
});
