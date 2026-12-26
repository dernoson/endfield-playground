/**
 * toPipelineSourceItemIds — 引擎流量轉成「管線 → 源頭物品」對照
 */
import { describe, expect, it } from 'vitest';
import { toPipelineSourceItemIds } from '@/app/layouts/toPipelineSourceItemIds';
import type { EdgeFlow } from '@/types/flow';
import type { Connection } from '@/types/layout';

/**
 * 建立兩端接妥的連線；連線 id 與管線 id 刻意不同，用來驗證換鍵。
 * @param key 連線與管線共用的識別尾碼
 * @param partial 要覆寫的欄位
 */
function makeConnection(key: string, partial: Partial<Connection> = {}): Connection {
    return {
        id: `connection-${key}`,
        pipelineId: `pipeline-${key}`,
        from: { deviceId: 'up', portType: 'output', portIndex: 0 },
        to: { deviceId: 'down', portType: 'input', portIndex: 0 },
        ...partial,
    };
}

/**
 * 建立以連線 id 索引的流量表。
 * @param entries 每筆為識別尾碼、物品 id、速率
 */
function makeFlows(...entries: [key: string, itemId: string, rate: number][]) {
    return new Map<string, EdgeFlow>(
        entries.map(([key, itemId, rate]) => [
            `connection-${key}`,
            { connectionUid: `connection-${key}`, itemId, rate, isCongested: false },
        ]),
    );
}

describe('toPipelineSourceItemIds', () => {
    it('多條管線各自對應：以連線 id 查流量、以管線 id 輸出', () => {
        const result = toPipelineSourceItemIds(
            [makeConnection('a'), makeConnection('b')],
            makeFlows(['a', '源礦', 30], ['b', '源石粉末', 15]),
        );
        expect([...result]).toEqual([
            ['pipeline-a', '源礦'],
            ['pipeline-b', '源石粉末'],
        ]);
    });

    it('速率為零仍保留物品', () => {
        const result = toPipelineSourceItemIds([makeConnection('a')], makeFlows(['a', '源礦', 0]));
        expect(result.get('pipeline-a')).toBe('源礦');
    });

    it.each([
        ['起點', { from: null }],
        ['終點', { to: null }],
    ])('%s懸空時省略，即使仍查得到流量', (_end, partial) => {
        const result = toPipelineSourceItemIds(
            [makeConnection('a', partial), makeConnection('b')],
            makeFlows(['a', '源礦', 30], ['b', '源石粉末', 30]),
        );
        expect([...result]).toEqual([['pipeline-b', '源石粉末']]);
    });

    it('沒有流量紀錄或沒有物品時省略', () => {
        const result = toPipelineSourceItemIds(
            [makeConnection('no-flow'), makeConnection('no-item')],
            makeFlows(['no-item', '', 30]),
        );
        expect(result.size).toBe(0);
    });
});
