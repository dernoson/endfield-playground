/**
 * 管線扣格拆段（純函式）
 *
 * 選取管線的部分格刪除時，同一條管線剩下的格可能斷成好幾段；本檔把「扣掉哪些格」
 * 換算成剩下各段的 waypoints，供 `layoutStore.removeLayoutSelection` 一次寫入；
 * 逐格壓成轉角點的 `compressCells` 也供 `pipelineJoin` 共用。
 * 不 import store，不處理 id 與歷史。
 */

import type { Position } from '@/types/euclideanSpace';
import { getPipelineOccupiedCells } from '@/utils/layout/pipelineGeometry';

/** 平面格座標；管線所在層由媒質固定，扣格只看 xy */
export interface PlanarCell {
    /** 格 X */
    readonly x: number;
    /** 格 Y */
    readonly y: number;
}

/**
 * 平面格的比對鍵。
 * @param cell 格座標
 * @returns `"x,y"` 字串
 */
function cellKey(cell: PlanarCell): string {
    return `${cell.x},${cell.y}`;
}

/**
 * 依路徑順序展開管線經過的每一格（含轉角格，z 沿用路徑本身）。
 * @param waypoints 軸對齊路徑（須先通過 `isAxisAlignedPath`）
 * @returns 逐格座標；空路徑回空陣列
 * @example
 * pipelineCellsInOrder([{ x: 0, y: 0, z: 0 }, { x: 2, y: 0, z: 0 }]);
 * // [(0,0), (1,0), (2,0)]
 */
export function pipelineCellsInOrder(waypoints: readonly Readonly<Position>[]): Position[] {
    return getPipelineOccupiedCells({
        id: '',
        waypoints: waypoints.map((point) => ({ ...point })),
        depth: 1,
    });
}

/**
 * 把逐格路徑壓成 waypoints：保留起點、終點與方向改變的轉角格。
 * 單格段以兩個相同點表示（`pipelineWaypointsValid` 要求至少兩點）。
 * @param cells 依序相鄰的格（至少一格）
 * @returns 壓縮後的 waypoints 副本
 */
export function compressCells(cells: readonly Position[]): Position[] {
    if (cells.length === 1) return [{ ...cells[0] }, { ...cells[0] }];
    const points: Position[] = [{ ...cells[0] }];
    for (let i = 1; i < cells.length - 1; i++) {
        const prev = cells[i - 1];
        const curr = cells[i];
        const next = cells[i + 1];
        /** 前後兩段的行進軸不同即為轉角 */
        const turns = (prev.x === curr.x) !== (curr.x === next.x);
        if (turns) points.push({ ...curr });
    }
    points.push({ ...cells[cells.length - 1] });
    return points;
}

/**
 * 從管線扣掉指定格，回傳剩下的連續段，順序與原路徑方向一致。
 * @param waypoints 原管線的軸對齊路徑
 * @param removed 要扣掉的格（只比對 xy；不在路徑上的格忽略）
 * @returns 每段的 waypoints；全部扣光回空陣列，沒扣到任何格則回一段（壓縮後的原路徑）
 * @example
 * splitPipelineCells(
 *     [{ x: 0, y: 0, z: 0 }, { x: 4, y: 0, z: 0 }],
 *     [{ x: 2, y: 0 }],
 * );
 * // [[(0,0), (1,0)], [(3,0), (4,0)]]
 */
export function splitPipelineCells(
    waypoints: readonly Readonly<Position>[],
    removed: readonly PlanarCell[],
): Position[][] {
    const removedKeys = new Set(removed.map(cellKey));
    const segments: Position[][] = [];
    let run: Position[] = [];
    for (const cell of pipelineCellsInOrder(waypoints)) {
        if (removedKeys.has(cellKey(cell))) {
            if (run.length > 0) segments.push(compressCells(run));
            run = [];
        } else {
            run.push(cell);
        }
    }
    if (run.length > 0) segments.push(compressCells(run));
    return segments;
}
