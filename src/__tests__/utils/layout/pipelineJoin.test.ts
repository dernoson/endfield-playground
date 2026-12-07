/**
 * pipelineJoin 單元測試
 *
 * 測試對象：src/utils/layout/pipelineJoin.ts
 * 重點：從尾／頭延伸的方向、接合時方向一致才允許、起點不是端點格、自交與成環被拒、轉角壓縮。
 */

import { describe, expect, it } from 'vitest';
import { joinPipelinePath } from '@/utils/layout/pipelineJoin';
import type { Position } from '@/types/euclideanSpace';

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
