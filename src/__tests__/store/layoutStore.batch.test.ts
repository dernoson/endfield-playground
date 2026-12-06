/**
 * layoutStore.transformDevices／removeDevices／removeLayoutSelection — 群組移動、旋轉、刪除
 *
 * 釘：整批一個歷史步驟、invalid 時整批不寫、未變時 no-op、群組內互換位置不被中間狀態擋；
 * 管線格刪除後剩下的段拆成多條，第一段沿用原 id。
 */

import { beforeEach, describe, expect, it } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { useLayoutStore } from '@/store/layoutStore';
import { useHistoryStore } from '@/store/historyStore';
import type { PlacedDevice } from '@/types/layout';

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
