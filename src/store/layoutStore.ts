/**
 * 佈局領域 store（V12／W0907-A0；V16 補 setDevicePrimaryOutput；V18 補 rotateDevice）
 *
 * 平行於 `editorStore` 落地：持有 `devices`／`pipelines`，`connections` 為 getter  \
 *（每次呼叫 {@link resolveConnections}）。放置合法性回傳 {@link PlacementResult}，不 throw。
 *
 * 變更類 action 經 {@link useHistoryStore} 推入 Command，供 L2 undo／redo。
 *
 * 佔格檢查與落子前預檢共用 {@link collectLayoutIssues}／{@link assessInvolving}
 *（`src/utils/layout/placementCheck.ts`，V14／W0921-A0）。
 *
 * POC：重疊（E001）不阻擋 `addDevice`／`moveDevice`／`rotateDevice` 寫入；  \
 * 預檢仍可由 `canPlaceDevice`／`canMoveDevice` 回 `overlap` 供紅框。
 *
 * @example
 * const layout = useLayoutStore()
 * layout.loadSnapshot(toLayoutSnapshot(getMockLayoutScenario('connected')))
 * console.log(layout.connections)
 */

import { computed, readonly, ref } from 'vue';
import { defineStore } from 'pinia';
import type { Position } from '@/types/euclideanSpace';
import type { Rotation } from '@/types/editor';
import type {
    DeviceTransform,
    LayoutIssues,
    LayoutSelectionRemoval,
    LayoutSnapshot,
    PlacementResult,
    PlacedDevice,
    Pipeline,
    PipelineEnd,
    PipelineExtension,
} from '@/types/layout';
import { HistoryRecordType } from '@/types/history';
import { getMachineById } from '@/data/machines';
import { getMaterialPortMedia } from '@/data/materials';
import { resolveConnections } from '@/utils/layout/resolveConnections';
import {
    assessInvolving,
    collectLayoutIssues,
    pipelineWaypointsValid,
    positionFinite,
} from '@/utils/layout/placementCheck';
import { canConnect } from '@/utils/layout/connectRules';
import { pipelineCellsInOrder, splitPipelineCells } from '@/utils/layout/pipelineSplit';
import { joinPipelinePath } from '@/utils/layout/pipelineJoin';
import { useHistoryStore } from '@/store/historyStore';

/**
 * 寫入類 action：僅 `invalid` 擋下；`overlap` 放行（E001 改由 layoutIssues／驗證標示）
 *
 * @param result {@link assessInvolving} 結果
 * @returns 若應擋寫入則回失敗結果，否則 `null` 表示可繼續寫入
 */
function blockWriteIfInvalid(result: PlacementResult): PlacementResult | null {
    if (!result.ok && result.reason === 'invalid') {
        return result;
    }
    return null;
}
/**
 * 深拷貝快照，避免外部持有同一參考後改寫 store 內部
 */
function cloneSnapshot(snapshot: LayoutSnapshot): LayoutSnapshot {
    return {
        devices: snapshot.devices.map((d) => ({
            ...d,
            position: { ...d.position },
        })),
        pipelines: snapshot.pipelines.map((p) => ({
            ...p,
            waypoints: p.waypoints.map((w) => ({ ...w })),
        })),
    };
}

/**
 * 深拷貝單一設備
 */
function cloneDevice(device: PlacedDevice): PlacedDevice {
    return { ...device, position: { ...device.position } };
}

/**
 * 依源素材物態同步多型態源設備的 `machineMode`（W1102-H1）。
 *
 * 基礎材料輸出點以型態決定輸出埠是 belt 還是 pipe；只寫 `primaryOutput` 時，  \
 * 清水等液氣會卡在預設的固體埠出不去。型態以「輸出埠媒質與材料相符」查表決定，  \
 * 不寫死型態 id。
 *
 * 只處理有多個型態的源設備；非源設備、單型態源設備、未知材料或查不到相符型態時不動。
 *
 * @param device 要寫入的設備副本；**就地修改**，呼叫端須傳入新拷貝
 * @param itemId 基礎材料名；`null` 表示清除，型態回到 `modes[0]`
 */
function syncSourceMachineMode(device: PlacedDevice, itemId: string | null): void {
    const machine = getMachineById(device.machineType);
    if (!machine?.is_source || machine.modes.length < 2) {
        return;
    }
    if (itemId === null) {
        delete device.machineMode;
        return;
    }
    const media = getMaterialPortMedia(itemId);
    if (!media) {
        return;
    }
    const mode = machine.modes.find((m) => m.output_ports[0]?.media === media);
    if (mode) {
        device.machineMode = mode.id;
    }
}

/**
 * 深拷貝單一管線
 */
function clonePipeline(pipeline: Pipeline): Pipeline {
    return {
        ...pipeline,
        waypoints: pipeline.waypoints.map((w) => ({ ...w })),
    };
}

export const useLayoutStore = defineStore('layout', () => {
    /** 已放置設備（藍圖目標儲存形之一） */
    const devices = ref<PlacedDevice[]>([]);

    /** 管線（不含 Connection） */
    const pipelines = ref<Pipeline[]>([]);

    /**
     * 衍生連線；每次由 devices／pipelines 重算，**不是**可寫 state
     */
    const connections = computed(() => resolveConnections(devices.value, pipelines.value));

    /**
     * 目前佈局的全部問題（供 L2 對真正重疊／無效 id 畫紅框）
     *
     * invalid 與 overlap 並存時**兩者都回**；見 {@link LayoutIssues}。
     */
    const layoutIssues = computed(() => collectLayoutIssues(devices.value, pipelines.value));

    /**
     * 覆寫目前佈局（深拷貝）；回傳該快照的**全部**問題（`invalidIds` 與 `conflicts` 並列）。  \
     * 仍會載入快照（讓 L2 能對真正出錯的 id 畫紅框）；進歷史以便 undo。
     *
     * @param snapshot 純資料快照；connections 不在內
     */
    function loadSnapshot(snapshot: LayoutSnapshot): LayoutIssues {
        const historyStore = useHistoryStore();
        const before = cloneSnapshot({
            devices: devices.value,
            pipelines: pipelines.value,
        });
        const after = cloneSnapshot(snapshot);
        const result = collectLayoutIssues(after.devices, after.pipelines);

        historyStore.execute({
            id: crypto.randomUUID(),
            type: HistoryRecordType.Macro,
            label: '載入佈局快照',
            execute() {
                devices.value = after.devices;
                pipelines.value = after.pipelines;
            },
            undo() {
                devices.value = before.devices;
                pipelines.value = before.pipelines;
            },
        });

        return result;
    }

    /**
     * 匯出目前 devices／pipelines（深拷貝；不含 connections）
     */
    function toSnapshot(): LayoutSnapshot {
        return cloneSnapshot({
            devices: devices.value,
            pipelines: pipelines.value,
        });
    }

    /**
     * 新增設備；僅 `invalid`（缺定義／重複 id／非法座標等）失敗。  \
     * 重疊仍寫入並進歷史；E001 由 {@link layoutIssues}／驗證標出（POC）。
     *
     * @param device 待放置設備
     */
    function addDevice(device: PlacedDevice): PlacementResult {
        if (!device.id || devices.value.some((d) => d.id === device.id)) {
            return { ok: false, reason: 'invalid', invalidIds: device.id ? [device.id] : [] };
        }
        if (!positionFinite(device.position)) {
            return { ok: false, reason: 'invalid', invalidIds: [device.id] };
        }
        if (!getMachineById(device.machineType)) {
            return { ok: false, reason: 'invalid', invalidIds: [device.id] };
        }

        const added = cloneDevice(device);
        const before = devices.value.map(cloneDevice);
        const after = [...before, added];
        const blocked = blockWriteIfInvalid(
            assessInvolving(after, pipelines.value, new Set([added.id])),
        );
        if (blocked) {
            return blocked;
        }

        const historyStore = useHistoryStore();
        historyStore.execute({
            id: crypto.randomUUID(),
            type: HistoryRecordType.MachinePlacement,
            label: `佈局放置 ${added.label ?? added.id}`,
            execute() {
                devices.value = after.map(cloneDevice);
            },
            undo() {
                devices.value = before.map(cloneDevice);
            },
        });
        return { ok: true };
    }

    /**
     * 刪除設備；管線保留（可變成斷線）。找不到或 id 不唯一時回 invalid。
     *
     * @param id 設備 uid
     */
    function removeDevice(id: string): PlacementResult {
        /** 同 id 有多台時刪除會一次砍兩台，語意不明，擋掉 */
        if (devices.value.filter((d) => d.id === id).length !== 1) {
            return { ok: false, reason: 'invalid', invalidIds: [id] };
        }

        const before = devices.value.map(cloneDevice);
        const after = before.filter((d) => d.id !== id);
        const historyStore = useHistoryStore();
        historyStore.execute({
            id: crypto.randomUUID(),
            type: HistoryRecordType.MachineDeletion,
            label: `佈局刪除設備 ${id}`,
            execute() {
                devices.value = after.map(cloneDevice);
            },
            undo() {
                devices.value = before.map(cloneDevice);
            },
        });
        return { ok: true };
    }

    /**
     * 移動設備；僅 `invalid` 失敗。重疊仍寫入；E001 由 {@link layoutIssues} 標出（POC）。
     *
     * @param id 設備 uid
     * @param position 新佔格左上角
     */
    function moveDevice(id: string, position: Position): PlacementResult {
        if (!positionFinite(position)) {
            return { ok: false, reason: 'invalid', invalidIds: [id] };
        }

        /** 快照可能塞進同 id 的兩台；此時動哪一台都是猜，直接擋掉 */
        if (devices.value.filter((d) => d.id === id).length !== 1) {
            return { ok: false, reason: 'invalid', invalidIds: [id] };
        }

        const index = devices.value.findIndex((d) => d.id === id);
        if (index < 0) {
            return { ok: false, reason: 'invalid', invalidIds: [id] };
        }

        const before = devices.value.map(cloneDevice);
        const after = before.map((d, i) => (i === index ? { ...d, position: { ...position } } : d));
        const blocked = blockWriteIfInvalid(assessInvolving(after, pipelines.value, new Set([id])));
        if (blocked) {
            return blocked;
        }

        const historyStore = useHistoryStore();
        historyStore.execute({
            id: crypto.randomUUID(),
            type: HistoryRecordType.MachineMovement,
            label: `佈局移動 ${id}`,
            execute() {
                devices.value = after.map(cloneDevice);
            },
            undo() {
                devices.value = before.map(cloneDevice);
            },
        });
        return { ok: true };
    }

    /**
     * 旋轉已放置設備；原點與既有管線座標不變；進歷史（`MachineRotation`）。
     *
     * 同角度＝no-op 且不進歷史。僅 `invalid`（未知／重複 uid、非法角度）失敗；  \
     * 重疊仍寫入，E001 由 {@link layoutIssues} 標出（POC）。
     *
     * @param id 設備 uid
     * @param rotation 目標旋轉步數（0–3）
     * @example
     * const result = layout.rotateDevice('device-id', 1)
     */
    function rotateDevice(id: string, rotation: Rotation): PlacementResult {
        if (
            ![0, 1, 2, 3].includes(rotation) ||
            devices.value.filter((device) => device.id === id).length !== 1
        ) {
            return { ok: false, reason: 'invalid', invalidIds: [id] };
        }
        const target = devices.value.find((device) => device.id === id);
        if (!target) {
            return { ok: false, reason: 'invalid', invalidIds: [id] };
        }
        if (target.rotation === rotation) {
            return { ok: true };
        }

        const before = devices.value.map(cloneDevice);
        const after = before.map((device) => (device.id === id ? { ...device, rotation } : device));
        const blocked = blockWriteIfInvalid(assessInvolving(after, pipelines.value, new Set([id])));
        if (blocked) {
            return blocked;
        }

        const historyStore = useHistoryStore();
        historyStore.execute({
            id: crypto.randomUUID(),
            type: HistoryRecordType.MachineRotation,
            label: `佈局旋轉 ${id}`,
            execute() {
                devices.value = after.map(cloneDevice);
            },
            undo() {
                devices.value = before.map(cloneDevice);
            },
        });
        return { ok: true };
    }

    /**
     * 一次改多台設備的位置與旋轉，整批一個歷史步驟（群組移動、群組旋轉、拖曳中旋轉）。
     * 先套用全部變更再一起檢查，群組內設備互換位置不會因中間狀態被擋。
     *
     * 僅 `invalid` 失敗（未知或重複 uid、同一台出現兩次、非法座標或角度），失敗時整批不寫入；
     * 重疊仍寫入，E001 由 {@link layoutIssues} 標出（POC，與 moveDevice 一致）。
     * 全部與現況相同時 no-op、不進歷史。管線保留原座標（與 moveDevice 一致，可能變成斷線）。
     *
     * @param changes 各台的新位置與旋轉；省略的欄位維持原值
     * @example
     * layout.transformDevices([
     *     { id: 'a', position: { x: 3, y: 0, z: 0 } },
     *     { id: 'b', position: { x: 6, y: 0, z: 0 }, rotation: 1 },
     * ])
     */
    function transformDevices(changes: readonly DeviceTransform[]): PlacementResult {
        const ids = changes.map((change) => change.id);
        const invalidIds = changes
            .filter(
                (change, index) =>
                    ids.indexOf(change.id) !== index ||
                    devices.value.filter((d) => d.id === change.id).length !== 1 ||
                    (change.position !== undefined && !positionFinite(change.position)) ||
                    (change.rotation !== undefined && ![0, 1, 2, 3].includes(change.rotation)),
            )
            .map((change) => change.id);
        if (invalidIds.length > 0) {
            return { ok: false, reason: 'invalid', invalidIds };
        }

        const byId = new Map(changes.map((change) => [change.id, change]));
        const before = devices.value.map(cloneDevice);
        const after = before.map((device) => {
            const change = byId.get(device.id);
            if (!change) return device;
            return {
                ...device,
                position: change.position ? { ...change.position } : device.position,
                rotation: change.rotation ?? device.rotation,
            };
        });
        const unchanged = after.every(
            (device, index) =>
                device.rotation === before[index].rotation &&
                device.position.x === before[index].position.x &&
                device.position.y === before[index].position.y &&
                device.position.z === before[index].position.z,
        );
        if (changes.length === 0 || unchanged) {
            return { ok: true };
        }
        const blocked = blockWriteIfInvalid(assessInvolving(after, pipelines.value, new Set(ids)));
        if (blocked) {
            return blocked;
        }

        const moved = changes.some((change) => change.position !== undefined);
        const historyStore = useHistoryStore();
        historyStore.execute({
            id: crypto.randomUUID(),
            type: moved ? HistoryRecordType.MachineMovement : HistoryRecordType.MachineRotation,
            label: `佈局${moved ? '移動' : '旋轉'} ${ids.length} 台設備`,
            execute() {
                devices.value = after.map(cloneDevice);
            },
            undo() {
                devices.value = before.map(cloneDevice);
            },
        });
        return { ok: true };
    }

    /**
     * 一次刪除多台設備，整批一個歷史步驟；管線保留（可變成斷線）。
     * 任一 id 找不到、不唯一或重複列出時整批不刪，回 invalid。
     *
     * @param ids 設備 uid
     */
    function removeDevices(ids: readonly string[]): PlacementResult {
        const invalidIds = ids.filter(
            (id, index) =>
                ids.indexOf(id) !== index || devices.value.filter((d) => d.id === id).length !== 1,
        );
        if (invalidIds.length > 0) {
            return { ok: false, reason: 'invalid', invalidIds };
        }
        if (ids.length === 0) {
            return { ok: true };
        }

        const removed = new Set(ids);
        const before = devices.value.map(cloneDevice);
        const after = before.filter((d) => !removed.has(d.id));
        const historyStore = useHistoryStore();
        historyStore.execute({
            id: crypto.randomUUID(),
            type: HistoryRecordType.MachineDeletion,
            label: `佈局刪除 ${ids.length} 台設備`,
            execute() {
                devices.value = after.map(cloneDevice);
            },
            undo() {
                devices.value = before.map(cloneDevice);
            },
        });
        return { ok: true };
    }

    /**
     * 新增管線；waypoints 須 ≥2 點、座標有限且逐段軸對齊；  \
     * 連線語意依 {@link canConnect}（方向／媒質／單埠單線／自連）；  \
     * 僅當「本管線」引入 overlap 時失敗
     *
     * @param pipeline 待加入管線
     */
    function addPipeline(pipeline: Pipeline): PlacementResult {
        if (!pipeline.id || pipelines.value.some((p) => p.id === pipeline.id)) {
            return {
                ok: false,
                reason: 'invalid',
                invalidIds: pipeline.id ? [pipeline.id] : [],
            };
        }
        if (!pipelineWaypointsValid(pipeline)) {
            return { ok: false, reason: 'invalid', invalidIds: [pipeline.id] };
        }

        const connectCheck = canConnect(
            { media: pipeline.media, waypoints: pipeline.waypoints },
            { devices: devices.value, pipelines: pipelines.value },
        );
        if (!connectCheck.ok) {
            return { ok: false, reason: 'invalid', invalidIds: [pipeline.id] };
        }

        const added = clonePipeline(pipeline);
        const before = pipelines.value.map(clonePipeline);
        const after = [...before, added];
        const result = assessInvolving(devices.value, after, new Set([added.id]));
        if (!result.ok) {
            return result;
        }

        const historyStore = useHistoryStore();
        historyStore.execute({
            id: crypto.randomUUID(),
            type: HistoryRecordType.MachineConnection,
            label: `佈局新增管線 ${added.id}`,
            execute() {
                pipelines.value = after.map(clonePipeline);
            },
            undo() {
                pipelines.value = before.map(clonePipeline);
            },
        });
        return { ok: true };
    }

    /**
     * 刪除管線。找不到或 id 不唯一時回 invalid。
     *
     * @param id 管線 uid
     */
    function removePipeline(id: string): PlacementResult {
        /** 同 id 有多條時刪除會一次砍兩條，語意不明，擋掉 */
        if (pipelines.value.filter((p) => p.id === id).length !== 1) {
            return { ok: false, reason: 'invalid', invalidIds: [id] };
        }

        const before = pipelines.value.map(clonePipeline);
        const after = before.filter((p) => p.id !== id);
        const historyStore = useHistoryStore();
        historyStore.execute({
            id: crypto.randomUUID(),
            type: HistoryRecordType.MachineDisconnection,
            label: `佈局刪除管線 ${id}`,
            execute() {
                pipelines.value = after.map(clonePipeline);
            },
            undo() {
                pipelines.value = before.map(clonePipeline);
            },
        });
        return { ok: true };
    }

    /**
     * 一次刪除選取的設備與管線格，整批一個歷史步驟。
     * 每條管線扣掉被選的格，剩下的連續段各自成為一條管線：第一段沿用原 id，其餘給新 id
     * （新 id 在寫入前產生，redo 結果一致）；全部扣光則整條移除。設備刪除後管線保留（可變成斷線）。
     *
     * 任一設備 id 找不到、不唯一或重複列出，任一管線 id 找不到或不唯一，
     * 或指定的格不在該管線上時，整批不刪，回 invalid（`invalidIds` 列出相關設備或管線 id）。
     * 兩者皆空時 no-op、不進歷史。
     *
     * @param selection 要刪的設備 uid 與管線格
     * @example
     * layout.removeLayoutSelection({
     *     deviceIds: ['a'],
     *     pipelineCells: [{ pipelineId: 'p1', x: 3, y: 0 }],
     * })
     */
    function removeLayoutSelection(selection: LayoutSelectionRemoval): PlacementResult {
        const { deviceIds, pipelineCells } = selection;
        const invalidDeviceIds = deviceIds.filter(
            (id, index) =>
                deviceIds.indexOf(id) !== index ||
                devices.value.filter((d) => d.id === id).length !== 1,
        );
        /** 依管線分組被選的格，同時檢查每格確實在該管線上 */
        const cellsByPipeline = new Map<string, { x: number; y: number }[]>();
        const invalidPipelineIds = new Set<string>();
        for (const cell of pipelineCells) {
            const matches = pipelines.value.filter((p) => p.id === cell.pipelineId);
            const onPipeline =
                matches.length === 1 &&
                pipelineCellsInOrder(matches[0].waypoints).some(
                    (point) => point.x === cell.x && point.y === cell.y,
                );
            if (!onPipeline) {
                invalidPipelineIds.add(cell.pipelineId);
                continue;
            }
            const cells = cellsByPipeline.get(cell.pipelineId) ?? [];
            cells.push({ x: cell.x, y: cell.y });
            cellsByPipeline.set(cell.pipelineId, cells);
        }
        if (invalidDeviceIds.length > 0 || invalidPipelineIds.size > 0) {
            return {
                ok: false,
                reason: 'invalid',
                invalidIds: [...new Set(invalidDeviceIds), ...invalidPipelineIds],
            };
        }
        if (deviceIds.length === 0 && pipelineCells.length === 0) {
            return { ok: true };
        }

        const removedDevices = new Set(deviceIds);
        const devicesBefore = devices.value.map(cloneDevice);
        const devicesAfter = devicesBefore.filter((d) => !removedDevices.has(d.id));
        const pipelinesBefore = pipelines.value.map(clonePipeline);
        /** 受影響的管線就地換成拆出的各段，維持原本的排列順序 */
        const pipelinesAfter = pipelinesBefore.flatMap((pipeline) => {
            const removedCells = cellsByPipeline.get(pipeline.id);
            if (!removedCells) return [pipeline];
            return splitPipelineCells(pipeline.waypoints, removedCells).map(
                (waypoints, index): Pipeline => ({
                    ...pipeline,
                    id: index === 0 ? pipeline.id : crypto.randomUUID(),
                    waypoints,
                }),
            );
        });

        const historyStore = useHistoryStore();
        historyStore.execute({
            id: crypto.randomUUID(),
            type:
                deviceIds.length === 0
                    ? HistoryRecordType.MachineDisconnection
                    : pipelineCells.length === 0
                      ? HistoryRecordType.MachineDeletion
                      : HistoryRecordType.Macro,
            label: `佈局刪除 ${deviceIds.length} 台設備、${pipelineCells.length} 格管線`,
            execute() {
                devices.value = devicesAfter.map(cloneDevice);
                pipelines.value = pipelinesAfter.map(clonePipeline);
            },
            undo() {
                devices.value = devicesBefore.map(cloneDevice);
                pipelines.value = pipelinesBefore.map(clonePipeline);
            },
        });
        return { ok: true };
    }

    /**
     * 從管線的自由端往外延伸一段，可同時接上另一條管線的自由端併成一條；整批一個歷史步驟。
     * 接合後沿用被延伸管線的 id 與在陣列中的位置，被併入的管線刪除；undo 還原兩條原線。
     *
     * 以下情況回 invalid、不寫入：
     * - 任一 id 找不到或不唯一、`mergeWith` 指向自己、兩條媒質不同
     * - 指定的端點接著埠（不是自由端）
     * - `path` 首點不是該端點格、沒有往外多畫任何格、方向相衝（尾接尾、頭接頭）、結果自交
     * - 接合後的整條違反 {@link canConnect}（另一端接埠的方向／媒質／單埠單線）
     *
     * 接合後的整條與其他物件重疊時回 overlap、不寫入（同 {@link addPipeline}）。
     *
     * @param extension 被延伸的管線、端點、新畫的路徑與可選的接合對象
     * @example
     * layout.extendPipeline({
     *     id: 'p1',
     *     at: 'end',
     *     path: [{ x: 4, y: 0, z: 0 }, { x: 4, y: 3, z: 0 }],
     *     mergeWith: { id: 'p2', at: 'start' },
     * })
     */
    function extendPipeline(extension: PipelineExtension): PlacementResult {
        const { id, at, path, mergeWith } = extension;
        const invalid = (ids: string[]): PlacementResult => ({
            ok: false,
            reason: 'invalid',
            invalidIds: ids,
        });
        const target = pipelines.value.filter((p) => p.id === id);
        if (target.length !== 1) return invalid([id]);
        const pipeline = target[0];
        const merged = mergeWith ? pipelines.value.filter((p) => p.id === mergeWith.id) : [];
        if (mergeWith && (mergeWith.id === id || merged.length !== 1)) {
            return invalid([mergeWith.id]);
        }
        const other = merged[0] as Pipeline | undefined;
        if (other && other.media !== pipeline.media) return invalid([id, other.id]);

        /** 端點接著埠時不是自由端：延伸會讓原本的連線斷開，語意不明 */
        const isFree = (pipelineId: string, end: PipelineEnd): boolean => {
            const connection = connections.value.find((c) => c.pipelineId === pipelineId);
            return !(end === 'start' ? connection?.from : connection?.to);
        };
        if (!isFree(id, at)) return invalid([id]);
        if (other && mergeWith && !isFree(other.id, mergeWith.at)) return invalid([other.id]);

        const waypoints = joinPipelinePath(
            pipeline.waypoints,
            at,
            path,
            other && mergeWith ? { waypoints: other.waypoints, at: mergeWith.at } : undefined,
        );
        if (!waypoints) return invalid(other ? [id, other.id] : [id]);
        const joined: Pipeline = { ...clonePipeline(pipeline), waypoints };
        if (!pipelineWaypointsValid(joined)) return invalid([id]);

        /** 原本兩條不算在佈局內，否則會跟自己搶同一個埠 */
        const rest = pipelines.value.filter((p) => p.id !== id && p.id !== other?.id);
        const connectCheck = canConnect(
            { media: joined.media, waypoints: joined.waypoints },
            { devices: devices.value, pipelines: rest },
        );
        if (!connectCheck.ok) return invalid([id]);

        const before = pipelines.value.map(clonePipeline);
        const after = before.flatMap((p) =>
            p.id === id ? [clonePipeline(joined)] : p.id === other?.id ? [] : [p],
        );
        const result = assessInvolving(devices.value, after, new Set([id]));
        if (!result.ok) return result;

        const historyStore = useHistoryStore();
        historyStore.execute({
            id: crypto.randomUUID(),
            type: HistoryRecordType.MachineConnection,
            label: other ? `佈局接合管線 ${id}、${other.id}` : `佈局延伸管線 ${id}`,
            execute() {
                pipelines.value = after.map(clonePipeline);
            },
            undo() {
                pipelines.value = before.map(clonePipeline);
            },
        });
        return { ok: true };
    }

    /**
     * 設定源設備的主要產出物與速率（V16／W1011-A0／C5）。
     *
     * 寫入 {@link PlacedDevice.primaryOutput}／{@link PlacedDevice.sourceRatePerMin}；進歷史。  \
     * 多型態源設備（基礎材料輸出點）同一筆歷史內一併切換 `machineMode`：  \
     * 液氣→`fluid_pipe`、固體→`solid_belt`、清除→刪除（回到 `modes[0]`）（W1102-H1）。  \
     * 未知或同 id 多台時靜默 no-op，且**不**進歷史。
     *
     * @param uid 設備 uid
     * @param itemId 基礎材料 id；傳 `null` 表示清除設定
     * @param ratePerMin 每分鐘產出；省略時預設 30
     */
    function setDevicePrimaryOutput(uid: string, itemId: string | null, ratePerMin?: number): void {
        /** 找不到或同 id 多台時語意不明，靜默離開且不進歷史 */
        if (devices.value.filter((d) => d.id === uid).length !== 1) {
            return;
        }

        const index = devices.value.findIndex((d) => d.id === uid);
        if (index < 0) {
            return;
        }

        const before = devices.value.map(cloneDevice);
        const after = before.map((d, i) => {
            if (i !== index) {
                return d;
            }
            if (itemId === null) {
                const cleared: PlacedDevice = { ...d, position: { ...d.position } };
                delete cleared.primaryOutput;
                delete cleared.sourceRatePerMin;
                syncSourceMachineMode(cleared, null);
                return cleared;
            }
            const updated: PlacedDevice = {
                ...d,
                position: { ...d.position },
                primaryOutput: itemId,
                sourceRatePerMin: ratePerMin ?? 30,
            };
            syncSourceMachineMode(updated, itemId);
            return updated;
        });

        const historyStore = useHistoryStore();
        historyStore.execute({
            id: crypto.randomUUID(),
            type: HistoryRecordType.MachineRecipeChange,
            label: itemId === null ? `清除源產出 ${uid}` : `設定源產出 ${uid} → ${itemId}`,
            execute() {
                devices.value = after.map(cloneDevice);
            },
            undo() {
                devices.value = before.map(cloneDevice);
            },
        });
    }

    return {
        /** 已放置設備（唯讀面） */
        devices: readonly(devices),
        /** 管線（唯讀面） */
        pipelines: readonly(pipelines),
        /** 衍生連線（getter；唯讀面） */
        connections: readonly(connections),
        /**
         * 目前佈局的全部問題（供 L2 對真正重疊／無效 id 畫紅框；唯讀面）
         *
         * invalid 與 overlap 並存時**兩者都回**；見 {@link LayoutIssues}。
         */
        layoutIssues: readonly(layoutIssues),
        /**
         * 覆寫目前佈局（深拷貝）；回傳該快照的**全部**問題（`invalidIds` 與 `conflicts` 並列）。  \
         * 仍會載入快照（讓 L2 能對真正出錯的 id 畫紅框）；進歷史以便 undo。
         *
         * @param snapshot 純資料快照；connections 不在內
         */
        loadSnapshot,
        /**
         * 匯出目前 devices／pipelines（深拷貝；不含 connections）
         */
        toSnapshot,
        /**
         * 新增設備；僅 `invalid` 失敗；重疊仍寫入（POC／E001）
         *
         * @param device 待放置設備
         */
        addDevice,
        /**
         * 刪除設備；管線保留（可變成斷線）。找不到或 id 不唯一時回 invalid。
         *
         * @param id 設備 uid
         */
        removeDevice,
        /**
         * 移動設備；僅 `invalid` 失敗；重疊仍寫入（POC／E001）
         *
         * @param id 設備 uid
         * @param position 新佔格左上角
         */
        moveDevice,
        /**
         * 旋轉已放置設備；原點與管線座標不變；進歷史；重疊仍寫入（POC／E001）
         *
         * @param id 設備 uid
         * @param rotation 目標旋轉步數（0–3）
         * @example
         * const result = layout.rotateDevice('device-id', 1)
         */
        rotateDevice,
        /**
         * 一次改多台設備的位置與旋轉，整批一個歷史步驟（群組移動、群組旋轉、拖曳中旋轉）。
         * 僅 invalid 失敗且整批不寫入；重疊仍寫入；全部未變時 no-op。管線保留原座標。
         *
         * @param changes 各台的新位置與旋轉；省略的欄位維持原值
         */
        transformDevices,
        /**
         * 一次刪除多台設備，整批一個歷史步驟；管線保留。任一 id 不合法時整批不刪。
         *
         * @param ids 設備 uid
         */
        removeDevices,
        /**
         * 新增管線；waypoints 須 ≥2 點、座標有限且逐段軸對齊；  \
         * 僅當「本管線」引入 overlap 時失敗
         *
         * @param pipeline 待加入管線
         */
        addPipeline,
        /**
         * 刪除管線。找不到或 id 不唯一時回 invalid。
         *
         * @param id 管線 uid
         */
        removePipeline,
        /**
         * 一次刪除選取的設備與管線格，整批一個歷史步驟；管線剩下的連續段各自成為一條
         * （第一段沿用原 id）。任一 id 或格不合法時整批不刪；兩者皆空時 no-op。
         *
         * @param selection 要刪的設備 uid 與管線格
         */
        removeLayoutSelection,
        /**
         * 從管線的自由端往外延伸一段，可同時接上另一條管線的自由端併成一條；整批一個歷史步驟。
         * 接合後沿用被延伸管線的 id，被併入的管線刪除。端點接埠、方向相衝、自交或違反
         * {@link canConnect} 時回 invalid；重疊時回 overlap；皆不寫入。
         *
         * @param extension 被延伸的管線、端點、新畫的路徑與可選的接合對象
         */
        extendPipeline,
        /**
         * 設定源設備的主要產出物與速率（V16／W1011-A0／C5）。
         *
         * 寫入 {@link PlacedDevice.primaryOutput}／{@link PlacedDevice.sourceRatePerMin}；進歷史。  \
         * 多型態源設備（基礎材料輸出點）同一筆歷史內一併切換 `machineMode`：  \
         * 液氣→`fluid_pipe`、固體→`solid_belt`、清除→刪除（回到 `modes[0]`）（W1102-H1）。  \
         * 未知或同 id 多台時靜默 no-op，且**不**進歷史。
         *
         * @param uid 設備 uid
         * @param itemId 基礎材料 id；傳 `null` 表示清除設定
         * @param ratePerMin 每分鐘產出；省略時預設 30
         */
        setDevicePrimaryOutput,
    };
});
