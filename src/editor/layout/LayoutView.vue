<script setup lang="ts">
import { computed, onBeforeUnmount, onScopeDispose, ref, watch } from 'vue';
import { useElementSize, useEventListener, useRafFn } from '@vueuse/core';
import { useGridViewport } from './useGridViewport';
import { registerViewportControls } from './viewportControls';
import { groupPivotCell, memberBounds, transformGroup, type GroupMember } from './groupTransform';
import { isTypingTarget, onComboTriggered, useComboHeld } from '@/composables/useKeybinding';
import { getMachineById } from '@/data/machines';
import GridCanvas from '@/editor/layout/GridCanvas.vue';
import { usePlacementIntent } from '@/editor/toolbar/usePlacementIntent';
import { useLayoutStore } from '@/store/layoutStore';
import { useCanvasStore } from '@/store/canvasStore';
import { useEditorStore } from '@/store/editorStore';
import { useFlowStore } from '@/store/flowStore';
import { useKeybindingStore } from '@/store/keybindingStore';
import { useValidationStore } from '@/store/validationStore';
import type { Rotation } from '@/types/editor';
import { devicesOutsideBase } from '@/utils/layout/devicesOutsideBase';
import type { Position } from '@/types/euclideanSpace';
import { assessInvolving, canPlaceDevice } from '@/utils/layout/placementCheck';
import { getDeviceOccupiedCells } from '@/utils/layout/deviceOccupancy';
import { deviceSizeFromMachine, toDeviceFootprint } from '@/utils/layout/toFootprint';
import { hitTestPortAt, type PortHitResult } from '@/utils/layout/portHitTest';
import { collectPortAnchors } from '@/utils/layout/portAnchorIndex';
import type { Direction, PipelineEndDirections } from '@/utils/layout/pipelineTiles';
import type {
    Pipeline,
    PipelineCellRef,
    PipelineEnd,
    PipelineExtension,
    PortDirection,
    PortRef,
} from '@/types/layout';
import { compressCells, pipelineCellsInOrder } from '@/utils/layout/pipelineSplit';
import { joinPipelinePath } from '@/utils/layout/pipelineJoin';
import type { PortMedia, PortSide } from '@/types/machine';
import { getMachineMode, type PortDef } from '@/types/machine';
import { portPointOnMachine, resolveDisplayGrid, rotatePort } from '@/utils/portUtils';
import { canConnect, describeConnectFailure } from '@/utils/layout/connectRules';
import {
    buildConnectionWaypoints,
    buildGapConnectionWaypoints,
    type ConnectionDeviceBounds,
} from '@/utils/layout/connectionWaypoints';

/** 指標手勢僅保存本地快照，不持有可寫的 store 設備參考 */
interface CanvasGesture {
    /**
     * 按下時固定的互動種類，避免快捷鍵先放開後變成落子；`select` 為右鍵框選，
     * `draw` 為 E／Q 畫線模式中的自由畫線
     */
    kind: 'pan' | 'background' | 'device' | 'connection' | 'select' | 'draw';
    /** 唯一可更新此手勢的指標 */
    pointerId: number;
    /** 起始按鍵，避免同一滑鼠的其他按鍵釋放時提早提交 */
    button: number;
    /** 接收捕捉的元素；一般左鍵保留 SVG 的 click 路徑 */
    captureTarget: Element;
    /** 按下時的螢幕 X 座標，供像素門檻判斷 */
    startX: number;
    /** 按下時的螢幕 Y 座標，供像素門檻判斷 */
    startY: number;
    /** 上次平移已消費的螢幕 X 座標 */
    lastX: number;
    /** 上次平移已消費的螢幕 Y 座標 */
    lastY: number;
    /** 抓取當下的游標格，與設備原點不同 */
    startCell: Position;
    /** 是否已跨過門檻；回起點後仍維持拖曳身分 */
    moved: boolean;
    /** 設備實例識別；非設備手勢為 null */
    deviceId: string | null;
    /** 一起被拿起的設備快照（群組拖曳時為整組，否則只有按住的那台）；非設備手勢為空陣列 */
    members: readonly GroupMember[];
    /** 拖曳中按旋轉鍵累積的順時針 90 度次數 */
    rotationSteps: number;
    /** 最近一次換算到的游標格；按旋轉鍵時用它重算預覽 */
    lastCell: Position;
    /**
     * 在設備內按到埠熱區時暫存的埠：跨過拖曳門檻時移動方向朝埠的外側就改為拉線，
     * 其他方向照常拖設備；未移動放開為選取設備。其他情況為 null。
     */
    pendingPort: PortHitResult | null;
    /** 按在空白（無埠、無設備）但有管線的格時，該格最上層的管線；未拖動放開時選取整條 */
    pipelineId: string | null;
}

/** 單轉角折線先走的軸 */
type BendAxis = 'x' | 'y';

/** 右鍵框選範圍（格，含邊界格） */
interface SelectionBox {
    /** 左上角格 X */
    x: number;
    /** 左上角格 Y */
    y: number;
    /** 寬（格） */
    width: number;
    /** 高（格） */
    height: number;
}

/** 由 MainLayout 保存單選身分，容器只消費同一份選取資料，不另建旋轉目標。 */
const props = withDefaults(
    defineProps<{
        /** 目前選取的已放置設備；空值時旋轉快捷鍵不執行任何操作。 */
        readonly selectedDeviceId?: string | null;
    }>(),
    { selectedDeviceId: null },
);

/** 提供主畫面唯讀佈局資料及高階快照載入操作 */
const layoutStore = useLayoutStore();
/** 基地選擇僅決定框線與視覺錯誤，不影響放置 action */
const canvasStore = useCanvasStore();
/** 消費頂欄與既有空白鍵快捷鍵共用的工具狀態 */
const editorStore = useEditorStore();
/** 快捷鍵設定面板開啟時暫停旋轉，避免錄製鍵位期間改動佈局。 */
const keybindingStore = useKeybindingStore();
/** 讀取目前藍圖的驗證結果，供畫布顯示設備警示。 */
const validationStore = useValidationStore();
/** 同一台設備有多筆警示時，保留其標示直到相關警示全數解除。 */
const alertedDeviceIds = computed(
    () => new Set(validationStore.alerts.flatMap(({ relatedDeviceUids }) => relatedDeviceUids)),
);
/** 引擎結果的全場供電與耗電加總，供缺電標示使用 */
const flowStore = useFlowStore();
/**
 * 全場總供電小於總耗電時，所有耗電設備（機型 `power > 0`）標為缺電。
 * 只做全場比較，不判斷個別設備是否在供電範圍內（工單指定，不新增電力偵測器）。
 */
const unpoweredDeviceIds = computed(() => {
    if (flowStore.totalPowerSupply >= flowStore.totalPowerDemand) return new Set<string>();
    return new Set(
        layoutStore.devices
            .filter((device) => (getMachineById(device.machineType)?.power ?? 0) > 0)
            .map((device) => device.id),
    );
});
/** 將單選事件交給上層；選取資料的保存由 MainLayout 負責 */
const emit = defineEmits<{
    /** 一般左鍵未拖動時選取設備，空白點擊清除選取 */
    'select-device': [id: string | null];
}>();
/**
 * 出界設備清單，交由 L1 的 devicesOutsideBase 判定，L2 不另算出界幾何。
 * 僅供視覺 Error；不混入 canPlaceDevice 的重疊／無效資料拒絕規則。
 */
const outsideDeviceIds = computed(() =>
    devicesOutsideBase(displayDevices.value, canvasStore.baseRegion),
);

/**
 * 將 L1 衍生連線中的空端點映射為展示 props；斷線本身合法，不新增驗證錯誤。
 * 每次設備或管線改變時自動重算，重新接上即移除圖示，不寫 store 或歷史。
 */
const disconnectedPipelineEnds = computed(() => {
    /** 以管線識別取得未連接端的既有位置，避免在展示層重新解析連線。 */
    const pipelineById = new Map(layoutStore.pipelines.map((pipeline) => [pipeline.id, pipeline]));
    return layoutStore.connections.flatMap((connection) => {
        /** 過期連線或空路徑不產生沒有座標的圖示。 */
        const pipeline = pipelineById.get(connection.pipelineId);
        if (!pipeline) return [];
        /** 來源與目標各自檢查；一端斷線一個圖示，兩端斷線則各顯示一個。 */
        const ends = [
            { endpoint: 'from' as const, port: connection.from, position: pipeline.waypoints[0] },
            {
                endpoint: 'to' as const,
                port: connection.to,
                position: pipeline.waypoints[pipeline.waypoints.length - 1],
            },
        ];
        return ends.flatMap((end) => {
            if (
                end.port !== null ||
                !end.position ||
                !Number.isFinite(end.position.x) ||
                !Number.isFinite(end.position.y)
            )
                return [];
            return [
                {
                    pipelineId: pipeline.id,
                    endpoint: end.endpoint,
                    media: pipeline.media,
                    position: { ...end.position },
                },
            ];
        });
    });
});

/** 畫布容器與其實際像素尺寸，隨主畫面布局重新量測 */
const container = ref<HTMLElement | null>(null);
/** 容器內容尺寸，不將設備或基地大小當成視窗大小 */
const { width, height } = useElementSize(container);

/** 單一視窗狀態；只影響顯示，不進入 history */
const { offset, zoom, cellSize, minZoom, maxZoom, panBy, zoomAt, zoomBy, reset, screenToCell } =
    useGridViewport();

/**
 * 把視角控制登記給頂欄（縮放滑桿以畫布中心為錨點、重置視角）；卸載時撤銷。
 * 錨點用 viewBox 像素，與滾輪縮放一致。
 */
onScopeDispose(
    registerViewportControls({
        zoom,
        minZoom,
        maxZoom,
        setZoom: (nextZoom) => zoomAt({ x: width.value / 2, y: height.value / 2 }, nextZoom),
        reset,
    }),
);
/** 是否正在平移，供容器顯示拖曳游標 */
const panning = ref(false);
/** 手勢門檻以 CSS px 計，不受縮放或格子大小影響 */
const DRAG_THRESHOLD_SQUARED = 16;
/** 拖曳設備的本地預覽（群組拖曳時為多台）；只有正常放開才交由高階 action 提交 */
const deviceDragPreview = ref<
    | readonly {
          /** 被拿起設備的實例識別 */
          readonly deviceId: string;
          /** 尚未提交的顯示格位置 */
          readonly position: Readonly<Position>;
          /** 尚未提交的旋轉步數 */
          readonly rotation: Rotation;
      }[]
    | null
>(null);
/**
 * 畫面上的設備：拿起中的設備換成預覽位置與旋轉，其餘照 store。
 * 出界判定與埠點都依此計算，拖曳中就能看到結果。
 */
const displayDevices = computed(() => {
    const preview = new Map(
        (deviceDragPreview.value ?? []).map((entry) => [entry.deviceId, entry]),
    );
    if (preview.size === 0) return layoutStore.devices;
    return layoutStore.devices.map((device) => {
        const entry = preview.get(device.id);
        return entry ? { ...device, position: entry.position, rotation: entry.rotation } : device;
    });
});
/**
 * L2 消費機型與 L1 埠幾何，映射成展示層所需的 plain props。
 * 拖設備時使用本地預覽位置與旋轉；埠邊心與 hitTestPortAt 使用相同既有工具。
 */
const renderedPorts = computed(() =>
    displayDevices.value.flatMap((device) => {
        /** 未知機型不產生假埠，保持與 L1 命中函式相同的略過行為。 */
        const machine = getMachineById(device.machineType);
        if (!machine) return [];
        /** displayDevices 已換上拖曳預覽的位置 */
        const position = device.position;
        /** 埠列表必須取自設備目前 mode，不能固定使用第一種型態。 */
        const mode = getMachineMode(machine, device.machineMode);
        /** 繪製尺寸與旋轉後邊心共用 L1 的座標契約。 */
        const display = resolveDisplayGrid(machine.width, machine.height, device.rotation);
        /**
         * 將同方向的 PortDef 映射為 plain props，索引仍對應原 mode 陣列。
         * @param ports 目前 mode 的輸入或輸出列表
         * @param portType 所屬方向，作為 PortRef 的一部分
         * @returns 含穩定鍵、媒質及世界連續格座標的埠點
         * @example
         * const inputs = portsFor(mode.input_ports, 'input');
         */
        const portsFor = (ports: readonly PortDef[], portType: PortDirection) =>
            ports.map((port, portIndex) => {
                /** L2 只呼叫共用旋轉函式，不另寫第三套埠定位算法。 */
                const rotated = rotatePort(
                    port.side,
                    port.offset,
                    machine.width,
                    machine.height,
                    device.rotation,
                );
                /** 視覺邊心與熱區圓心同源，與儲存用的外側錨點不同。 */
                const point = portPointOnMachine(
                    rotated.side,
                    rotated.offset,
                    display.widthCells,
                    display.heightCells,
                );
                return {
                    key: `${device.id}-${portType}-${portIndex}`,
                    deviceId: device.id,
                    portType,
                    portIndex,
                    media: port.media,
                    x: position.x + point.x,
                    y: position.y + point.y,
                };
            });
        return [...portsFor(mode.input_ports, 'input'), ...portsFor(mode.output_ports, 'output')];
    }),
);
/**
 * 畫面上要畫出的埠圓點；命中判斷仍用完整的 `renderedPorts`。
 * 設計稿 `3650:132` 的設備只以邊緣箭頭表示方向、不畫埠點：
 * 拉線或畫線中全部顯示供對準，平時只顯示游標所在設備的埠，保留「從埠拉線」的提示。
 */
const visiblePorts = computed(() => {
    if (connectionPreview.value || lineDraft.value) return renderedPorts.value;
    const pointer = placementPointer.value;
    if (!pointer) return [];
    const cell = pointerCell(pointer);
    const hovered = cell ? deviceAt(cell) : undefined;
    return hovered ? renderedPorts.value.filter((port) => port.deviceId === hovered.id) : [];
});
/** 埠所在邊 → 出埠的行進方向（y 向下為正） */
const SIDE_OUTWARD: Readonly<Record<PortDef['side'], Direction>> = {
    top: { x: 0, y: -1 },
    right: { x: 1, y: 0 },
    bottom: { x: 0, y: 1 },
    left: { x: -1, y: 0 },
};

/**
 * 埠在畫布上朝外的方向（已套用設備旋轉）。
 * @param ref 埠身分
 * @returns 找不到設備、機型或埠時為 undefined
 */
function portOutward(ref: PortRef): Direction | undefined {
    const device = layoutStore.devices.find((entry) => entry.id === ref.deviceId);
    const machine = device ? getMachineById(device.machineType) : undefined;
    if (!device || !machine) return undefined;
    const mode = getMachineMode(machine, device.machineMode);
    const port = (ref.portType === 'input' ? mode.input_ports : mode.output_ports)[ref.portIndex];
    if (!port) return undefined;
    /** 與埠點同一套旋轉換算 */
    const { side } = rotatePort(
        port.side,
        port.offset,
        machine.width,
        machine.height,
        device.rotation,
    );
    return SIDE_OUTWARD[side];
}

/**
 * 每條管線兩端接到的埠方向，交給 PipelineShape 決定端點格要畫直線或彎道。
 * 起點沿埠朝外方向出埠；終點是進埠，方向為終點埠朝外的反向。
 */
const pipelineEnds = computed(() => {
    const result = new Map<string, PipelineEndDirections>();
    for (const connection of layoutStore.connections) {
        const start = connection.from ? portOutward(connection.from) : undefined;
        const outward = connection.to ? portOutward(connection.to) : undefined;
        /** 用 0 − 值而非負號，避免 -0 */
        const end = outward ? { x: 0 - outward.x, y: 0 - outward.y } : undefined;
        if (start || end) result.set(connection.pipelineId, { start, end });
    }
    return result;
});
/** 抑制設備點擊及拖曳產生的落子 click，直到下次有效左鍵按下 */
let suppressPlacementClick = false;
/** 當前手勢的本地快照；結束時先清空再釋放捕捉，避免重入 */
let drag: CanvasGesture | null = null;

/** 游標命中的埠只供畫面回饋；不保存到佈局或操作歷史。 */
const hoveredPort = ref<PortHitResult | null>(null);
/**
 * 無手勢時最後的游標螢幕座標，供拿取預覽換算格子；離開畫布或開始手勢時清空。
 * 保存螢幕座標而非格子，滾輪縮放或鍵盤平移後預覽會跟著重算。
 */
const placementPointer = ref<{
    /** 最近指標的 CSS X 座標 */
    clientX: number;
    /** 最近指標的 CSS Y 座標 */
    clientY: number;
} | null>(null);
/**
 * 尚未完成的連線只保存來源埠與最後 CSS 指標位置。
 * 保存螢幕座標讓鍵盤平移或縮放後可重新換算，避免目標與預覽使用舊格座標。
 */
const connectionDraft = ref<{
    /** 按下時命中的來源；提交時仍須檢查此埠是否存在。 */
    source: PortHitResult;
    /** 最近指標的 CSS X 座標。 */
    clientX: number;
    /** 最近指標的 CSS Y 座標。 */
    clientY: number;
    /** 本地識別供碰撞預檢，直到合法放開才成為正式管線。 */
    pipelineId: string;
} | null>(null);
/**
 * E／Q 畫線模式的媒質；null 為一般模式。只在本畫布使用，不進 store。
 * 同鍵再按離開、另一鍵切換，Esc 也可離開；工具列拿取機器時自動離開。
 */
const drawMedia = ref<PortMedia | null>(null);
/**
 * 畫線模式中拖曳的自由線草稿；保存螢幕座標，平移或縮放後重新換算終點格。
 * 放開時才以 `addPipeline` 提交，取消不寫 store。
 */
const lineDraft = ref<{
    /** 按下時的畫線媒質，拖曳中切換模式不影響本條 */
    media: PortMedia;
    /**
     * 已固定的路徑（含起點、z 已依媒質設定）：首點為起點格（按在同媒質輸出埠熱區時為該埠的外側錨點），
     * 之後每按一次旋轉鍵就把游標格接上成為新的轉折點。
     */
    fixed: Position[];
    /** 起點吸附的輸出埠；預覽從該埠圓點起線。未吸附為 null */
    startPort: PortRef | null;
    /** 按在同媒質管線的自由端起拖時為該線與端點，放開時延伸它；一般畫線為 null */
    extend: { id: string; at: PipelineEnd } | null;
    /** 最近指標的 CSS X 座標 */
    clientX: number;
    /** 最近指標的 CSS Y 座標 */
    clientY: number;
    /** 目前這段開始時（按下或上一個轉折點）的 CSS X 座標，用來判定本段先走哪一軸 */
    legStartX: number;
    /** 目前這段開始時的 CSS Y 座標 */
    legStartY: number;
    /** 本段跨過拖曳門檻時位移較大的軸，決定先走哪一軸；未跨門檻為 null */
    firstAxis: BendAxis | null;
    /** 本地識別供碰撞預檢，提交後成為正式管線 id */
    pipelineId: string;
} | null>(null);
/**
 * 本次從埠拉線手勢中按旋轉鍵翻轉轉角的狀態（先橫後直 ↔ 先直後橫）；
 * 每次按下開始新手勢時歸 false。畫線模式改用轉折點，不讀此值。
 */
const bendFlipped = ref(false);
/** 非彈窗回饋，顯示 L1 拒絕原因；下一次手勢開始時清除。 */
const connectionFeedback = ref<string | null>(null);
/** 旋轉被 L1 拒絕時的非彈窗回饋，下一次指標操作或旋轉時清除。 */
const rotationFeedback = ref<string | null>(null);
/**
 * 狀態文字統一交由展示層顯示，L2 不新增樣式或重複提示元件。
 * 拉線中翻轉轉角被擋下時，候選路徑的提示排在拒絕原因之後。
 */
const canvasFeedback = computed(
    () =>
        rotationFeedback.value ??
        connectionFeedback.value ??
        connectionCandidate.value?.notice ??
        null,
);
/** 畫線模式中的操作提示（中性樣式，與錯誤回饋分開顯示），含延伸與轉折點的用法；一般模式為 null */
const drawModeHint = computed(() => {
    const media = drawMedia.value;
    if (!media) return null;
    const combo = keybindingStore.resolvedCombo(media === 'belt' ? 'drawBelt' : 'drawPipe');
    const rotateCombo = keybindingStore.resolvedCombo('rotateDevice');
    return `${media === 'belt' ? '傳送帶' : '管道'}模式：拖曳畫線，從線端拖曳可延伸（${rotateCombo} 在游標處加轉折點），再按 ${combo} 或 Esc 結束`;
});

/**
 * 右鍵框選出的多台設備（兩台以上才存在；框到一台時改走 MainLayout 的單選）。
 * 只在本畫布使用，不建 store（週總表：本週不建多選 store）；單選出現時清空。
 */
const groupSelection = ref<ReadonlySet<string>>(new Set());
/** 右鍵拖曳中的框選範圍；放開或取消時清空 */
const selectionBox = ref<SelectionBox | null>(null);
/**
 * 選取的管線格：左鍵單擊管線選整條，右鍵框選只選框到的格。鍵為「管線 id:x,y」。
 * 只在本畫布使用，不建 store；刪除時交給 L1 `removeLayoutSelection`。
 */
const pipelineSelection = ref<ReadonlyMap<string, PipelineCellRef>>(new Map());

/** 每條管線依路徑順序展開的格；管線改變時重算，供命中、框選與選取有效性檢查共用 */
const pipelineCellIndex = computed(() =>
    layoutStore.pipelines.map((pipeline) => ({
        pipeline,
        cells: pipelineCellsInOrder(pipeline.waypoints),
    })),
);

/**
 * 管線格選取的比對鍵。
 * @param cell 管線格
 * @returns 「管線 id:x,y」
 */
function pipelineCellKey(cell: PipelineCellRef): string {
    return `${cell.pipelineId}:${cell.x},${cell.y}`;
}

/**
 * 把管線格清單轉成選取狀態（重複的格只留一筆）。
 * @param cells 要選取的管線格
 * @returns 新的選取 Map
 */
function toPipelineSelection(cells: Iterable<PipelineCellRef>): Map<string, PipelineCellRef> {
    return new Map([...cells].map((cell) => [pipelineCellKey(cell), cell]));
}

/**
 * 游標格上的管線：同格有管道與傳送帶時取上層的管道，同媒質則取後畫（較上層）的那條。
 * @param position 游標所在格
 * @returns 管線 id；該格沒有管線時為 null
 */
function pipelineAt(position: Position): string | null {
    const hits = pipelineCellIndex.value
        .filter(({ cells }) => cells.some((cell) => cell.x === position.x && cell.y === position.y))
        .map(({ pipeline }) => pipeline);
    const top = [...hits].reverse().find((pipeline) => pipeline.media === 'pipe') ?? hits.at(-1);
    return top?.id ?? null;
}

/**
 * 一條管線的全部格。
 * @param pipelineId 管線 id
 * @returns 管線格；找不到管線時為空陣列
 */
function pipelineCellsOf(pipelineId: string): PipelineCellRef[] {
    const entry = pipelineCellIndex.value.find(({ pipeline }) => pipeline.id === pipelineId);
    return (entry?.cells ?? []).map((cell) => ({ pipelineId, x: cell.x, y: cell.y }));
}

/**
 * 框選範圍內的管線格（每條管線只取框到的格）。
 * @param box 框選範圍（格，含邊界格）
 * @returns 管線格，依管線順序
 */
function pipelineCellsInBox(box: SelectionBox): PipelineCellRef[] {
    return pipelineCellIndex.value.flatMap(({ pipeline, cells }) =>
        cells
            .filter(
                (cell) =>
                    cell.x >= box.x &&
                    cell.x < box.x + box.width &&
                    cell.y >= box.y &&
                    cell.y < box.y + box.height,
            )
            .map((cell) => ({ pipelineId: pipeline.id, x: cell.x, y: cell.y })),
    );
}

/** 仍有效的選取格：管線被刪除、復原或改道後已不在線上的格自動排除 */
const validPipelineSelection = computed(() => {
    const current = toPipelineSelection(
        pipelineCellIndex.value.flatMap(({ pipeline }) => pipelineCellsOf(pipeline.id)),
    );
    return [...pipelineSelection.value.values()].filter((cell) =>
        current.has(pipelineCellKey(cell)),
    );
});

/**
 * 畫面上以藍色方塊標示的管線格（平面座標去重）：框選中顯示框內格，否則為目前選取。
 */
const highlightedPipelineCells = computed(() => {
    const cells = selectionBox.value
        ? pipelineCellsInBox(selectionBox.value)
        : validPipelineSelection.value;
    return [...new Map(cells.map((cell) => [`${cell.x},${cell.y}`, cell])).values()].map(
        (cell) => ({ x: cell.x, y: cell.y }),
    );
});

/** 外部改為單選某台時，結束群組選取 */
watch(
    () => props.selectedDeviceId,
    (id) => {
        if (id) groupSelection.value = new Set();
    },
);

/**
 * 把 store 的設備轉成群組變換用的快照。
 * @param device store 中的設備
 * @returns 機型查不到時為 null（無法得知尺寸）
 */
function toGroupMember(device: (typeof layoutStore.devices)[number]): GroupMember | null {
    const machine = getMachineById(device.machineType);
    if (!machine) return null;
    return {
        id: device.id,
        position: { ...device.position },
        rotation: device.rotation,
        width: machine.width,
        height: machine.height,
    };
}

/**
 * 依 id 取得仍存在的設備快照；已刪除或機型不明的略過。
 * @param ids 設備 id
 * @returns 群組成員快照，依 store 順序
 */
function membersOf(ids: Iterable<string>): GroupMember[] {
    const wanted = new Set(ids);
    return layoutStore.devices.flatMap((device) => {
        if (!wanted.has(device.id)) return [];
        const member = toGroupMember(device);
        return member ? [member] : [];
    });
}

/** 目前群組中仍存在的設備快照；設備被刪或復原後自動排除 */
const groupMembers = computed(() => membersOf(groupSelection.value));

/**
 * 實際佔格與框選範圍有交集的設備 id。
 * @param box 框選範圍（格，含邊界格）
 * @returns 依 store 順序排列的 id
 */
function devicesInBox(box: SelectionBox): string[] {
    return membersOf(layoutStore.devices.map((device) => device.id))
        .filter((member) => {
            const bounds = memberBounds(member);
            return (
                bounds.left < box.x + box.width &&
                bounds.right > box.x &&
                bounds.top < box.y + box.height &&
                bounds.bottom > box.y
            );
        })
        .map((member) => member.id);
}

/** 畫面上以藍框標示的設備：框選中顯示框內設備，否則為群組或單選 */
const highlightedDeviceIds = computed<ReadonlySet<string>>(() => {
    if (selectionBox.value) return new Set(devicesInBox(selectionBox.value));
    if (groupMembers.value.length > 0)
        return new Set(groupMembers.value.map((member) => member.id));
    return new Set(props.selectedDeviceId ? [props.selectedDeviceId] : []);
});

/**
 * 套用框選結果：一台交給上層單選（顯示資訊卡），多台留在本地群組，零台清空。
 * @param ids 框到的設備 id
 */
function applyBoxSelection(ids: readonly string[]): void {
    if (ids.length === 1) {
        groupSelection.value = new Set();
        emit('select-device', ids[0]);
        return;
    }
    groupSelection.value = new Set(ids);
    emit('select-device', null);
}

/**
 * 依目前拖曳狀態重算拿起設備的預覽：先繞按住的那格旋轉，再跟著游標平移，
 * 因此旋轉後按住的格仍在游標下。
 * @param cell 目前游標格
 */
function updateDevicePreview(cell: Position): void {
    if (!drag || drag.kind !== 'device' || drag.members.length === 0) return;
    drag.lastCell = cell;
    deviceDragPreview.value = transformGroup(drag.members, {
        dx: cell.x - drag.startCell.x,
        dy: cell.y - drag.startCell.y,
        steps: drag.rotationSteps,
        pivot: drag.startCell,
    }).map((placement) => ({
        deviceId: placement.id,
        position: placement.position,
        rotation: placement.rotation,
    }));
}

/**
 * 使用既有可設定快捷鍵（預設 R）順時針旋轉 90 度：
 * - 按住左鍵拖設備時：轉手上的設備（群組則整組繞按住的格轉），放開時與位移一起提交
 * - 從埠拉線中：翻轉折線轉角（先橫後直 ↔ 先直後橫）
 * - E／Q 畫線中：在游標格加轉折點，之後從該格繼續畫
 * - 工具列拿取中：轉拿取預覽，落子時套用（游標格仍為左上角）
 * - 有框選群組時：整組繞外框中心旋轉，一次歷史
 * - 否則旋轉單選的設備（左上角不動，沿用原行為）
 * 平移與設定面板期間不執行，輸入框過濾由共用鍵盤層負責。
 * 實際變更只呼叫 L1 高階 action，由 L1 自行建立 Command 與歷史。
 */
onComboTriggered(
    'rotateDevice',
    () => {
        if (editorStore.activeTool === 'pan' || keybindingStore.isSettingsPanelOpen) return;
        if (drag) {
            /** 從埠拉線中：翻轉轉角，提交時沿用翻轉後的路徑 */
            if (drag.kind === 'connection') {
                bendFlipped.value = !bendFlipped.value;
                return;
            }
            /** 畫線中：在游標格加轉折點 */
            if (drag.kind === 'draw') {
                addDrawBend();
                return;
            }
            if (drag.kind !== 'device') return;
            /** 按住未移動時也算拖曳，放開才提交，不會變成點選 */
            drag.rotationSteps += 1;
            drag.moved = true;
            suppressPlacementClick = true;
            updateDevicePreview(drag.lastCell);
            return;
        }
        /** 工具列拿取中：只轉預覽，落子時套用 */
        if (armedMachineId.value) {
            placementRotation.value = ((placementRotation.value + 1) % 4) as Rotation;
            return;
        }
        rotationFeedback.value = null;
        connectionFeedback.value = null;
        if (groupMembers.value.length > 1) {
            const members = groupMembers.value;
            const placements = transformGroup(members, {
                dx: 0,
                dy: 0,
                steps: 1,
                pivot: groupPivotCell(members),
            });
            const result = layoutStore.transformDevices(placements);
            if (!result.ok) rotationFeedback.value = '設備目前無法旋轉';
            return;
        }
        /** 以目前選取 id 查詢真實設備，設備已移除時不操作其他實例。 */
        const device = layoutStore.devices.find((entry) => entry.id === props.selectedDeviceId);
        if (!device) return;
        /** Rotation 只允許四種離散值，尺寸與埠換算仍由既有工具處理。 */
        const rotation = ((device.rotation + 1) % 4) as Rotation;
        /** 使用 #79 的 L1 action；重疊仍寫入並由 layoutIssues 標示，不在 L2 阻擋。 */
        const result = layoutStore.rotateDevice(device.id, rotation);
        if (!result.ok) rotationFeedback.value = '設備目前無法旋轉';
    },
    { preventDefault: true },
);

/**
 * 刪除目前選取的設備與管線格，成功後清除選取。
 * - 有選取的管線格時：連同選取的設備（群組或單選）交給 L1 `removeLayoutSelection`，一次歷史；
 *   管線剩下的格由 L1 拆成多條
 * - 只有設備時：框選群組整組一次刪除，否則刪單選的那台；管線由 L1 保留為斷線
 * 拖曳、拉線、平移工具與設定面板期間不執行。
 * @example
 * deleteSelection();
 */
function deleteSelection(): void {
    if (drag || editorStore.activeTool === 'pan' || keybindingStore.isSettingsPanelOpen) return;
    const pipelineCells = validPipelineSelection.value;
    if (pipelineCells.length > 0) {
        rotationFeedback.value = null;
        connectionFeedback.value = null;
        /** 單選的設備已被移除時不一起送出，避免整批被 L1 判為 invalid */
        const singleId = layoutStore.devices.find(
            (entry) => entry.id === props.selectedDeviceId,
        )?.id;
        const deviceIds =
            groupMembers.value.length > 1
                ? groupMembers.value.map((member) => member.id)
                : singleId
                  ? [singleId]
                  : [];
        const result = layoutStore.removeLayoutSelection({ deviceIds, pipelineCells });
        if (!result.ok) return;
        pipelineSelection.value = new Map();
        groupSelection.value = new Set();
        if (deviceIds.length > 0) emit('select-device', null);
        return;
    }
    if (groupMembers.value.length > 1) {
        rotationFeedback.value = null;
        connectionFeedback.value = null;
        const result = layoutStore.removeDevices(groupMembers.value.map((member) => member.id));
        if (result.ok) groupSelection.value = new Set();
        return;
    }
    /** 以目前選取 id 查詢真實設備，設備已移除時不操作 */
    const device = layoutStore.devices.find((entry) => entry.id === props.selectedDeviceId);
    if (!device) return;
    rotationFeedback.value = null;
    connectionFeedback.value = null;
    /** L1 高階 action 自行建立 Command 與歷史，L2 不直接改 devices */
    const result = layoutStore.removeDevice(device.id);
    if (result.ok) emit('select-device', null);
}

/** 可設定的刪除鍵（預設 Delete），沿用既有 `deleteSelection` 動作 */
onComboTriggered('deleteSelection', deleteSelection, { preventDefault: true });

/**
 * Backspace 固定也能刪除，不受鍵位設定影響（比照 `useShortcuts` 的固定 Escape）。
 * 輸入框內打字、長按重複與帶修飾鍵時不觸發，避免誤刪。
 */
useEventListener(window, 'keydown', (event: KeyboardEvent) => {
    if (
        event.key !== 'Backspace' ||
        event.repeat ||
        event.ctrlKey ||
        event.altKey ||
        event.metaKey ||
        event.shiftKey ||
        isTypingTarget()
    )
        return;
    event.preventDefault();
    deleteSelection();
});

/**
 * 比對 PortRef 的完整身分，避免同設備不同埠被視為同一個端點。
 * @param a 從命中或連線解析取得的埠，可為空
 * @param b 使用者選取的埠
 * @returns 三個識別欄位皆相符時為 true；空值為 false
 * @example
 * samePort(targetPort.value, { deviceId: 'dst', portType: 'input', portIndex: 0 });
 */
function samePort(a: Readonly<PortRef> | null | undefined, b: Readonly<PortRef>): boolean {
    return a?.deviceId === b.deviceId && a.portType === b.portType && a.portIndex === b.portIndex;
}

/** 外側錨點由既有 L1 展開，不在互動層重寫旋轉或格點算法。 */
const portAnchors = computed(() => collectPortAnchors(layoutStore.devices));

/**
 * 從 L2 已映射的埠 props 取得視覺邊心，讓預覽與正式埠點完全同源。
 * 儲存端點仍由 portAnchors 提供，不能以此連續座標提交。
 * @param port 已命中的埠身分
 * @returns 世界連續格座標；設備或埠已不存在時回 null
 * @example
 * const start = visualPortPoint({ deviceId: 'src', portType: 'output', portIndex: 1 });
 */
function visualPortPoint(port: Readonly<PortRef>) {
    /** 埠消失或 mode 移除該索引時回 null，預覽不建立假端點。 */
    const point = renderedPorts.value.find((entry) => samePort(entry, port));
    return point ? { x: point.x, y: point.y } : null;
}

/** 目標每次隨游標與 viewport 重算，空白或畫布外不會吸附最近埠。 */
const targetPort = computed(() =>
    connectionDraft.value ? portAt(connectionDraft.value, 'input') : null,
);

/**
 * 取得端點設備在畫面上的整數格範圍，供固定折線選擇兩設備間的空隙。
 * 旋轉後尺寸只消費 L1 工具；不自行判定碰撞或規劃繞障路徑。
 * @param deviceId 來源或目標設備識別
 * @returns 含邊界格的 xy 範圍；設備或機型不存在時回 null
 * @example
 * const sourceBounds = connectionDeviceBounds('src');
 */
function connectionDeviceBounds(deviceId: string): ConnectionDeviceBounds | null {
    /** 提交候選依目前 store 查詢，不沿用起拖前的過期位置。 */
    const device = layoutStore.devices.find((entry) => entry.id === deviceId);
    if (!device) return null;
    /** 未知機型不能推導出可安全使用的空隙。 */
    const machine = getMachineById(device.machineType);
    if (!machine) return null;
    /** 與埠渲染共用旋轉後尺寸，避免非正方設備在 90 度時算錯範圍。 */
    const display = resolveDisplayGrid(machine.width, machine.height, device.rotation);
    return {
        left: device.position.x,
        right: device.position.x + display.widthCells - 1,
        top: device.position.y,
        bottom: device.position.y + display.heightCells - 1,
    };
}

/**
 * 兩格之間的直線或單轉角正交路徑。
 * @param first 起點格
 * @param last 終點格（與起點同 z）
 * @param axis 先走的軸；同列或同欄時不產生轉角
 * @returns 獨立的位置副本；同格時為兩個相同點
 * @example
 * singleBendPath({ x: 0, y: 0, z: 0 }, { x: 3, y: 2, z: 0 }, 'y'); // 經 (0,2)
 */
function singleBendPath(first: Position, last: Position, axis: BendAxis): Position[] {
    const path = [{ ...first }];
    if (first.x !== last.x && first.y !== last.y) {
        path.push(
            axis === 'x'
                ? { x: last.x, y: first.y, z: first.z }
                : { x: first.x, y: last.y, z: first.z },
        );
    }
    path.push({ ...last });
    return path;
}

/**
 * 預檢用的佈局副本：深唯讀 waypoints 轉為本地副本，不修改 store 或以型別強制轉換繞過契約。
 * @returns 目前設備與管線的唯讀檢視
 */
function layoutForPrecheck() {
    return {
        devices: layoutStore.devices,
        pipelines: layoutStore.pipelines.map((item) => ({
            ...item,
            waypoints: item.waypoints.map((point) => ({ ...point })),
        })),
    };
}

/**
 * 碰撞預檢失敗時的使用者訊息。
 * @param placement `assessInvolving` 的失敗結果
 * @returns 重疊或路徑無效的說明
 */
function describePlacementFailure(placement: { reason: string }): string {
    return placement.reason === 'overlap' ? '管線路徑與現有設備或管線重疊' : '管線路徑無效';
}

/**
 * 從埠拉線的候選管線：先 L1 語意檢查（並確認兩端正是選取的埠），再碰撞預檢。
 * @param pipeline 候選管線
 * @param layout 預檢用佈局副本
 * @param source 起點輸出埠
 * @param target 終點輸入埠
 * @returns `endpointOverlapOnly` 表示唯一的失敗原因是穿過兩端設備本身，可改試其他路徑
 */
function precheckPortConnection(
    pipeline: Pipeline,
    layout: ReturnType<typeof layoutForPrecheck>,
    source: Readonly<PortRef>,
    target: Readonly<PortRef>,
): { ok: boolean; message: string | null; endpointOverlapOnly: boolean } {
    /** 方向、媒質、埠佔用與自連規則全部交由 L1 判定。 */
    const semantic = canConnect(pipeline, layout);
    if (!semantic.ok)
        return { ok: false, message: describeConnectFailure(semantic), endpointOverlapOnly: false };
    /** L1 允許斷線及同格埠決勝；UI 必須保證解析結果正是使用者選取的兩埠。 */
    if (!samePort(semantic.from, source) || !samePort(semantic.to, target)) {
        return {
            ok: false,
            message: '管線端點未對上選取的輸出埠與輸入埠',
            endpointOverlapOnly: false,
        };
    }
    /** 路徑碰撞預檢不寫 store 或歷史，並且只關心本次新增的管線。 */
    const placement = assessInvolving(
        layout.devices,
        [...layout.pipelines, pipeline],
        new Set([pipeline.id]),
    );
    if (placement.ok) return { ok: true, message: null, endpointOverlapOnly: false };
    return {
        ok: false,
        message: describePlacementFailure(placement),
        endpointOverlapOnly:
            placement.reason === 'overlap' &&
            placement.conflicts.every((conflict) =>
                conflict.every(
                    (id) => id === pipeline.id || id === source.deviceId || id === target.deviceId,
                ),
            ),
    };
}

/**
 * 目標命中後才建立候選管線，先後呼叫 L1 語意與碰撞預檢。
 * 優先沿用單轉角；若穿過端點設備，僅在兩設備間空隙採固定雙轉角。
 * 拖曳中按旋轉鍵翻轉轉角時先試另一種 L 形；只因穿過兩端設備而不可行時沿用原路徑並提示。
 * 不搜尋繞開第三台設備或既有管線的路徑；所有結果仍只在本地。
 */
const connectionCandidate = computed(() => {
    /** 本次手勢的來源快照；空值表示沒有待提交互動。 */
    const draft = connectionDraft.value;
    /** 目標依目前視角與游標重算，避免保存過期的目標埠。 */
    const target = targetPort.value;
    if (!draft || !target) return null;
    /** 起點必須由同一個 PortRef 查到既有 L1 外側錨點。 */
    const start = portAnchors.value.find((entry) => samePort(entry.ref, draft.source));
    /** 終點同樣以 PortRef 查找，不能將視覺邊心直接儲存為管線端點。 */
    const end = portAnchors.value.find((entry) => samePort(entry.ref, target));
    if (!start || !end) return null;
    /** 現有領域慣例：belt 在地面層，pipe 在上層；整條管線不沿 z 位移。 */
    const z = draft.source.media === 'pipe' ? 1 : 0;
    /** 將外側整數錨點與來源方位映射為純資料，不在容器中計算折點。 */
    const sourceAnchor = { position: { x: start.x, y: start.y, z }, side: draft.source.side };
    /** 與來源共用媒質層，純函式自行建立輸出副本。 */
    const targetAnchor = { position: { x: end.x, y: end.y, z }, side: target.side };
    const layout = layoutForPrecheck();
    /** 翻轉被擋下時的提示；沒有翻轉或翻轉可行時為 null */
    let notice: string | null = null;
    if (bendFlipped.value) {
        /** 原路徑先走起點埠的法線軸，翻轉後改走另一軸 */
        const sourceAxis: BendAxis =
            draft.source.side === 'left' || draft.source.side === 'right' ? 'x' : 'y';
        const flipped = singleBendPath(
            sourceAnchor.position,
            targetAnchor.position,
            sourceAxis === 'x' ? 'y' : 'x',
        );
        /** 同列或同欄時沒有轉角可翻，直接走原路徑 */
        if (flipped.length > 2) {
            const flippedPipeline: Pipeline = {
                id: draft.pipelineId,
                media: draft.source.media,
                waypoints: flipped,
            };
            const check = precheckPortConnection(flippedPipeline, layout, draft.source, target);
            if (!check.endpointOverlapOnly)
                return { pipeline: flippedPipeline, ok: check.ok, message: check.message, notice };
            notice = '翻轉後會穿過端點設備，沿用原路徑';
        }
    }
    /** 幾何由純函式生成，語意與碰撞仍依原順序預檢。 */
    const waypoints = buildConnectionWaypoints(sourceAnchor, targetAnchor);
    /** 候選管線只供預檢；唯一寫入入口仍是 pointerup 的高階 action。 */
    const pipeline: Pipeline = { id: draft.pipelineId, media: draft.source.media, waypoints };
    const check = precheckPortConnection(pipeline, layout, draft.source, target);
    if (check.endpointOverlapOnly) {
        /** 僅修正原折線穿越端點設備的情況；其他障礙不得觸發改道。 */
        const sourceBounds = connectionDeviceBounds(draft.source.deviceId);
        /** 兩端都必須仍存在，才能判定設備間確實有空隙。 */
        const targetBounds = connectionDeviceBounds(target.deviceId);
        if (sourceBounds && targetBounds) {
            /** 只呼叫純幾何函式，是否採用替代路徑仍由既有碰撞預檢決定。 */
            const gapWaypoints = buildGapConnectionWaypoints(
                sourceAnchor,
                targetAnchor,
                sourceBounds,
                targetBounds,
            );
            if (gapWaypoints) {
                /** 保留同一對埠、媒質與 id，只替換本地預覽路徑。 */
                const gapPipeline: Pipeline = { ...pipeline, waypoints: gapWaypoints };
                /** 仍由 L1 檢查整條折線；空隙中的第三台設備或既有線會正常拒絕。 */
                const gapPlacement = assessInvolving(
                    layout.devices,
                    [...layout.pipelines, gapPipeline],
                    new Set([pipeline.id]),
                );
                if (gapPlacement.ok)
                    return { pipeline: gapPipeline, ok: true, message: null, notice };
            }
        }
    }
    return { pipeline, ok: check.ok, message: check.message, notice };
});

/**
 * 畫線模式拖曳中游標命中的同媒質埠；終點吸附到其外側錨點。
 * 一般畫線與從尾端延伸時找輸入埠；從頭端延伸時新段是上游，改找輸出埠。
 */
const drawTargetPort = computed(() => {
    const draft = lineDraft.value;
    if (!draft) return null;
    const wanted = draft.extend?.at === 'start' ? 'output' : 'input';
    const hit = portAt(draft, wanted);
    return hit && hit.portType === wanted && hit.media === draft.media ? hit : null;
});

/**
 * 某格上同媒質管線的自由端（首格或末格且沒接埠）。單格管線首末同格時當作末格。
 * @param cell 要查的格
 * @param media 媒質；不同媒質的管線在不同層，不算
 * @param excludeId 略過的管線 id（延伸中的那條本身）
 * @returns 管線 id 與哪一端；沒有時為 null
 */
function freePipelineEndAt(
    cell: Readonly<Position>,
    media: PortMedia,
    excludeId: string | null,
): { id: string; at: PipelineEnd } | null {
    for (const { pipeline, cells } of pipelineCellIndex.value) {
        if (pipeline.media !== media || pipeline.id === excludeId || cells.length === 0) continue;
        const connection = layoutStore.connections.find((c) => c.pipelineId === pipeline.id);
        const first = cells[0];
        const last = cells[cells.length - 1];
        if (!connection?.to && last.x === cell.x && last.y === cell.y)
            return { id: pipeline.id, at: 'end' };
        if (!connection?.from && first.x === cell.x && first.y === cell.y)
            return { id: pipeline.id, at: 'start' };
    }
    return null;
}

/**
 * 畫線中目前這段的終點格：游標命中同媒質輸入埠時為其外側錨點，否則為游標格；z 依媒質。
 * @returns 終點格；未畫線或游標在畫布外時為 null
 */
const drawEndCell = computed((): Position | null => {
    const draft = lineDraft.value;
    if (!draft) return null;
    const endPort = drawTargetPort.value;
    const endAnchor = endPort
        ? portAnchors.value.find((entry) => samePort(entry.ref, endPort))
        : undefined;
    const cell = endAnchor ?? pointerCell(draft);
    if (!cell) return null;
    /** 與從埠拉線相同：belt 在地面層，pipe 在上層 */
    return { x: cell.x, y: cell.y, z: draft.media === 'pipe' ? 1 : 0 };
});

/**
 * 已固定路徑接上目前這段（上一個固定點 → 終點格，單轉角先走本段起始方向的軸）。
 * @param draft 畫線草稿
 * @param end 目前這段的終點格
 * @returns 完整路徑；終點與上一個固定點同格時即為固定路徑本身
 */
function drawPathTo(draft: NonNullable<typeof lineDraft.value>, end: Position): Position[] {
    const last = draft.fixed[draft.fixed.length - 1];
    if (last.x === end.x && last.y === end.y) return draft.fixed.map((point) => ({ ...point }));
    return [
        ...draft.fixed.map((point) => ({ ...point })),
        ...singleBendPath(last, end, draft.firstAxis ?? 'x').slice(1),
    ];
}

/**
 * 畫線中按旋轉鍵：把目前這段接進固定路徑，游標格成為新的轉折點；下一段的先走軸重新判定。
 * 游標格與上一個固定點同格（尚未拉出新段）時不動作。
 */
function addDrawBend(): void {
    const draft = lineDraft.value;
    const end = drawEndCell.value;
    if (!draft || !end) return;
    const last = draft.fixed[draft.fixed.length - 1];
    if (last.x === end.x && last.y === end.y) return;
    lineDraft.value = {
        ...draft,
        fixed: drawPathTo(draft, end),
        legStartX: draft.clientX,
        legStartY: draft.clientY,
        firstAxis: null,
    };
}

/**
 * 延伸或接合的預檢：以 L1 同一套幾何算出接合後的整條，排除原本的兩條再做語意與碰撞預檢。
 * @param extension 要交給 `extendPipeline` 的內容
 * @param media 媒質
 * @returns 是否可行與拒絕原因
 */
function precheckExtension(
    extension: PipelineExtension,
    media: PortMedia,
): { ok: boolean; message: string | null } {
    const base = layoutStore.pipelines.find((p) => p.id === extension.id);
    const other = extension.mergeWith
        ? layoutStore.pipelines.find((p) => p.id === extension.mergeWith?.id)
        : undefined;
    if (!base || (extension.mergeWith && !other)) return { ok: false, message: '管線已不存在' };
    const waypoints = joinPipelinePath(
        base.waypoints,
        extension.at,
        extension.path,
        other && extension.mergeWith
            ? { waypoints: other.waypoints, at: extension.mergeWith.at }
            : undefined,
    );
    if (!waypoints) return { ok: false, message: '管線路徑與現有設備或管線重疊' };
    const joined: Pipeline = { id: base.id, media, waypoints };
    const layout = layoutForPrecheck();
    const rest = layout.pipelines.filter((p) => p.id !== base.id && p.id !== other?.id);
    const semantic = canConnect(joined, { devices: layout.devices, pipelines: rest });
    if (!semantic.ok) return { ok: false, message: describeConnectFailure(semantic) };
    const placement = assessInvolving(layout.devices, [...rest, joined], new Set([joined.id]));
    return {
        ok: placement.ok,
        message: placement.ok ? null : describePlacementFailure(placement),
    };
}

/**
 * 畫線模式的候選：固定路徑（起點與各轉折點）接上目前這段到終點格（或吸附的埠錨點）。
 * - 從既有線的自由端起拖：延伸該線；放開在另一條同媒質自由端時接合（方向須一致）
 * - 一般畫線放開在另一條的頭：等於從那條的頭延伸；放在另一條的尾：方向相衝
 * - 其餘：新增一條自由線
 * 接到埠的一端由 L1 `canConnect` 檢查方向與媒質，再以 `assessInvolving` 預檢碰撞
 * （折返造成的自交也在此被判為重疊）。整條只有一格時為 null（不建立）。
 * `path` 為本次畫出的路徑（供預覽），`commit` 呼叫對應的 L1 高階 action。
 */
const drawCandidate = computed(() => {
    const draft = lineDraft.value;
    const end = drawEndCell.value;
    if (!draft || !end) return null;
    const path = drawPathTo(draft, end);
    if (path.length < 2) return null;
    const mergeTarget = drawTargetPort.value
        ? null
        : freePipelineEndAt(end, draft.media, draft.extend?.id ?? null);
    /** 放開格是另一條的端點：預覽不重畫該格 */
    const merging = !!mergeTarget;
    const reject = (message: string) => ({ path, merging, ok: false, message, commit: null });

    /** 延伸或接合：交給 `extendPipeline` */
    let extension: PipelineExtension | null = null;
    if (draft.extend) {
        if (mergeTarget && mergeTarget.at === draft.extend.at)
            return reject('兩條線方向相反，無法接合');
        extension = { ...draft.extend, path, mergeWith: mergeTarget ?? undefined };
    } else if (mergeTarget) {
        if (mergeTarget.at === 'end') return reject('兩條線方向相反，無法接合');
        /** 新段流向對方的頭：等於從對方的頭往回延伸 */
        extension = { id: mergeTarget.id, at: 'start', path: [...path].reverse() };
    }
    if (extension) {
        const request = extension;
        const check = precheckExtension(request, draft.media);
        return { path, merging, ...check, commit: () => layoutStore.extendPipeline(request) };
    }

    const pipeline: Pipeline = { id: draft.pipelineId, media: draft.media, waypoints: path };
    const layout = layoutForPrecheck();
    const semantic = canConnect(pipeline, layout);
    if (!semantic.ok) return reject(describeConnectFailure(semantic) ?? '無法連接');
    const placement = assessInvolving(
        layout.devices,
        [...layout.pipelines, pipeline],
        new Set([pipeline.id]),
    );
    return {
        path,
        merging,
        ok: placement.ok,
        message: placement.ok ? null : describePlacementFailure(placement),
        commit: () => layoutStore.addPipeline(pipeline),
    };
});

/**
 * 進埠的行進方向：埠朝外方向的反向（與 `pipelineEnds` 的終點算法相同）。
 * @param ref 終點接上的埠
 * @returns 行進方向；查不到埠定義時為 undefined
 */
function intoPort(ref: PortRef): Direction | undefined {
    const outward = portOutward(ref);
    /** 用 0 − 值而非負號，避免 -0 */
    return outward ? { x: 0 - outward.x, y: 0 - outward.y } : undefined;
}

/**
 * 畫線預覽：以對應媒質的半透明圖塊顯示本次新畫的格，順序即物料流向，兩端接埠時畫成進出埠的彎道。
 * - 從頭端延伸時新段是上游：反轉成「遠端 → 原線頭」，遠端吸附的是輸出埠
 * - 延伸起點格與接合終點格屬於既有管線，不重畫；扣掉後沒有格時不畫
 * 整條只有一格（尚無候選）時不畫。
 */
const drawPreview = computed(() => {
    const draft = lineDraft.value;
    const candidate = drawCandidate.value;
    if (!draft || !candidate) return null;
    const endPort = drawTargetPort.value;
    let cells = pipelineCellsInOrder(candidate.path);
    if (draft.extend) cells = cells.slice(1);
    if (candidate.merging) cells = cells.slice(0, -1);
    const upstream = draft.extend?.at === 'start';
    if (upstream) cells.reverse();
    const startPort = upstream ? endPort : draft.startPort;
    const finishPort = upstream ? null : endPort;
    return {
        points: [],
        invalid: !candidate.ok,
        pipeline:
            cells.length > 0
                ? {
                      media: draft.media,
                      waypoints: compressCells(cells),
                      startDirection: startPort ? portOutward(startPort) : undefined,
                      endDirection: finishPort ? intoPort(finishPort) : undefined,
                  }
                : null,
    };
});

/**
 * 從埠拉線的預覽：命中目標後以對應媒質的半透明圖塊顯示真正將提交的格路徑，兩端畫成進出埠的彎道；
 * 未命中目標時以虛線從埠圓點跟隨游標。儲存時只使用 candidate 的整數格路徑。
 * 畫線模式拖曳中改用畫線預覽。
 */
const connectionPreview = computed(() => {
    if (lineDraft.value) return drawPreview.value;
    /** 只讀取目前 local ref；結束手勢後此預覽自然回 null。 */
    const draft = connectionDraft.value;
    if (!draft) return null;
    const target = targetPort.value;
    /** 候選帶有真正的儲存路徑與拒絕狀態，僅用於顯示。 */
    const candidate = connectionCandidate.value;
    if (candidate && target) {
        return {
            points: [],
            invalid: !candidate.ok,
            pipeline: {
                media: candidate.pipeline.media,
                waypoints: candidate.pipeline.waypoints,
                startDirection: portOutward(draft.source),
                endDirection: intoPort(target),
            },
        };
    }
    /** 使用視覺邊心起線，避免預覽與埠點間產生半格間隙。 */
    const start = visualPortPoint(draft.source);
    /** 命中時貼齊目標埠，否則跟隨連續格游標位置。 */
    const end = (target && visualPortPoint(target)) ?? pointerPortPosition(draft);
    return start && end ? { points: [start, end], invalid: !!target } : null;
});
/** 拉線或畫線時只 highlight 目標；閒置時使用一般 hover 埠。 */
const highlightedPort = computed(() =>
    connectionDraft.value
        ? targetPort.value
        : lineDraft.value
          ? drawTargetPort.value
          : hoveredPort.value,
);
/** 可見埠圓點的 viewBox 像素半徑；同時傳給展示層，命中不再擴大到附近。 */
const PORT_DOT_RADIUS_PX = 4;

/**
 * 將指標轉為連續世界格座標，專供埠邊心命中及 draft 跟隨。
 * SVG 使用 preserveAspectRatio=none，兩軸須各自由實際矩形換算。
 * @param event 螢幕座標；移動畫面後可用相同座標重新命中
 * @returns 連續格座標；未量測或在畫布外時回 null
 * @example
 * const point = pointerPortPosition({ clientX: 200, clientY: 180 });
 */
function pointerPortPosition(event: Pick<PointerEvent, 'clientX' | 'clientY'>) {
    /** 使用 SVG 的實際顯示矩形，避免子元素或 CSS 尺寸造成偏移。 */
    const bounds = container.value?.querySelector('svg')?.getBoundingClientRect();
    if (
        !bounds ||
        bounds.width <= 0 ||
        bounds.height <= 0 ||
        width.value <= 0 ||
        height.value <= 0
    ) {
        return null;
    }
    if (
        event.clientX < bounds.left ||
        event.clientX >= bounds.right ||
        event.clientY < bounds.top ||
        event.clientY >= bounds.bottom
    )
        return null;
    /** 每格的 viewBox 像素尺寸，連續格換算不作整數取整。 */
    const scale = cellSize * zoom.value;
    return {
        x: (((event.clientX - bounds.left) / bounds.width) * width.value - offset.value.x) / scale,
        y: (((event.clientY - bounds.top) / bounds.height) * height.value - offset.value.y) / scale,
    };
}

/** 埠熱區半邊長（格）：以埠圓點為中心的一整格（使用者 12-06 指定） */
const PORT_HIT_HALF_CELLS = 0.5;

/**
 * 呼叫 L1 命中判定；熱區為以埠圓點為中心、邊長一格的正方形，一半在設備外、一半在設備內。
 * 方向偏好只用於等距決勝，不會略過不合法方向。
 * @param event 指標的 CSS 螢幕座標
 * @param prefer 起拖偏好 output，落點偏好 input
 * @returns L1 命中結果；畫布外或熱區未命中時回 null
 * @example
 * const hit = portAt({ clientX: 200, clientY: 180 }, 'output');
 */
function portAt(event: Pick<PointerEvent, 'clientX' | 'clientY'>, prefer: 'input' | 'output') {
    const point = pointerPortPosition(event);
    return point
        ? hitTestPortAt(point, layoutStore.devices, undefined, {
              prefer,
              hitRadiusCells: PORT_HIT_HALF_CELLS,
              hitShape: 'square',
          })
        : null;
}

/**
 * 離開畫布時清掉本地 hover；捕捉中的手勢由自身 move/end 流程處理。
 * @example
 * handlePointerLeave();
 */
function handlePointerLeave(): void {
    if (!drag) hoveredPort.value = null;
    placementPointer.value = null;
}

/**
 * 使用實際 SVG 矩形換算 viewBox 像素，與 GridCanvas 的 click 換算一致。
 * @param event 具有螢幕座標的指標事件
 * @returns 世界格座標；畫布尚未量測或已卸載時回 null
 * @example
 * const cell = pointerCell(event);
 */
function pointerCell(event: Pick<PointerEvent, 'clientX' | 'clientY'>): Position | null {
    const bounds = container.value?.querySelector('svg')?.getBoundingClientRect();
    if (
        !bounds ||
        bounds.width <= 0 ||
        bounds.height <= 0 ||
        width.value <= 0 ||
        height.value <= 0
    ) {
        return null;
    }
    return screenToCell({
        x: ((event.clientX - bounds.left) / bounds.width) * width.value,
        y: ((event.clientY - bounds.top) / bounds.height) * height.value,
    });
}

/**
 * 按繪製順序反向命中可見佔格；多 z 層設備仍以 xy 投影選取。
 * @param position 游標所在格；z 不作為畫面命中限制
 * @returns 最上層命中的設備，未知機型略過
 * @example
 * const device = deviceAt({ x: 4, y: 3, z: 0 });
 */
function deviceAt(position: Position) {
    return [...layoutStore.devices].reverse().find((device) => {
        const machine = getMachineById(device.machineType);
        if (!machine) return false;
        return getDeviceOccupiedCells(
            toDeviceFootprint(device, deviceSizeFromMachine(machine)),
        ).some((cell) => cell.x === position.x && cell.y === position.y);
    });
}

/**
 * 右鍵一律為框選；明確平移次之；畫線模式中左鍵一律畫線；
 * 一般左鍵依序判斷埠、設備體、空白，手勢開始後不換種類。
 * 左鍵按在框選群組內的設備上時，整組一起拿起。
 * @param event 容器收到的按下事件，其他按鍵及並行指標不啟動手勢
 * @example
 * handlePointerDown(event);
 */
function handlePointerDown(event: PointerEvent): void {
    if (drag || (event.button !== 0 && event.button !== 1 && event.button !== 2)) return;
    const svg = event.target instanceof Element ? event.target.closest('svg') : null;
    if (!(svg instanceof SVGSVGElement) || !container.value?.contains(svg)) return;
    const position = pointerCell(event);
    if (!position) return;

    const boxSelect = event.button === 2;
    const explicitPan = !boxSelect && (event.button === 1 || editorStore.activeTool === 'pan');
    /** 畫線模式中的左鍵一律畫線，不從埠拉線也不拖設備 */
    const drawingMedia = boxSelect || explicitPan ? null : drawMedia.value;
    const hitPort = explicitPan || boxSelect ? null : portAt(event, 'output');
    const deviceUnder = explicitPan || boxSelect || drawingMedia ? undefined : deviceAt(position);
    /** 埠熱區有一半在設備內：按在設備內時先當拖設備，跨過門檻再依游標位置決定（見 pendingPort） */
    const pendingPort = hitPort && deviceUnder ? hitPort : null;
    const port = pendingPort || drawingMedia ? null : hitPort;
    const device = port ? undefined : deviceUnder;
    const kind = boxSelect
        ? 'select'
        : explicitPan
          ? 'pan'
          : drawingMedia
            ? 'draw'
            : port
              ? 'connection'
              : device
                ? 'device'
                : 'background';
    const captureTarget = explicitPan ? container.value : svg;
    if (explicitPan || boxSelect) event.preventDefault();
    /** 按在群組成員上就拿起整組，否則只拿這一台 */
    const inGroup = !!device && groupMembers.value.some((member) => member.id === device.id);
    const deviceMember = device ? toGroupMember(device) : null;
    const members = inGroup ? groupMembers.value : deviceMember ? [deviceMember] : [];
    suppressPlacementClick = kind !== 'background';
    panning.value = explicitPan;
    hoveredPort.value = null;
    placementPointer.value = null;
    connectionFeedback.value = null;
    rotationFeedback.value = null;
    if (port)
        connectionDraft.value = {
            source: port,
            clientX: event.clientX,
            clientY: event.clientY,
            pipelineId: crypto.randomUUID(),
        };
    if (drawingMedia) {
        /** 按在同媒質輸出埠熱區時，起點吸附到該埠的外側錨點 */
        const snapPort =
            hitPort?.portType === 'output' && hitPort.media === drawingMedia ? hitPort : null;
        const anchor = snapPort
            ? portAnchors.value.find((entry) => samePort(entry.ref, snapPort))
            : undefined;
        const start = anchor ?? position;
        /** 起點優先序：同媒質輸出埠 > 同媒質管線的自由端 > 一般格 */
        const extend = anchor ? null : freePipelineEndAt(position, drawingMedia, null);
        lineDraft.value = {
            media: drawingMedia,
            fixed: [{ x: start.x, y: start.y, z: drawingMedia === 'pipe' ? 1 : 0 }],
            startPort: anchor && snapPort ? snapPort : null,
            extend,
            clientX: event.clientX,
            clientY: event.clientY,
            legStartX: event.clientX,
            legStartY: event.clientY,
            firstAxis: null,
            pipelineId: crypto.randomUUID(),
        };
    }
    bendFlipped.value = false;
    drag = {
        kind,
        pointerId: event.pointerId,
        button: event.button,
        captureTarget,
        startX: event.clientX,
        startY: event.clientY,
        lastX: event.clientX,
        lastY: event.clientY,
        startCell: position,
        moved: false,
        deviceId: device?.id ?? null,
        members,
        rotationSteps: 0,
        lastCell: position,
        pendingPort,
        pipelineId: kind === 'background' ? pipelineAt(position) : null,
    };
    captureTarget.setPointerCapture(event.pointerId);
}

/**
 * 更新視角、本地設備預覽或連線 draft，不修改佈局及歷史。
 * 設備與空白拖曳跨過門檻才啟動，埠預覽則自按下起立即跟隨。
 * @param event 起始指標的移動事件；放開時也用它消費最後一段位移
 * @example
 * handlePointerMove(event);
 */
function handlePointerMove(event: PointerEvent): void {
    if (!drag) {
        hoveredPort.value = editorStore.activeTool === 'pan' ? null : portAt(event, 'output');
        placementPointer.value = { clientX: event.clientX, clientY: event.clientY };
        return;
    }
    if (event.pointerId !== drag.pointerId) return;
    /** 埠手勢不套設備的 4 px 門檻；從按下起就顯示本地 draft。 */
    if (drag.kind === 'connection' && connectionDraft.value) {
        connectionDraft.value = {
            ...connectionDraft.value,
            clientX: event.clientX,
            clientY: event.clientY,
        };
        return;
    }
    /** 畫線：本段跨過門檻時記下位移較大的軸，之後本段轉角方向不再隨游標翻動 */
    if (drag.kind === 'draw' && lineDraft.value) {
        const dx = event.clientX - lineDraft.value.legStartX;
        const dy = event.clientY - lineDraft.value.legStartY;
        const firstAxis =
            lineDraft.value.firstAxis ??
            (dx ** 2 + dy ** 2 >= DRAG_THRESHOLD_SQUARED
                ? Math.abs(dx) >= Math.abs(dy)
                    ? 'x'
                    : 'y'
                : null);
        if (firstAxis) drag.moved = true;
        lineDraft.value = {
            ...lineDraft.value,
            clientX: event.clientX,
            clientY: event.clientY,
            firstAxis,
        };
        return;
    }
    if (!drag.moved) {
        drag.moved =
            (event.clientX - drag.startX) ** 2 + (event.clientY - drag.startY) ** 2 >=
            DRAG_THRESHOLD_SQUARED;
        if (drag.moved && drag.pendingPort) {
            const source = drag.pendingPort;
            drag.pendingPort = null;
            /** 跨過門檻時的移動方向朝埠所在邊的外側：改從該埠拉線；其他方向照常拖設備 */
            if (
                movesOutward(source.side, event.clientX - drag.startX, event.clientY - drag.startY)
            ) {
                drag.kind = 'connection';
                drag.members = [];
                connectionDraft.value = {
                    source,
                    clientX: event.clientX,
                    clientY: event.clientY,
                    pipelineId: crypto.randomUUID(),
                };
                return;
            }
        }
    }
    if (drag.kind === 'pan' || (drag.kind === 'background' && drag.moved)) {
        suppressPlacementClick = true;
        panning.value = true;
        panBy(event.clientX - drag.lastX, event.clientY - drag.lastY);
        drag.lastX = event.clientX;
        drag.lastY = event.clientY;
    } else if (drag.kind === 'select' && drag.moved) {
        const cell = pointerCell(event);
        if (!cell) return;
        selectionBox.value = {
            x: Math.min(cell.x, drag.startCell.x),
            y: Math.min(cell.y, drag.startCell.y),
            width: Math.abs(cell.x - drag.startCell.x) + 1,
            height: Math.abs(cell.y - drag.startCell.y) + 1,
        };
    } else if (drag.kind === 'device' && drag.moved) {
        const cell = pointerCell(event);
        if (!cell) return;
        updateDevicePreview(cell);
    }
}

/**
 * 判斷一段螢幕位移是否朝埠所在邊的外側：沿該邊法線的分量為正，且大於等於沿邊方向的分量。
 * 用於設備內按到埠熱區時區分「往外拉線」與「拖動設備」。
 * @param side 埠旋轉後所在的邊
 * @param dx 螢幕 X 位移（px，向右為正）
 * @param dy 螢幕 Y 位移（px，向下為正）
 * @returns 朝外時為 true
 * @example
 * movesOutward('right', 6, 1); // true
 */
function movesOutward(side: PortSide, dx: number, dy: number): boolean {
    const [normal, along] =
        side === 'right'
            ? [dx, dy]
            : side === 'left'
              ? [-dx, dy]
              : side === 'bottom'
                ? [dy, dx]
                : [-dy, dx];
    return normal > 0 && normal >= Math.abs(along);
}

/**
 * 結束本地手勢並釋放指標捕捉，不修改佈局或歷史。
 * 先清空狀態再釋放捕捉，避免 lostpointercapture 重入造成第二次提交。
 * @example
 * clearGesture();
 */
function clearGesture(): void {
    const previous = drag;
    drag = null;
    panning.value = false;
    deviceDragPreview.value = null;
    selectionBox.value = null;
    connectionDraft.value = null;
    lineDraft.value = null;
    hoveredPort.value = null;
    if (previous?.captureTarget.hasPointerCapture(previous.pointerId)) {
        previous.captureTarget.releasePointerCapture(previous.pointerId);
    }
}

/**
 * 正常釋放與取消採不同路徑，取消不消費最後座標或產生點擊。
 * 合法 pointerup 呼叫一次高階 action，由 action 自行建立歷史；取消不寫 store。
 * @param event 指標釋放、取消或失去捕捉事件
 * @example
 * handlePointerEnd(event);
 */
function handlePointerEnd(event: PointerEvent): void {
    if (!drag || event.pointerId !== drag.pointerId) return;
    if (event.type === 'pointerup') {
        if (event.button !== drag.button) return;
        handlePointerMove(event);
        const preview = deviceDragPreview.value;
        if (drag.kind === 'draw') {
            /** 起訖同格沒有候選，不建立；其餘交由 L1 action 做最後檢查並建立歷史 */
            const candidate = drawCandidate.value;
            if (candidate?.ok && candidate.commit) {
                const result = candidate.commit();
                if (!result.ok)
                    connectionFeedback.value =
                        result.reason === 'overlap'
                            ? '管線路徑與現有設備或管線重疊'
                            : '管線建立失敗，請重新畫線';
            } else if (candidate) {
                connectionFeedback.value = candidate.message;
            }
        } else if (drag.kind === 'connection') {
            /** 正常放開是唯一提交入口；取消與失去捕捉不會走此分支。 */
            const candidate = connectionCandidate.value;
            if (candidate?.ok) {
                const result = layoutStore.addPipeline(candidate.pipeline);
                /** Action 仍有最後檢查，預檢成功不可當作 action 必然成功。 */
                if (!result.ok)
                    connectionFeedback.value =
                        result.reason === 'overlap'
                            ? '管線路徑與現有設備或管線重疊'
                            : '管線建立失敗，請重新連接';
            } else if (candidate) {
                connectionFeedback.value = candidate.message;
            }
        } else if (drag.kind === 'device' && drag.moved && preview) {
            /** 位移與拖曳中的旋轉一次提交；全部未變時 L1 視為 no-op，不進歷史 */
            const result = layoutStore.transformDevices(
                preview.map((entry) => ({
                    id: entry.deviceId,
                    position: { ...entry.position },
                    rotation: entry.rotation,
                })),
            );
            if (!result.ok) rotationFeedback.value = '設備目前無法移動';
        } else if (drag.kind === 'select') {
            /** 右鍵單擊（未拖動）不改變選取 */
            if (drag.moved && selectionBox.value) {
                applyBoxSelection(devicesInBox(selectionBox.value));
                pipelineSelection.value = toPipelineSelection(
                    pipelineCellsInBox(selectionBox.value),
                );
            }
        } else if (drag.kind !== 'pan' && !drag.moved) {
            const bounds = container.value?.querySelector('svg')?.getBoundingClientRect();
            const inside =
                bounds &&
                event.clientX >= bounds.left &&
                event.clientX < bounds.right &&
                event.clientY >= bounds.top &&
                event.clientY < bounds.bottom;
            if (inside) {
                /** 單擊管線選整條；單擊設備或空白清掉管線選取 */
                groupSelection.value = new Set();
                pipelineSelection.value = toPipelineSelection(
                    drag.pipelineId ? pipelineCellsOf(drag.pipelineId) : [],
                );
                emit('select-device', drag.deviceId);
            } else {
                suppressPlacementClick = true;
            }
        }
    } else {
        suppressPlacementClick = true;
    }
    clearGesture();
}

/**
 * 每像素滾動量對應的縮放指數；一般滑鼠滾一格（deltaY 約 100 px）約放大縮小 1.1 倍，
 * 觸控板的小量 delta 也會按比例平順縮放，不會一次跳一整格。
 */
const WHEEL_ZOOM_PER_PX = Math.log(1.1) / 100;
/** `deltaMode` 為行或頁時換算成像素的倍數，讓不同裝置的滾動量一致 */
const WHEEL_LINE_PX = 16;

/**
 * 滾輪以游標為錨點縮放；只改視窗狀態，不寫佈局或歷史。
 * 連線草稿與拖曳預覽都以螢幕座標重算，縮放中不需另外處理。
 * @param event 畫布上的滾輪事件；模板以 `.prevent` 擋下頁面捲動
 * @example
 * handleWheel(event);
 */
function handleWheel(event: WheelEvent): void {
    const bounds = container.value?.querySelector('svg')?.getBoundingClientRect();
    if (!bounds || bounds.width <= 0 || bounds.height <= 0) return;
    /** 行或頁模式換算成像素，像素模式原樣使用 */
    const deltaPx =
        event.deltaMode === WheelEvent.DOM_DELTA_PIXEL
            ? event.deltaY
            : event.deltaMode === WheelEvent.DOM_DELTA_LINE
              ? event.deltaY * WHEEL_LINE_PX
              : event.deltaY * bounds.height;
    /** 錨點換成 viewBox 像素，與 offset 同單位，縮放前後游標下的格子不動 */
    zoomBy(
        {
            x: ((event.clientX - bounds.left) / bounds.width) * width.value,
            y: ((event.clientY - bounds.top) / bounds.height) * height.value,
        },
        Math.exp(-deltaPx * WHEEL_ZOOM_PER_PX),
    );
}

/** 卸載時結束本地手勢；DOM 移除前主動釋放指標捕捉 */
onBeforeUnmount(() => {
    clearGesture();
});

/** 鍵盤平移速度（CSS px／秒），四個方向共用；沿用舊畫布的手感 */
const KEY_PAN_SPEED_PER_SECOND = 600;

/** 畫面平移鍵（預設 WASD，可於快捷鍵設定改鍵）的按住狀態：上／下／左／右 */
const panUpHeld = useComboHeld('panUp');
const panDownHeld = useComboHeld('panDown');
const panLeftHeld = useComboHeld('panLeft');
const panRightHeld = useComboHeld('panRight');

/** 是否有任一平移方向鍵按住中，控制下方 raf loop 的啟停 */
const keyPanning = computed(
    () => panUpHeld.value || panDownHeld.value || panLeftHeld.value || panRightHeld.value,
);

/**
 * 按住平移鍵時每幀依 delta time 位移視窗，讓移動速度與幀率無關。  \
 * 方向語意：上／左＝視角往該方向移動（看到更上／左方的內容），故內容往下／右，offset 增加。
 */
const { pause: pauseKeyPan, resume: resumeKeyPan } = useRafFn(
    ({ delta }) => {
        const distance = (KEY_PAN_SPEED_PER_SECOND * delta) / 1000;
        let dx = 0;
        let dy = 0;
        if (panUpHeld.value) dy += distance;
        if (panDownHeld.value) dy -= distance;
        if (panLeftHeld.value) dx += distance;
        if (panRightHeld.value) dx -= distance;
        if (dx === 0 && dy === 0) return;
        panBy(dx, dy);
    },
    { immediate: false },
);

/** 僅在至少一個方向鍵按住時啟動 raf loop，放開後暫停，避免長期空轉 */
watch(keyPanning, (held) => {
    if (held) resumeKeyPan();
    else pauseKeyPan();
});

/** 工具列與畫布共享的真機器落子意圖 */
const { armedMachineId, disarm } = usePlacementIntent();

/** 工具列拿取中按旋轉鍵累積的旋轉（0–3）；只在本畫布使用，不進 store */
const placementRotation = ref<Rotation>(0);

/** 換拿另一台、放下或解除拿取時歸 0，每次拿取都從未旋轉開始 */
watch(armedMachineId, () => {
    placementRotation.value = 0;
});

/** 從工具列拿取機器時離開畫線模式，兩種模式不並存 */
watch(armedMachineId, (machineId) => {
    if (machineId) drawMedia.value = null;
});

/**
 * 切換畫線模式：同媒質再按一次離開，另一媒質直接切換；進入時解除工具列拿取。
 * 手勢進行中、平移工具或設定面板開啟時不動作。
 * @param media 按下的鍵對應的媒質
 * @example
 * toggleDrawMedia('belt');
 */
function toggleDrawMedia(media: PortMedia): void {
    if (drag || editorStore.activeTool === 'pan' || keybindingStore.isSettingsPanelOpen) return;
    rotationFeedback.value = null;
    connectionFeedback.value = null;
    if (drawMedia.value === media) {
        drawMedia.value = null;
        return;
    }
    if (armedMachineId.value) disarm();
    drawMedia.value = media;
}

/** 傳送帶畫線模式鍵（預設 E） */
onComboTriggered('drawBelt', () => toggleDrawMedia('belt'));
/** 管道畫線模式鍵（預設 Q） */
onComboTriggered('drawPipe', () => toggleDrawMedia('pipe'));

/**
 * Esc 離開畫線模式（畫線中則一併取消該條）。
 * 以 window 捕獲階段監聽並停止傳遞：`useShortcuts` 的 `openSettings` 在 App 先註冊，
 * 冒泡階段無法搶先，不攔下的話同一次 Esc 會同時開啟快捷鍵設定。
 * 只在畫線模式中且設定面板未開時攔截，其餘 Esc 行為不受影響。
 */
useEventListener(
    window,
    'keydown',
    (event: KeyboardEvent) => {
        if (
            event.key !== 'Escape' ||
            !drawMedia.value ||
            keybindingStore.isSettingsPanelOpen ||
            isTypingTarget()
        )
            return;
        event.stopPropagation();
        event.preventDefault();
        if (drag?.kind === 'draw') {
            suppressPlacementClick = true;
            clearGesture();
        }
        drawMedia.value = null;
    },
    { capture: true },
);

/**
 * 拿取中的佔格預覽：游標所在格為設備左上角，與點擊落子使用同一格。
 * 以 L1 `canPlaceDevice` 預檢標示能否放下；只供顯示，不寫 store。
 * 平移工具、未武裝、游標不在畫布上或機型不存在時為 null。
 */
const placementPreview = computed(() => {
    const machineType = armedMachineId.value;
    const pointer = placementPointer.value;
    if (!machineType || !pointer || editorStore.activeTool === 'pan') return null;
    if (!getMachineById(machineType)) return null;
    /** offset 與 zoom 透過 screenToCell 成為依賴，縮放平移後自動重算 */
    const position = pointerCell(pointer);
    if (!position) return null;
    const rotation = placementRotation.value;
    return {
        machineType,
        position,
        rotation,
        valid: canPlaceDevice(
            { machineType, position, rotation },
            { devices: layoutStore.devices, pipelines: layoutStore.pipelines },
        ).ok,
    };
});

/**
 * 格點點擊時先預檢，再以高階 action 新增真機器；成功後解除拿取，
 * 要再放一台須重新點工具列（W1130 會議決定，取代原本的連續落子）。
 *
 * @param position 由 GridCanvas 換算的格點座標
 * @example
 * handleCellClick({ x: 3, y: 3, z: 0 });
 */
function handleCellClick(position: Position): void {
    if (drag || suppressPlacementClick || editorStore.activeTool === 'pan') return;
    const machineType = armedMachineId.value;
    if (!machineType) return;

    const machine = getMachineById(machineType);
    if (!machine) return;

    const rotation = placementRotation.value;
    const precheck = canPlaceDevice(
        { machineType, position, rotation },
        { devices: layoutStore.devices, pipelines: layoutStore.pipelines },
    );
    if (!precheck.ok) return;

    const placement = layoutStore.addDevice({
        id: crypto.randomUUID(),
        machineType,
        position,
        rotation,
        label: machine.name,
    });
    if (!placement.ok) return;
    disarm();
}

/**
 * V17-H1／#58：正式頁**不**在掛載時自動 `loadSnapshot(connected)`。
 * 示範快照屬 dev 用途（如 layout-store-preview）；空畫布驗收改靠手動放置。
 * 歷史情境隔離見 V17-H2。
 */
</script>

<template>
    <div
        ref="container"
        class="relative h-full w-full touch-none overflow-hidden"
        :class="
            panning || deviceDragPreview
                ? 'cursor-grabbing'
                : editorStore.activeTool === 'pan'
                  ? 'cursor-grab'
                  : connectionDraft || drawMedia || highlightedPort
                    ? 'cursor-crosshair'
                    : ''
        "
        @pointerdown="handlePointerDown"
        @pointermove="handlePointerMove"
        @pointerup="handlePointerEnd"
        @pointercancel="handlePointerEnd"
        @lostpointercapture="handlePointerEnd"
        @pointerleave="handlePointerLeave"
        @wheel.prevent="handleWheel"
        @contextmenu.prevent
    >
        <GridCanvas
            :devices="layoutStore.devices"
            :pipelines="layoutStore.pipelines"
            :disconnected-pipeline-ends="disconnectedPipelineEnds"
            :viewport-width="width"
            :viewport-height="height"
            :cell-size="cellSize"
            :offset="offset"
            :zoom="zoom"
            :screen-to-cell="screenToCell"
            :base-size="canvasStore.canvasSize"
            :outside-device-ids="outsideDeviceIds"
            :alerted-device-ids="alertedDeviceIds"
            :pipeline-ends="pipelineEnds"
            :unpowered-device-ids="unpoweredDeviceIds"
            :device-drag-preview="deviceDragPreview"
            :selected-device-ids="highlightedDeviceIds"
            :selection-box="selectionBox"
            :selected-pipeline-cells="highlightedPipelineCells"
            :placement-preview="placementPreview"
            :highlighted-port="highlightedPort"
            :connection-preview="connectionPreview"
            :connection-feedback="canvasFeedback"
            :mode-hint="drawModeHint"
            :ports="visiblePorts"
            :port-radius="PORT_DOT_RADIUS_PX"
            @cell-click="handleCellClick"
        />
    </div>
</template>
