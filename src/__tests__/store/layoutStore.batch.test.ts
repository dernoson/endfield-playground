/**
 * layoutStore.transformDevices／removeDevices／removeLayoutSelection／extendPipeline — 群組移動、旋轉、刪除、管線延伸接合
 *
 * 釘：整批一個歷史步驟、invalid 時整批不寫、未變時 no-op、群組內互換位置不被中間狀態擋；
 * 管線格刪除後剩下的段拆成多條，第一段沿用原 id；延伸接合沿用被延伸的 id，接埠的端點不可延伸。
 */

import { beforeEach, describe, expect, it } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { useLayoutStore } from '@/store/layoutStore';
import { useHistoryStore } from '@/store/historyStore';
import type { PlacedDevice } from '@/types/layout';
import type { Position } from '@/types/euclideanSpace';
import { collectPortAnchors } from '@/utils/layout/portAnchorIndex';

/** 1×1 分流器，方便排位置 */
function splitter(id: string, x: number, y: number): PlacedDevice {
    return { id, machineType: 'splitter', position: { x, y, z: 0 }, rotation: 0 };
}

describe('layoutStore.transformDevices', () => {
    let layout: ReturnType<typeof useLayoutStore>;
    let history: ReturnType<typeof useHistoryStore>;

    beforeEach(() => {
        setActivePinia(createPinia());
        layout = useLayoutStore();
        history = useHistoryStore();
        layout.addDevice(splitter('a', 0, 0));
        layout.addDevice(splitter('b', 2, 0));
    });

    it('多台移動與旋轉一次寫入，一次 undo 全部還原', () => {
        const result = layout.transformDevices([
            { id: 'a', position: { x: 5, y: 5, z: 0 } },
            { id: 'b', position: { x: 7, y: 5, z: 0 }, rotation: 2 },
        ]);
        expect(result.ok).toBe(true);
        expect(layout.devices.find((d) => d.id === 'a')?.position).toEqual({ x: 5, y: 5, z: 0 });
        expect(layout.devices.find((d) => d.id === 'b')?.rotation).toBe(2);

        history.undo();
        expect(layout.devices.find((d) => d.id === 'a')?.position).toEqual({ x: 0, y: 0, z: 0 });
        expect(layout.devices.find((d) => d.id === 'b')?.position).toEqual({ x: 2, y: 0, z: 0 });
        expect(layout.devices.find((d) => d.id === 'b')?.rotation).toBe(0);
    });

    it('群組內互換位置：整批檢查，不因中間狀態被擋', () => {
        const result = layout.transformDevices([
            { id: 'a', position: { x: 2, y: 0, z: 0 } },
            { id: 'b', position: { x: 0, y: 0, z: 0 } },
        ]);
        expect(result.ok).toBe(true);
        expect(layout.layoutIssues.conflicts).toEqual([]);
    });

    it('任一台不合法：整批不寫、不進歷史', () => {
        const before = history.canUndo;
        const result = layout.transformDevices([
            { id: 'a', position: { x: 9, y: 9, z: 0 } },
            { id: 'missing', position: { x: 1, y: 1, z: 0 } },
        ]);
        expect(result).toEqual({ ok: false, reason: 'invalid', invalidIds: ['missing'] });
        expect(layout.devices.find((d) => d.id === 'a')?.position).toEqual({ x: 0, y: 0, z: 0 });
        expect(history.canUndo).toBe(before);
    });

    it('同一台列兩次視為不合法', () => {
        const result = layout.transformDevices([
            { id: 'a', rotation: 1 },
            { id: 'a', rotation: 2 },
        ]);
        expect(result.ok).toBe(false);
    });

    it('全部與現況相同：no-op，不新增歷史', () => {
        layout.transformDevices([{ id: 'a', rotation: 1 }]);
        history.undo();
        expect(history.canRedo).toBe(true);
        const result = layout.transformDevices([{ id: 'a', position: { x: 0, y: 0, z: 0 } }]);
        expect(result.ok).toBe(true);
        /** no-op 不進歷史，原本的 redo 仍在 */
        expect(history.canRedo).toBe(true);
    });
});

describe('layoutStore.removeDevices', () => {
    beforeEach(() => {
        setActivePinia(createPinia());
        const layout = useLayoutStore();
        layout.addDevice(splitter('a', 0, 0));
        layout.addDevice(splitter('b', 2, 0));
        layout.addDevice(splitter('c', 4, 0));
    });

    it('一次刪除多台，一次 undo 全部回來', () => {
        const layout = useLayoutStore();
        expect(layout.removeDevices(['a', 'c']).ok).toBe(true);
        expect(layout.devices.map((d) => d.id)).toEqual(['b']);
        useHistoryStore().undo();
        expect(layout.devices.map((d) => d.id)).toEqual(['a', 'b', 'c']);
    });

    it('任一 id 不存在：整批不刪', () => {
        const layout = useLayoutStore();
        const result = layout.removeDevices(['a', 'missing']);
        expect(result).toEqual({ ok: false, reason: 'invalid', invalidIds: ['missing'] });
        expect(layout.devices).toHaveLength(3);
    });
});

describe('layoutStore.removeLayoutSelection', () => {
    beforeEach(() => {
        setActivePinia(createPinia());
        const layout = useLayoutStore();
        layout.addDevice(splitter('a', 0, 5));
        layout.addDevice(splitter('b', 2, 5));
        /** 自由線 (0,0)→(4,0)→(4,2)，不接任何埠 */
        layout.addPipeline({
            id: 'p1',
            media: 'belt',
            waypoints: [
                { x: 0, y: 0, z: 0 },
                { x: 4, y: 0, z: 0 },
                { x: 4, y: 2, z: 0 },
            ],
        });
    });

    it('刪除中段格：拆成兩條，第一段沿用原 id，一次 undo 還原', () => {
        const layout = useLayoutStore();
        const result = layout.removeLayoutSelection({
            deviceIds: [],
            pipelineCells: [{ pipelineId: 'p1', x: 2, y: 0 }],
        });
        expect(result.ok).toBe(true);
        expect(layout.pipelines).toHaveLength(2);
        expect(layout.pipelines[0]).toEqual({
            id: 'p1',
            media: 'belt',
            waypoints: [
                { x: 0, y: 0, z: 0 },
                { x: 1, y: 0, z: 0 },
            ],
        });
        expect(layout.pipelines[1].id).not.toBe('p1');
        expect(layout.pipelines[1].waypoints).toEqual([
            { x: 3, y: 0, z: 0 },
            { x: 4, y: 0, z: 0 },
            { x: 4, y: 2, z: 0 },
        ]);

        useHistoryStore().undo();
        expect(layout.pipelines.map((p) => p.id)).toEqual(['p1']);
        expect(layout.pipelines[0].waypoints).toHaveLength(3);
    });

    it('redo 產生相同的新 id', () => {
        const layout = useLayoutStore();
        const history = useHistoryStore();
        layout.removeLayoutSelection({
            deviceIds: [],
            pipelineCells: [{ pipelineId: 'p1', x: 2, y: 0 }],
        });
        const ids = layout.pipelines.map((p) => p.id);
        history.undo();
        history.redo();
        expect(layout.pipelines.map((p) => p.id)).toEqual(ids);
    });

    it('設備與管線格一起刪：一次 undo 全部回來', () => {
        const layout = useLayoutStore();
        const result = layout.removeLayoutSelection({
            deviceIds: ['a'],
            pipelineCells: [
                { pipelineId: 'p1', x: 0, y: 0 },
                { pipelineId: 'p1', x: 1, y: 0 },
            ],
        });
        expect(result.ok).toBe(true);
        expect(layout.devices.map((d) => d.id)).toEqual(['b']);
        expect(layout.pipelines[0].waypoints[0]).toEqual({ x: 2, y: 0, z: 0 });

        useHistoryStore().undo();
        expect(layout.devices.map((d) => d.id)).toEqual(['a', 'b']);
        expect(layout.pipelines[0].waypoints[0]).toEqual({ x: 0, y: 0, z: 0 });
    });

    it('整條的格全被選：管線移除', () => {
        const layout = useLayoutStore();
        const cells = [
            [0, 0],
            [1, 0],
            [2, 0],
            [3, 0],
            [4, 0],
            [4, 1],
            [4, 2],
        ].map(([x, y]) => ({ pipelineId: 'p1', x, y }));
        expect(layout.removeLayoutSelection({ deviceIds: [], pipelineCells: cells }).ok).toBe(true);
        expect(layout.pipelines).toEqual([]);
    });

    it('格不在該管線上或管線不存在：整批不刪、不進歷史', () => {
        const layout = useLayoutStore();
        const history = useHistoryStore();
        const before = history.undoDepth;
        const result = layout.removeLayoutSelection({
            deviceIds: ['a'],
            pipelineCells: [
                { pipelineId: 'p1', x: 9, y: 9 },
                { pipelineId: 'missing', x: 0, y: 0 },
            ],
        });
        expect(result).toEqual({ ok: false, reason: 'invalid', invalidIds: ['p1', 'missing'] });
        expect(layout.devices).toHaveLength(2);
        expect(layout.pipelines).toHaveLength(1);
        expect(history.undoDepth).toBe(before);
    });

    it('設備 id 不存在：整批不刪', () => {
        const layout = useLayoutStore();
        const result = layout.removeLayoutSelection({
            deviceIds: ['missing'],
            pipelineCells: [{ pipelineId: 'p1', x: 0, y: 0 }],
        });
        expect(result).toEqual({ ok: false, reason: 'invalid', invalidIds: ['missing'] });
        expect(layout.pipelines[0].waypoints[0]).toEqual({ x: 0, y: 0, z: 0 });
    });

    it('兩者皆空：no-op，不進歷史', () => {
        const layout = useLayoutStore();
        const history = useHistoryStore();
        const before = history.undoDepth;
        expect(layout.removeLayoutSelection({ deviceIds: [], pipelineCells: [] })).toEqual({
            ok: true,
        });
        expect(history.undoDepth).toBe(before);
    });
});

/** z=0 的格座標 */
function cell(x: number, y: number): Position {
    return { x, y, z: 0 };
}

/** 以 id 取管線路徑（xy 字串），方便比對 */
function pathOf(layout: ReturnType<typeof useLayoutStore>, id: string): string | undefined {
    return layout.pipelines
        .find((p) => p.id === id)
        ?.waypoints.map((w) => `${w.x},${w.y}`)
        .join(' ');
}

describe('layoutStore.extendPipeline', () => {
    let layout: ReturnType<typeof useLayoutStore>;
    let history: ReturnType<typeof useHistoryStore>;

    beforeEach(() => {
        setActivePinia(createPinia());
        layout = useLayoutStore();
        history = useHistoryStore();
        /** p1 (0,0)→(3,0)、p2 (6,0)→(6,3)，皆為自由線 */
        layout.addPipeline({ id: 'p1', media: 'belt', waypoints: [cell(0, 0), cell(3, 0)] });
        layout.addPipeline({ id: 'p2', media: 'belt', waypoints: [cell(6, 0), cell(6, 3)] });
    });

    it('從尾端延伸：一次寫入、一次 undo 還原', () => {
        const before = history.undoDepth;
        const result = layout.extendPipeline({
            id: 'p1',
            at: 'end',
            path: [cell(3, 0), cell(3, 2)],
        });
        expect(result.ok).toBe(true);
        expect(pathOf(layout, 'p1')).toBe('0,0 3,0 3,2');
        expect(history.undoDepth).toBe(before + 1);

        history.undo();
        expect(pathOf(layout, 'p1')).toBe('0,0 3,0');
    });

    it('從頭端延伸：新段接在上游', () => {
        expect(
            layout.extendPipeline({ id: 'p1', at: 'start', path: [cell(0, 0), cell(0, 2)] }).ok,
        ).toBe(true);
        expect(pathOf(layout, 'p1')).toBe('0,2 0,0 3,0');
    });

    it('接合兩條：沿用被延伸的 id、刪掉另一條，undo 還原兩條', () => {
        const result = layout.extendPipeline({
            id: 'p1',
            at: 'end',
            path: [cell(3, 0), cell(6, 0)],
            mergeWith: { id: 'p2', at: 'start' },
        });
        expect(result.ok).toBe(true);
        expect(layout.pipelines.map((p) => p.id)).toEqual(['p1']);
        expect(pathOf(layout, 'p1')).toBe('0,0 6,0 6,3');

        history.undo();
        expect(layout.pipelines.map((p) => p.id)).toEqual(['p1', 'p2']);
        expect(pathOf(layout, 'p2')).toBe('6,0 6,3');
    });

    it('方向相衝、接自己、找不到 id、媒質不同：invalid 且不進歷史', () => {
        layout.addPipeline({
            id: 'q',
            media: 'pipe',
            waypoints: [
                { x: 6, y: 5, z: 1 },
                { x: 8, y: 5, z: 1 },
            ],
        });
        const before = history.undoDepth;
        const cases = [
            {
                id: 'p1',
                at: 'end' as const,
                path: [cell(3, 0), cell(6, 0)],
                mergeWith: { id: 'p2', at: 'end' as const },
            },
            {
                id: 'p1',
                at: 'end' as const,
                path: [cell(3, 0), cell(3, 1)],
                mergeWith: { id: 'p1', at: 'start' as const },
            },
            { id: 'missing', at: 'end' as const, path: [cell(3, 0), cell(3, 1)] },
            {
                id: 'p2',
                at: 'end' as const,
                path: [cell(6, 3), cell(6, 5)],
                mergeWith: { id: 'q', at: 'start' as const },
            },
        ];
        for (const extension of cases) {
            expect(layout.extendPipeline(extension)).toMatchObject({
                ok: false,
                reason: 'invalid',
            });
        }
        expect(history.undoDepth).toBe(before);
        expect(pathOf(layout, 'p1')).toBe('0,0 3,0');
    });

    it('延伸後與其他管線重疊：overlap 且不寫入', () => {
        const result = layout.extendPipeline({
            id: 'p1',
            at: 'end',
            path: [cell(3, 0), cell(3, 1), cell(7, 1)],
        });
        expect(result).toMatchObject({ ok: false, reason: 'overlap' });
        expect(pathOf(layout, 'p1')).toBe('0,0 3,0');
    });

    it('端點接著埠：不是自由端，invalid', () => {
        layout.addDevice(splitter('s', 20, 20));
        const anchor = collectPortAnchors(layout.devices).find((a) => a.ref.portType === 'output');
        expect(anchor).toBeDefined();
        if (!anchor) return;
        /** 自由線的頭接在分流器輸出埠的外側錨點，往外走兩格 */
        const dx = anchor.x > 20 ? 1 : anchor.x < 20 ? -1 : 0;
        const dy = anchor.y > 20 ? 1 : anchor.y < 20 ? -1 : 0;
        const far = cell(anchor.x + dx * 2, anchor.y + dy * 2);
        expect(
            layout.addPipeline({
                id: 'out',
                media: 'belt',
                waypoints: [cell(anchor.x, anchor.y), far],
            }).ok,
        ).toBe(true);
        expect(layout.connections.find((c) => c.pipelineId === 'out')?.from).not.toBeNull();

        const result = layout.extendPipeline({
            id: 'out',
            at: 'start',
            path: [cell(anchor.x, anchor.y), cell(anchor.x - dy * 2, anchor.y + dx * 2)],
        });
        expect(result).toMatchObject({ ok: false, reason: 'invalid' });
    });
});
