/**
 * 管線端點延伸與接合（純函式）
 *
 * 從一條管線的頭或尾往外畫一段後，換算整條的新 waypoints；可再接上另一條管線的端點併成一條。
 * `joinPipelinePath` 只算幾何；`planPipelineExtension` 再加上自由端、連線語意與碰撞檢查，
 * 供 `layoutStore.extendPipeline` 寫入前與 L2 畫線預覽共用同一套判定（比照 `canPlaceDevice`）。
 * 不 import store，不產生 id、不進歷史。
 */

import type { Position } from '@/types/euclideanSpace';
import type { Connection, Pipeline, PipelineEnd, PipelineExtension } from '@/types/layout';
import { compressCells, pipelineCellsInOrder } from '@/utils/layout/pipelineSplit';
import {
    canConnect,
    type ConnectLayoutView,
    type ConnectResult,
} from '@/utils/layout/connectRules';
import { assessInvolving, pipelineWaypointsValid } from '@/utils/layout/placementCheck';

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

/** `planPipelineExtension` 的輸入佈局：設備、管線與目前的衍生連線（判斷自由端用） */
export interface PipelineExtensionLayout extends ConnectLayoutView {
    /** 目前每條管線的衍生連線；端點接著埠時該端不是自由端 */
    connections: readonly Connection[];
}

/**
 * 延伸預檢結果；不寫入任何東西。失敗時依原因分開，讓 L2 給對應的提示、store 轉成 `PlacementResult`。
 * - `missing`：管線找不到、不唯一，或 `mergeWith` 指向自己
 * - `invalid`：媒質不同、端點接著埠、接合後路徑不合法，或碰撞檢查回 invalid
 * - `path`：幾何接不起來（首點不是端點格、沒多畫任何格、方向相衝、自交或成環）
 * - `connect`：接合後的整條違反 {@link canConnect}
 * - `overlap`：接合後的整條與其他物件重疊
 */
export type PipelineExtensionPlan =
    | {
          ok: true;
          /** 寫入後的完整管線清單：被延伸的換成接合後的整條、位置不變，被併入的移除 */
          pipelines: Pipeline[];
      }
    | {
          ok: false;
          /** 失敗原因 */
          reason: 'missing' | 'invalid' | 'path';
          /** 相關的管線 id */
          invalidIds: string[];
      }
    | {
          ok: false;
          /** 失敗原因 */
          reason: 'connect';
          /** `canConnect` 的失敗結果，供 `describeConnectFailure` 轉成訊息 */
          connect: Exclude<ConnectResult, { ok: true }>;
          /** 相關的管線 id */
          invalidIds: string[];
      }
    | {
          ok: false;
          /** 失敗原因 */
          reason: 'overlap';
          /** 重疊的 id 配對 */
          conflicts: [string, string][];
      };

/**
 * 延伸（與接合）前預檢：算出接合後的整條，排除原本的兩條再做連線語意與碰撞檢查。
 * 不寫入 store、不產生 id、不進歷史；`layoutStore.extendPipeline` 與 L2 畫線預覽都呼叫本函式。
 *
 * @param extension 被延伸的管線、端點、新畫的路徑與可選的接合對象
 * @param layout 目前的設備、管線與衍生連線
 * @returns 可行時帶寫入後的管線清單；不可行時帶原因
 * @example
 * const plan = planPipelineExtension(
 *     { id: 'p1', at: 'end', path: [p(3, 0), p(3, 2)] },
 *     { devices, pipelines, connections },
 * );
 * if (plan.ok) pipelines = plan.pipelines;
 */
export function planPipelineExtension(
    extension: PipelineExtension,
    layout: PipelineExtensionLayout,
): PipelineExtensionPlan {
    const { id, at, path, mergeWith } = extension;
    const target = layout.pipelines.filter((p) => p.id === id);
    if (target.length !== 1) return { ok: false, reason: 'missing', invalidIds: [id] };
    const pipeline = target[0];
    const merged = mergeWith ? layout.pipelines.filter((p) => p.id === mergeWith.id) : [];
    if (mergeWith && (mergeWith.id === id || merged.length !== 1)) {
        return { ok: false, reason: 'missing', invalidIds: [mergeWith.id] };
    }
    const other = merged[0] as Pipeline | undefined;
    if (other && other.media !== pipeline.media) {
        return { ok: false, reason: 'invalid', invalidIds: [id, other.id] };
    }

    /** 端點接著埠時不是自由端：延伸會讓原本的連線斷開，語意不明 */
    const isFree = (pipelineId: string, end: PipelineEnd): boolean => {
        const connection = layout.connections.find((c) => c.pipelineId === pipelineId);
        return !(end === 'start' ? connection?.from : connection?.to);
    };
    if (!isFree(id, at)) return { ok: false, reason: 'invalid', invalidIds: [id] };
    if (other && mergeWith && !isFree(other.id, mergeWith.at)) {
        return { ok: false, reason: 'invalid', invalidIds: [other.id] };
    }

    const waypoints = joinPipelinePath(
        pipeline.waypoints,
        at,
        path,
        other && mergeWith ? { waypoints: other.waypoints, at: mergeWith.at } : undefined,
    );
    if (!waypoints) {
        return { ok: false, reason: 'path', invalidIds: other ? [id, other.id] : [id] };
    }
    const joined: Pipeline = { ...pipeline, waypoints };
    if (!pipelineWaypointsValid(joined)) return { ok: false, reason: 'invalid', invalidIds: [id] };

    /** 原本兩條不算在佈局內，否則會跟自己搶同一個埠 */
    const rest = layout.pipelines.filter((p) => p.id !== id && p.id !== other?.id);
    const connect = canConnect(
        { media: joined.media, waypoints: joined.waypoints },
        { devices: layout.devices, pipelines: rest },
    );
    if (!connect.ok) return { ok: false, reason: 'connect', connect, invalidIds: [id] };

    const pipelines = layout.pipelines.flatMap((p) =>
        p.id === id ? [joined] : p.id === other?.id ? [] : [p],
    );
    const placement = assessInvolving(layout.devices, pipelines, new Set([id]));
    if (!placement.ok) {
        return placement.reason === 'overlap'
            ? placement
            : { ok: false, reason: 'invalid', invalidIds: placement.invalidIds ?? [id] };
    }
    return { ok: true, pipelines };
}
