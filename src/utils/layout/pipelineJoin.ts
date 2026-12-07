/**
 * 管線端點延伸與接合（純函式）
 *
 * 從一條管線的頭或尾往外畫一段後，換算整條的新 waypoints；可再接上另一條管線的端點併成一條。
 * 供 `layoutStore.extendPipeline` 寫入，也供 L2 畫線預覽用同一套幾何預檢。
 * 不 import store，不處理 id、埠與歷史。
 */

import type { Position } from '@/types/euclideanSpace';
import type { PipelineEnd } from '@/types/layout';
import { compressCells, pipelineCellsInOrder } from '@/utils/layout/pipelineSplit';

/**
 * 兩格是否同一平面格（管線所在層由媒質固定，只比 xy）。
 * @param a 格 a
 * @param b 格 b
 * @returns xy 相同時為 true
 */
function sameCell(a: Readonly<Position>, b: Readonly<Position>): boolean {
    return a.x === b.x && a.y === b.y;
}

/**
 * 延伸（與接合）後整條管線的 waypoints。
 *
 * - `at` 為 `end`：新段接在尾端；`at` 為 `start`：新段反轉後接在頭端
 * - 有 `merge` 時，新段最後一格必須是對方該端點格，方向須一致（尾接頭、頭接尾）
 * - 結果中同一格出現兩次（折返、繞回自身、首尾相接成環）視為不合法
 *
 * @param waypoints 被延伸管線的軸對齊路徑
 * @param at 從哪一端延伸
 * @param path 從該端點格往外畫的軸對齊路徑，首點須為該端點格，且至少再多一格
 * @param merge 新段另一端接上的管線路徑與端點；省略則只延伸
 * @returns 壓縮成轉角點的新 waypoints（z 統一沿用原管線）；不合法時為 null
 * @example
 * joinPipelinePath([p(0, 0), p(2, 0)], 'end', [p(2, 0), p(2, 2)]);
 * // [(0,0), (2,0), (2,2)]
 * joinPipelinePath([p(0, 0), p(2, 0)], 'end', [p(2, 0), p(5, 0)], {
 *     waypoints: [p(5, 0), p(5, 3)],
 *     at: 'start',
 * });
 * // [(0,0), (5,0), (5,3)]
 */
export function joinPipelinePath(
    waypoints: readonly Readonly<Position>[],
    at: PipelineEnd,
    path: readonly Readonly<Position>[],
    merge?: { waypoints: readonly Readonly<Position>[]; at: PipelineEnd },
): Position[] | null {
    const base = pipelineCellsInOrder(waypoints);
    const drawn = pipelineCellsInOrder(path);
    if (base.length === 0 || drawn.length < 2) return null;
    const anchor = at === 'end' ? base[base.length - 1] : base[0];
    if (!sameCell(drawn[0], anchor)) return null;

    let cells =
        at === 'end' ? [...base, ...drawn.slice(1)] : [...drawn.slice(1).reverse(), ...base];

    if (merge) {
        /** 方向一致：自尾延伸只能接對方的頭，自頭延伸只能接對方的尾 */
        if (merge.at === at) return null;
        const other = pipelineCellsInOrder(merge.waypoints);
        if (other.length === 0) return null;
        if (at === 'end') {
            if (!sameCell(cells[cells.length - 1], other[0])) return null;
            cells = [...cells, ...other.slice(1)];
        } else {
            if (!sameCell(cells[0], other[other.length - 1])) return null;
            cells = [...other.slice(0, -1), ...cells];
        }
    }

    const keys = new Set(cells.map((cell) => `${cell.x},${cell.y}`));
    if (keys.size !== cells.length) return null;
    const z = base[0].z;
    return compressCells(cells.map((cell) => ({ x: cell.x, y: cell.y, z })));
}
