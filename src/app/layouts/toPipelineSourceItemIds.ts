import type { EdgeFlow } from '@/types/flow';
import type { Connection } from '@/types/layout';

/**
 * 將引擎流量轉成「管線 → 源頭物品」對照，供畫布在源頭接點畫物品圖示。
 *
 * 流量以連線 id 索引，畫布則以管線 id 查找，因此在這裡換鍵。
 * 兩端接妥且有品項就提供，零速率也保留；任一端懸空或查無品項的管線不放入。
 *
 * @param connections 正式畫布的連線
 * @param edgeFlows 引擎結果，以連線 id 索引
 * @returns 管線 id → 物品 id
 */
export function toPipelineSourceItemIds(
    connections: readonly Connection[],
    edgeFlows: ReadonlyMap<string, EdgeFlow>,
): Map<string, string> {
    const itemIds = new Map<string, string>();
    for (const connection of connections) {
        if (!connection.from || !connection.to) continue;

        const itemId = edgeFlows.get(connection.id)?.itemId;
        if (itemId) itemIds.set(connection.pipelineId, itemId);
    }
    return itemIds;
}
