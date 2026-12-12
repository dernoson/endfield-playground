/**
 * pipelineJoin 單元測試
 *
 * 測試對象：src/utils/layout/pipelineJoin.ts
 * 重點：從尾／頭延伸的方向、接合時方向一致才允許、起點不是端點格、自交與成環被拒、轉角壓縮；
 * `planPipelineExtension` 的各種拒絕原因與成功時回傳的管線清單。
 */

import { describe, expect, it } from 'vitest';
import { joinPipelinePath, planPipelineExtension } from '@/utils/layout/pipelineJoin';
import type { Position } from '@/types/euclideanSpace';
import type { PlacedDevice, Pipeline } from '@/types/layout';
import { resolveConnections } from '@/utils/layout/resolveConnections';
import { collectPortAnchors } from '@/utils/layout/portAnchorIndex';

/** z=0 的格座標 */
function p(x: number, y: number): Position {
    return { x, y, z: 0 };
}

/** 直線：(0,0) 往右到 (3,0) */
const LINE = [p(0, 0), p(3, 0)];

describe('joinPipelinePath：延伸', () => {
    it('從尾端延伸：新段接在下游，轉角壓縮', () => {
        expect(joinPipelinePath(LINE, 'end', [p(3, 0), p(3, 2)])).toEqual([
            p(0, 0),
            p(3, 0),
            p(3, 2),
        ]);
    });

    it('從尾端沿同方向延伸：不留多餘的中間點', () => {
        expect(joinPipelinePath(LINE, 'end', [p(3, 0), p(6, 0)])).toEqual([p(0, 0), p(6, 0)]);
    });

    it('從頭端延伸：新段反轉後接在上游', () => {
        expect(joinPipelinePath(LINE, 'start', [p(0, 0), p(0, 2)])).toEqual([
            p(0, 2),
            p(0, 0),
            p(3, 0),
        ]);
    });

    it('單格管線從尾端延伸', () => {
        expect(joinPipelinePath([p(5, 5), p(5, 5)], 'end', [p(5, 5), p(7, 5)])).toEqual([
            p(5, 5),
            p(7, 5),
        ]);
    });

    it('多轉折的新段保留每個轉角', () => {
        expect(joinPipelinePath(LINE, 'end', [p(3, 0), p(3, 2), p(5, 2)])).toEqual([
            p(0, 0),
            p(3, 0),
            p(3, 2),
            p(5, 2),
        ]);
    });

    it('z 統一沿用原管線', () => {
        const pipe = [
            { x: 0, y: 0, z: 1 },
            { x: 2, y: 0, z: 1 },
        ];
        expect(joinPipelinePath(pipe, 'end', [p(2, 0), p(4, 0)])).toEqual([
            { x: 0, y: 0, z: 1 },
            { x: 4, y: 0, z: 1 },
        ]);
    });
});

describe('joinPipelinePath：不合法', () => {
    it('新段首點不是該端點格', () => {
        expect(joinPipelinePath(LINE, 'end', [p(0, 0), p(0, 2)])).toBeNull();
        expect(joinPipelinePath(LINE, 'start', [p(3, 0), p(3, 2)])).toBeNull();
    });

    it('新段沒有多出任何格', () => {
        expect(joinPipelinePath(LINE, 'end', [p(3, 0), p(3, 0)])).toBeNull();
    });

    it('往回畫進自己：自交', () => {
        expect(joinPipelinePath(LINE, 'end', [p(3, 0), p(1, 0)])).toBeNull();
    });

    it('繞回自身經過的格：自交', () => {
        expect(joinPipelinePath(LINE, 'end', [p(3, 0), p(3, 1), p(1, 1), p(1, 0)])).toBeNull();
    });
});

describe('joinPipelinePath：接合', () => {
    /** 另一條：(6,0) 往下到 (6,3) */
    const OTHER = [p(6, 0), p(6, 3)];

    it('自尾延伸接對方的頭：A ＋ 新段 ＋ B', () => {
        expect(
            joinPipelinePath(LINE, 'end', [p(3, 0), p(6, 0)], { waypoints: OTHER, at: 'start' }),
        ).toEqual([p(0, 0), p(6, 0), p(6, 3)]);
    });

    it('自頭延伸接對方的尾：B ＋ 反轉新段 ＋ A', () => {
        /** 對方：(0,5) 往上到 (0,3)，尾在 (0,3) */
        const upstream = [p(0, 5), p(0, 3)];
        expect(
            joinPipelinePath(LINE, 'start', [p(0, 0), p(0, 3)], {
                waypoints: upstream,
                at: 'end',
            }),
        ).toEqual([p(0, 5), p(0, 0), p(3, 0)]);
    });

    it('方向相衝：尾接尾、頭接頭被拒', () => {
        expect(
            joinPipelinePath(LINE, 'end', [p(3, 0), p(6, 0)], { waypoints: OTHER, at: 'end' }),
        ).toBeNull();
        expect(
            joinPipelinePath(LINE, 'start', [p(0, 0), p(0, 3)], {
                waypoints: [p(0, 3), p(0, 5)],
                at: 'start',
            }),
        ).toBeNull();
    });

    it('新段最後一格不是對方的端點格', () => {
        expect(
            joinPipelinePath(LINE, 'end', [p(3, 0), p(5, 0)], { waypoints: OTHER, at: 'start' }),
        ).toBeNull();
    });

    it('接合後與對方重疊：自交', () => {
        expect(
            joinPipelinePath(LINE, 'end', [p(3, 0), p(3, 2), p(6, 2), p(6, 0)], {
                waypoints: OTHER,
                at: 'start',
            }),
        ).toBeNull();
    });

    it('接回自己的頭成環：自交', () => {
        expect(
            joinPipelinePath(LINE, 'end', [p(3, 0), p(3, 1), p(0, 1), p(0, 0)], {
                waypoints: LINE,
                at: 'start',
            }),
        ).toBeNull();
    });
});

describe('planPipelineExtension', () => {
    /** p1 (0,0)→(3,0)、p2 (6,0)→(6,3)、p3 (0,5)→(2,5)，皆為自由的傳送帶 */
    const P1: Pipeline = { id: 'p1', media: 'belt', waypoints: [p(0, 0), p(3, 0)] };
    const P2: Pipeline = { id: 'p2', media: 'belt', waypoints: [p(6, 0), p(6, 3)] };
    const P3: Pipeline = { id: 'p3', media: 'belt', waypoints: [p(0, 5), p(2, 5)] };

    /**
     * 組出預檢用的佈局，連線由 `resolveConnections` 推導。
     * @param pipelines 管線
     * @param devices 設備
     * @returns 預檢佈局
     */
    function layoutOf(pipelines: Pipeline[], devices: PlacedDevice[] = []) {
        return { devices, pipelines, connections: resolveConnections(devices, pipelines) };
    }

    it('接合成功：被延伸的換成整條且位置不變，被併入的移除，其他不動', () => {
        const plan = planPipelineExtension(
            {
                id: 'p1',
                at: 'end',
                path: [p(3, 0), p(6, 0)],
                mergeWith: { id: 'p2', at: 'start' },
            },
            layoutOf([P1, P2, P3]),
        );
        expect(plan.ok).toBe(true);
        if (!plan.ok) return;
        expect(plan.pipelines.map((pipeline) => pipeline.id)).toEqual(['p1', 'p3']);
        expect(plan.pipelines[0].waypoints).toEqual([p(0, 0), p(6, 0), p(6, 3)]);
        expect(plan.pipelines[1]).toBe(P3);
    });

    it('找不到管線、接自己：missing', () => {
        const layout = layoutOf([P1, P2]);
        expect(
            planPipelineExtension({ id: 'x', at: 'end', path: [p(3, 0), p(3, 1)] }, layout),
        ).toMatchObject({ ok: false, reason: 'missing', invalidIds: ['x'] });
        expect(
            planPipelineExtension(
                {
                    id: 'p1',
                    at: 'end',
                    path: [p(3, 0), p(3, 1)],
                    mergeWith: { id: 'p1', at: 'start' },
                },
                layout,
            ),
        ).toMatchObject({ ok: false, reason: 'missing', invalidIds: ['p1'] });
    });

    it('方向相衝或折返：path', () => {
        expect(
            planPipelineExtension(
                {
                    id: 'p1',
                    at: 'end',
                    path: [p(3, 0), p(6, 0)],
                    mergeWith: { id: 'p2', at: 'end' },
                },
                layoutOf([P1, P2]),
            ),
        ).toMatchObject({ ok: false, reason: 'path', invalidIds: ['p1', 'p2'] });
        expect(
            planPipelineExtension(
                { id: 'p1', at: 'end', path: [p(3, 0), p(1, 0)] },
                layoutOf([P1, P2]),
            ),
        ).toMatchObject({ ok: false, reason: 'path' });
    });

    it('延伸的那端接著埠：不是自由端，invalid', () => {
        const layout = layoutOf([P1]);
        const connections = layout.connections.map((c) => ({
            ...c,
            to: { deviceId: 'd', portType: 'input' as const, portIndex: 0 },
        }));
        expect(
            planPipelineExtension(
                { id: 'p1', at: 'end', path: [p(3, 0), p(3, 1)] },
                { ...layout, connections },
            ),
        ).toMatchObject({ ok: false, reason: 'invalid', invalidIds: ['p1'] });
    });

    it('延伸到輸出埠的外側錨點：connect（方向不對）', () => {
        const splitter: PlacedDevice = {
            id: 's',
            machineType: 'splitter',
            position: p(10, 10),
            rotation: 0,
        };
        const anchor = collectPortAnchors([splitter]).find((a) => a.ref.portType === 'output');
        expect(anchor).toBeDefined();
        if (!anchor) return;
        /** 從錨點同一列、遠離設備三格處起的自由線，延伸回錨點 */
        const away =
            anchor.x === 10
                ? { x: 0, y: anchor.y > 10 ? 3 : -3 }
                : { x: anchor.x > 10 ? 3 : -3, y: 0 };
        const start = p(anchor.x + away.x * 2, anchor.y + away.y * 2);
        const end = p(anchor.x + away.x, anchor.y + away.y);
        const free: Pipeline = { id: 'f', media: 'belt', waypoints: [start, end] };
        const plan = planPipelineExtension(
            { id: 'f', at: 'end', path: [end, p(anchor.x, anchor.y)] },
            layoutOf([free], [splitter]),
        );
        expect(plan).toMatchObject({ ok: false, reason: 'connect' });
    });

    it('延伸後與其他管線重疊：overlap', () => {
        expect(
            planPipelineExtension(
                { id: 'p1', at: 'end', path: [p(3, 0), p(3, 1), p(7, 1)] },
                layoutOf([P1, P2]),
            ),
        ).toMatchObject({ ok: false, reason: 'overlap' });
    });
});
