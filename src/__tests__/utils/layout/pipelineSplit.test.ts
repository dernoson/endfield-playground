/**
 * pipelineSplit 單元測試
 *
 * 測試對象：src/utils/layout/pipelineSplit.ts
 * 重點：扣格後剩下的段落、轉角壓縮、單格段、全扣光、不在路徑上的格忽略。
 */

import { describe, expect, it } from 'vitest';
import { pipelineCellsInOrder, splitPipelineCells } from '@/utils/layout/pipelineSplit';
import type { Position } from '@/types/euclideanSpace';

/** z=0 的格座標 */
function p(x: number, y: number): Position {
    return { x, y, z: 0 };
}

/** L 形：(0,0) 往右到 (3,0)，再往下到 (3,2) */
const L_PATH = [p(0, 0), p(3, 0), p(3, 2)];

describe('pipelineCellsInOrder', () => {
    it('依路徑順序展開含轉角的每一格', () => {
        expect(pipelineCellsInOrder(L_PATH)).toEqual([
            p(0, 0),
            p(1, 0),
            p(2, 0),
            p(3, 0),
            p(3, 1),
            p(3, 2),
        ]);
    });

    it('單格管線（兩個相同點）只展開一格', () => {
        expect(pipelineCellsInOrder([p(5, 5), p(5, 5)])).toEqual([p(5, 5)]);
    });
});

describe('splitPipelineCells', () => {
    it('扣掉直線中段：拆成前後兩段', () => {
        expect(splitPipelineCells([p(0, 0), p(4, 0)], [{ x: 2, y: 0 }])).toEqual([
            [p(0, 0), p(1, 0)],
            [p(3, 0), p(4, 0)],
        ]);
    });

    it('扣掉轉角格：兩段各自為直線', () => {
        expect(splitPipelineCells(L_PATH, [{ x: 3, y: 0 }])).toEqual([
            [p(0, 0), p(2, 0)],
            [p(3, 1), p(3, 2)],
        ]);
    });

    it('扣掉端點：剩下的段保留轉角', () => {
        expect(splitPipelineCells(L_PATH, [{ x: 0, y: 0 }])).toEqual([[p(1, 0), p(3, 0), p(3, 2)]]);
    });

    it('只剩一格的段以兩個相同點表示', () => {
        expect(
            splitPipelineCells(
                [p(0, 0), p(2, 0)],
                [
                    { x: 0, y: 0 },
                    { x: 2, y: 0 },
                ],
            ),
        ).toEqual([[p(1, 0), p(1, 0)]]);
    });

    it('全部扣光：回空陣列', () => {
        expect(
            splitPipelineCells(
                [p(0, 0), p(1, 0)],
                [
                    { x: 0, y: 0 },
                    { x: 1, y: 0 },
                ],
            ),
        ).toEqual([]);
    });

    it('沒扣到任何格：回一段原路徑，z 保留', () => {
        const pipe = [
            { x: 0, y: 0, z: 1 },
            { x: 0, y: 3, z: 1 },
        ];
        expect(splitPipelineCells(pipe, [{ x: 9, y: 9 }])).toEqual([pipe]);
    });

    it('多格分散扣除：拆成多段，順序與原路徑一致', () => {
        expect(
            splitPipelineCells(
                [p(0, 0), p(6, 0)],
                [
                    { x: 1, y: 0 },
                    { x: 4, y: 0 },
                ],
            ),
        ).toEqual([
            [p(0, 0), p(0, 0)],
            [p(2, 0), p(3, 0)],
            [p(5, 0), p(6, 0)],
        ]);
    });
});
