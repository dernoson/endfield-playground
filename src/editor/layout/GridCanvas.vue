<script setup lang="ts">
import { computed, type DeepReadonly } from 'vue';
import type { ScreenPoint } from './useGridViewport';
import { getMachineById } from '@/data/machines';
import type { Position } from '@/types/euclideanSpace';
import type { Rotation } from '@/types/editor';
import type { PlacedDevice, Pipeline, PortRef } from '@/types/layout';
import type { PortMedia } from '@/types/machine';
import { deviceSizeFromMachine } from '@/utils/layout/toFootprint';
import { resolveDisplayGrid } from '@/utils/portUtils';
import WarningIcon from '@/components/WarningIcon/Index.vue';
import DeviceShape from './shapes/DeviceShape.vue';
import PipelineShape from './shapes/PipelineShape.vue';
import type { Direction, PipelineEndDirections } from '@/utils/layout/pipelineTiles';
import { pipelineCellsInOrder } from '@/utils/layout/pipelineSplit';

/** GridCanvas 的唯讀輸入資料 */
interface Props {
    /** 要顯示的已放置設備 */
    devices: readonly DeepReadonly<PlacedDevice>[];
    /** 要顯示的管線 */
    pipelines: readonly DeepReadonly<Pipeline>[];
    /** L2 依既有衍生連線提供的斷線端點；展示層不自行判定連線是否合法。 */
    readonly disconnectedPipelineEnds?: readonly DisconnectedPipelineEnd[];
    /** L2 已映射的視覺埠點；展示層不讀取機型埠定義或呼叫埠幾何。 */
    readonly ports?: readonly RenderedPort[];
    /** 可見埠圓點的 viewBox 像素半徑；由 L2 同步命中範圍，高亮時不放大。 */
    readonly portRadius?: number;
    /** 容器命中的埠；只控制 highlight，不自行判定手勢或連線是否合法。 */
    readonly highlightedPort?: Readonly<PortRef> | null;
    /** 容器提供的錯誤訊息；本元件只顯示，不決定規則或觸發提交。 */
    readonly connectionFeedback?: string | null;
    /** 容器提供的模式操作提示（如畫線模式）；中性樣式，與錯誤訊息分開顯示 */
    readonly modeHint?: string | null;
    /** 本地 draft 的連續格座標與合法狀態；只畫預覽，不將它當作正式管線。 */
    readonly connectionPreview?: {
        /** 尚未提交的線，座標直接表示視覺位置，不額外加半格。 */
        readonly points: readonly Readonly<{
            /** 世界連續格 X 座標，尚未乘上 cellSize。 */
            x: number;
            /** 世界連續格 Y 座標，尚未乘上 cellSize。 */
            y: number;
        }>[];
        /** 非法目標時改以紅色顯示，避免彈窗中斷手勢。 */
        readonly invalid: boolean;
        /**
         * 已能換算成整數格路徑時的管線預覽；有值時改以對應媒質的半透明圖塊顯示，不畫 `points` 折線。
         * 只含本次新畫的格（延伸或接合時不含與既有管線共用的端點格）。
         */
        readonly pipeline?: {
            /** 媒質，決定傳送帶或管道素材 */
            readonly media: PortMedia;
            /** 軸對齊的格路徑，順序即物料流向 */
            readonly waypoints: readonly Readonly<Position>[];
            /** 起點接埠時出埠的行進方向，讓第一格畫成彎道 */
            readonly startDirection?: Direction;
            /** 終點接埠時進埠的行進方向，讓最後一格畫成彎道 */
            readonly endDirection?: Direction;
        } | null;
    } | null;
    /** 容器持有的拿起狀態（可多台，群組拖曳）；只影響顯示，不改寫已放設備 */
    deviceDragPreview?: readonly DeviceDragPreview[] | null;
    /** 目前被選取的設備（單選或框選群組），以藍色外框標示 */
    readonly selectedDeviceIds?: ReadonlySet<string>;
    /** 右鍵框選中的範圍（格，含邊界格）；只畫框，不判定選到哪些設備 */
    readonly selectionBox?: SelectionBox | null;
    /** 被選取的管線格（平面座標，已去重）；每格畫藍色半透明方塊，不改管線本身外觀 */
    readonly selectedPipelineCells?: readonly Readonly<{
        /** 格 X */
        x: number;
        /** 格 Y */
        y: number;
    }>[];
    /** 每一格的像素尺寸 */
    cellSize?: number;
    /** 容器可用寬度，單位為像素 */
    viewportWidth?: number;
    /** 容器可用高度，單位為像素 */
    viewportHeight?: number;
    /** 世界原點在視窗內的像素位置 */
    offset?: ScreenPoint;
    /** 視窗縮放倍率 */
    zoom?: number;
    /** 由容器提供的座標換算；未提供時以目前視窗 props 換算 */
    screenToCell?: (point: ScreenPoint) => Position;
    /** 基地格數；null 表示自由畫布，只接受容器映射的純尺寸 */
    baseSize?: { w: number; h: number } | null;
    /** 容器計算的出界設備識別清單 */
    outsideDeviceIds?: readonly string[];
    /** 有驗證警示的設備識別，供設備格子切換顏色。 */
    readonly alertedDeviceIds?: ReadonlySet<string>;
    /** 管線 id → 兩端接到的埠方向；未列出或未接埠的端點沿路徑方向畫直線 */
    readonly pipelineEnds?: ReadonlyMap<string, PipelineEndDirections>;
    /** 容器判定為缺電的設備識別；本元件只轉給 DeviceShape 顯示，不自行計算電力。 */
    readonly unpoweredDeviceIds?: ReadonlySet<string>;
    /** 拿取中的佔格預覽；只畫在游標所在格，不是已放置的設備。 */
    readonly placementPreview?: {
        /** 正在拿取的機型 */
        readonly machineType: string;
        /** 預覽左上角格，與點擊落子使用同一格 */
        readonly position: Readonly<Position>;
        /** 拿取中按旋轉鍵累積的旋轉（0–3）；佔格框用旋轉後寬高 */
        readonly rotation: Rotation;
        /** 容器以 L1 預檢判定能否放下；false 時改以紅色標示 */
        readonly valid: boolean;
    } | null;
}

/** 一台被拿起設備的預覽 */
interface DeviceDragPreview {
    /** 被拿起設備的實例識別；查無 ID 時不影響其他設備 */
    readonly deviceId: string;
    /** 尚未提交的格位置 */
    readonly position: Readonly<Position>;
    /** 尚未提交的旋轉步數（拖曳中按旋轉鍵會改變） */
    readonly rotation: Rotation;
}

/** 框選範圍（格） */
interface SelectionBox {
    /** 左上角格 X */
    readonly x: number;
    /** 左上角格 Y */
    readonly y: number;
    /** 寬（格） */
    readonly width: number;
    /** 高（格） */
    readonly height: number;
}

/** 單一設備交給 DeviceShape 的外形尺寸（格） */
interface RenderedDeviceSize {
    /** 寬度（格） */
    width: number;
    /** 高度（格） */
    height: number;
}

/** 已放置設備的外形：原始尺寸交給 DeviceShape，旋轉後尺寸給遮罩 */
interface RenderedDeviceFootprint extends RenderedDeviceSize {
    /** 旋轉後寬度（格），即實際佔格 */
    displayWidth: number;
    /** 旋轉後高度（格），即實際佔格 */
    displayHeight: number;
}

/** 用於埠繪製的 plain 資料，沿用共用埠身分並明列世界連續格座標。 */
interface RenderedPort extends PortRef {
    /** Vue 列表的穩定識別，避免同設備不同方向或索引互相覆蓋。 */
    readonly key: string;
    /** 展示埠所屬媒質，不在展示層推斷連線規則。 */
    readonly media: PortMedia;
    /** 視覺埠邊心的世界連續格 X 座標，不是螢幕像素。 */
    readonly x: number;
    /** 視覺埠邊心的世界連續格 Y 座標，不是外側錨點格索引。 */
    readonly y: number;
}

/** 管線端點未接上設備時的唯讀展示資料，與驗證系統的設備錯誤分開。 */
interface DisconnectedPipelineEnd {
    /** 所屬管線識別，供穩定渲染與無障礙說明使用。 */
    readonly pipelineId: string;
    /** 未接上的是路徑起點或終點。 */
    readonly endpoint: 'from' | 'to';
    /** 使用既有圖示的媒質配色：belt 黃色、pipe 青色。 */
    readonly media: PortMedia;
    /** 管線外側錨點格；繪製時對齊該格中心，不跟隨設備移動。 */
    readonly position: Readonly<Position>;
}

/** 圖示維持固定 viewBox 像素大小，縮放只改世界位置，不讓警示縮到難以辨識。 */
const WARNING_ICON_SIZE_PX = 18;
/** 圖示放在未連接端點右側，保留間隔以免覆蓋端點與截斷滑鼠操作。 */
const WARNING_ICON_GAP_PX = 6;

/** 外部傳入的唯讀佈局資料與畫布尺寸 */
const props = withDefaults(defineProps<Props>(), {
    cellSize: 28,
    viewportWidth: 640,
    viewportHeight: 400,
    offset: () => ({ x: 0, y: 0 }),
    zoom: 1,
    baseSize: null,
    outsideDeviceIds: () => [],
    deviceDragPreview: null,
    placementPreview: null,
    highlightedPort: null,
    connectionPreview: null,
    connectionFeedback: null,
    modeHint: null,
    selectedPipelineCells: () => [],
    ports: () => [],
    portRadius: 4,
    disconnectedPipelineEnds: () => [],
});

/** 畫布格點點擊事件；只傳座標，不決定是否放置設備 */
const emit = defineEmits<{
    /** 點擊格點，不在元件內寫入佈局 */
    'cell-click': [position: Position];
}>();

/** 格線與設備使用同一倍率，視窗外的世界座標不受限制 */
const scale = computed(() => props.cellSize * props.zoom);
/** 視窗覆蓋的世界格點範圍，邊緣多畫一圈以避免平移時缺線 */
const visibleRange = computed(() => ({
    left: Math.floor(-props.offset.x / scale.value) - 1,
    top: Math.floor(-props.offset.y / scale.value) - 1,
    right: Math.ceil((props.viewportWidth - props.offset.x) / scale.value) + 1,
    bottom: Math.ceil((props.viewportHeight - props.offset.y) / scale.value) + 1,
}));
/** 僅建立視窗內的垂直線，不按世界或基地大小展開 */
const columns = computed(() =>
    props.viewportWidth > 0 && props.viewportHeight > 0
        ? Array.from(
              { length: visibleRange.value.right - visibleRange.value.left + 1 },
              (_, i) => visibleRange.value.left + i,
          )
        : [],
);
/** 僅建立視窗內的水平線 */
const rows = computed(() =>
    props.viewportWidth > 0 && props.viewportHeight > 0
        ? Array.from(
              { length: visibleRange.value.bottom - visibleRange.value.top + 1 },
              (_, i) => visibleRange.value.top + i,
          )
        : [],
);
/** 格線、設備與管線共同套用的世界轉換 */
const worldTransform = computed(
    () => `translate(${props.offset.x} ${props.offset.y}) scale(${props.zoom})`,
);
/** 以設備識別查詢出界狀態，不改寫任何設備資料 */
const outsideDevices = computed(() => new Set(props.baseSize ? props.outsideDeviceIds : []));
/** 拿起中的設備 id → 預覽；查表用 */
const dragPreviewById = computed(
    () => new Map((props.deviceDragPreview ?? []).map((entry) => [entry.deviceId, entry])),
);
/** 拿起時替換同一台的顯示位置與旋轉，原位不保留另一份實體或標籤 */
const renderedDevices = computed(() =>
    props.devices.map((device) => {
        const preview = dragPreviewById.value.get(device.id);
        return preview
            ? { ...device, position: preview.position, rotation: preview.rotation }
            : device;
    }),
);

/**
 * 以 PortRef 三鍵比對，避免同設備的多個埠同時被 highlight。
 * @param port 正在繪製的埠
 * @returns 是否與容器傳入的 highlight 埠完全相符
 * @example
 * isHighlighted({ deviceId: 'src', portType: 'output', portIndex: 1 });
 */
function isHighlighted(port: PortRef): boolean {
    return (
        props.highlightedPort?.deviceId === port.deviceId &&
        props.highlightedPort.portType === port.portType &&
        props.highlightedPort.portIndex === port.portIndex
    );
}

/**
 * 以 SVG 本身的顯示矩形換算點擊格點，避免子元素成為 target 時座標漂移。
 *
 * @param event SVG 上的滑鼠點擊事件
 * @example
 * handleCanvasClick(event);
 */
function handleCanvasClick(event: MouseEvent): void {
    if (event.button !== 0 || props.viewportWidth <= 0 || props.viewportHeight <= 0) return;
    const svg = event.currentTarget as SVGSVGElement | null;
    if (!svg) return;

    const bounds = svg.getBoundingClientRect();
    if (bounds.width <= 0 || bounds.height <= 0) return;
    if (
        event.clientX < bounds.left ||
        event.clientX >= bounds.right ||
        event.clientY < bounds.top ||
        event.clientY >= bounds.bottom
    ) {
        return;
    }

    const point = {
        x: ((event.clientX - bounds.left) / bounds.width) * props.viewportWidth,
        y: ((event.clientY - bounds.top) / bounds.height) * props.viewportHeight,
    };
    const position = props.screenToCell?.(point) ?? {
        x: Math.floor((point.x - props.offset.x) / scale.value + 1e-9),
        y: Math.floor((point.y - props.offset.y) / scale.value + 1e-9),
        z: 0,
    };
    emit('cell-click', position);
}

/**
 * 每台設備交給 DeviceShape 的寬高（格）；查不到機器定義的設備不畫外形，與舊版逐格方塊一致。
 * `width`／`height` 是機器原始格數（週總表 W1130 契約），DeviceShape 依 `rotation` 自行對調；
 * 遮罩要蓋住實際佔格，因此另存旋轉後的 `displayWidth`／`displayHeight`。
 */
const deviceSizes = computed(() => {
    const result = new Map<string, RenderedDeviceFootprint>();

    for (const device of renderedDevices.value) {
        const machine = getMachineById(device.machineType);
        if (!machine) continue;

        const size = deviceSizeFromMachine(machine);
        const display = resolveDisplayGrid(size.x, size.y, device.rotation);
        result.set(device.id, {
            width: size.x,
            height: size.y,
            displayWidth: display.widthCells,
            displayHeight: display.heightCells,
        });
    }

    return result;
});

/** 拿取預覽的外形尺寸（格）：原始寬高交給 DeviceShape，旋轉後寬高給遮罩；機型查不到時不畫預覽 */
const placementSize = computed<RenderedDeviceFootprint | null>(() => {
    const preview = props.placementPreview;
    const machine = preview ? getMachineById(preview.machineType) : undefined;
    if (!preview || !machine) return null;
    const size = deviceSizeFromMachine(machine);
    const display = resolveDisplayGrid(size.x, size.y, preview.rotation);
    return {
        width: size.x,
        height: size.y,
        displayWidth: display.widthCells,
        displayHeight: display.heightCells,
    };
});

/**
 * 交給 PipelineShape 的管線資料；waypoints 複製成可變陣列以符合其 props 型別，
 * 只在管線本身變動時重建，不在每次重繪時產生新陣列。
 */
/** 拖曳預覽圖塊的不透明度；設計稿沒有規定（FIGMA_MAPPING 無對應），依使用者 2026-12-07 指示用 50% */
const PIPELINE_PREVIEW_OPACITY = 0.5;

/**
 * 拖曳中的管線預覽：waypoints 複製成可變陣列交給 PipelineShape，並展開逐格供不合法時鋪紅色遮罩。
 * 沒有整數格路徑（例如從埠拉線尚未命中目標）時為 null，改畫 `points` 折線。
 */
const previewPipeline = computed(() => {
    const pipeline = props.connectionPreview?.pipeline;
    if (!pipeline) return null;
    const waypoints = pipeline.waypoints.map((point) => ({ ...point }));
    return { ...pipeline, waypoints, cells: pipelineCellsInOrder(waypoints) };
});

const renderedPipelines = computed(() =>
    props.pipelines.map((pipeline) => ({
        id: pipeline.id,
        kind: pipeline.media,
        waypoints: pipeline.waypoints.map((waypoint) => ({ ...waypoint })),
    })),
);
</script>

<template>
    <!-- 畫布底色 #3C3C3C、格線 #595757、基地白色虛線 7／7：設計稿 Canvas 2063:23、grid 2783:856、DashLine 2176:53；不分淺深色 -->
    <div class="relative h-full w-full overflow-hidden bg-[#3c3c3c]">
        <svg
            width="100%"
            height="100%"
            :viewBox="`0 0 ${Math.max(1, props.viewportWidth)} ${Math.max(1, props.viewportHeight)}`"
            preserveAspectRatio="none"
            class="block select-none"
            role="img"
            aria-label="格點佈局，可拖曳埠連線、拖曳設備移位、拖曳空白平移，選取機器後可點擊格點放置"
            @click="handleCanvasClick"
        >
            <title>格點佈局；拖曳埠可連線，拖曳設備可移位，拖曳空白或按住滑鼠中鍵可平移</title>

            <g :transform="worldTransform">
                <!-- 格線 -->
                <g class="stroke-[#595757]" stroke-width="1">
                    <line
                        v-for="column in columns"
                        :key="`vertical-grid-${column}`"
                        :x1="column * props.cellSize"
                        :y1="visibleRange.top * props.cellSize"
                        :x2="column * props.cellSize"
                        :y2="visibleRange.bottom * props.cellSize"
                    />
                    <line
                        v-for="row in rows"
                        :key="`horizontal-grid-${row}`"
                        :x1="visibleRange.left * props.cellSize"
                        :y1="row * props.cellSize"
                        :x2="visibleRange.right * props.cellSize"
                        :y2="row * props.cellSize"
                    />
                </g>

                <!-- 設備佔格與標籤 -->
                <g
                    v-for="device in renderedDevices"
                    :key="device.id"
                    :data-device-id="device.id"
                    :data-device-dragging="dragPreviewById.has(device.id) || undefined"
                    :class="{ 'out-of-base': outsideDevices.has(device.id) }"
                >
                    <title>
                        {{ device.label ?? device.machineType
                        }}{{ dragPreviewById.has(device.id) ? '：拖曳中' : ''
                        }}{{ outsideDevices.has(device.id) ? '：Error，設備超出基地範圍' : '' }}
                    </title>
                    <!-- 設備外形：DeviceShape 以 (0,0) 為左上角繪製，位置沿用 position × cellSize -->
                    <g
                        v-if="deviceSizes.get(device.id)"
                        :transform="`translate(${device.position.x * props.cellSize}, ${device.position.y * props.cellSize})`"
                    >
                        <!-- 有驗證警示時在設備外形底下鋪半透明紅色（沿用 #84 的設備標紅）；畫在下層讓頭像不被染色，對齊設計稿 2570:433 -->
                        <rect
                            v-if="props.alertedDeviceIds?.has(device.id)"
                            data-testid="device-alert-mask"
                            :width="deviceSizes.get(device.id)!.displayWidth * props.cellSize"
                            :height="deviceSizes.get(device.id)!.displayHeight * props.cellSize"
                            class="pointer-events-none fill-red-500"
                            fill-opacity="0.35"
                        />
                        <DeviceShape
                            :machine-type="device.machineType"
                            :width="deviceSizes.get(device.id)!.width"
                            :height="deviceSizes.get(device.id)!.height"
                            :rotation="device.rotation"
                            :grid-size="props.cellSize"
                            :dragging="dragPreviewById.has(device.id)"
                            :selected="props.selectedDeviceIds?.has(device.id) ?? false"
                            :unpowered="props.unpoweredDeviceIds?.has(device.id) ?? false"
                        />
                        <!-- 拖曳中疊一層半透明藍色遮罩，標示被拿起的設備 -->
                        <rect
                            v-if="dragPreviewById.has(device.id)"
                            data-testid="device-drag-mask"
                            :width="deviceSizes.get(device.id)!.displayWidth * props.cellSize"
                            :height="deviceSizes.get(device.id)!.displayHeight * props.cellSize"
                            class="pointer-events-none fill-sky-400"
                            fill-opacity="0.25"
                        />
                    </g>
                    <text
                        v-if="outsideDevices.has(device.id)"
                        :x="device.position.x * props.cellSize"
                        :y="device.position.y * props.cellSize - 4"
                        class="fill-red-600 text-[12px] dark:fill-red-400"
                    >
                        Error：超出基地
                    </text>
                </g>

                <!-- 管線：逐格素材由 PipelineShape 繪製，每塊對齊格子左上角 -->
                <PipelineShape
                    v-for="pipeline in renderedPipelines"
                    :key="pipeline.id"
                    :data-pipeline-id="pipeline.id"
                    :waypoints="pipeline.waypoints"
                    :kind="pipeline.kind"
                    :cell-size="props.cellSize"
                    :start-direction="props.pipelineEnds?.get(pipeline.id)?.start"
                    :end-direction="props.pipelineEnds?.get(pipeline.id)?.end"
                />
                <!-- 選取的管線格：沿用框選色 #1CAEFD／#1BADFC，疊在管線上；不攔截事件 -->
                <rect
                    v-for="cell in props.selectedPipelineCells"
                    :key="`${cell.x},${cell.y}`"
                    data-selected-pipeline-cell
                    :x="cell.x * props.cellSize"
                    :y="cell.y * props.cellSize"
                    :width="props.cellSize"
                    :height="props.cellSize"
                    class="pointer-events-none fill-[#1caefd] stroke-[#1badfc]"
                    fill-opacity="0.35"
                    stroke-width="1"
                    vector-effect="non-scaling-stroke"
                />
                <!-- 拿取預覽：沿用拖曳的半透明外形與遮罩，可放為藍色、不可放為紅色；不攔截點擊 -->
                <g
                    v-if="props.placementPreview && placementSize"
                    data-placement-preview
                    :data-valid="props.placementPreview.valid"
                    class="pointer-events-none"
                    :transform="`translate(${props.placementPreview.position.x * props.cellSize}, ${props.placementPreview.position.y * props.cellSize})`"
                >
                    <DeviceShape
                        :machine-type="props.placementPreview.machineType"
                        :width="placementSize.width"
                        :height="placementSize.height"
                        :rotation="props.placementPreview.rotation"
                        :grid-size="props.cellSize"
                        :dragging="true"
                    />
                    <rect
                        :width="placementSize.displayWidth * props.cellSize"
                        :height="placementSize.displayHeight * props.cellSize"
                        :class="props.placementPreview.valid ? 'fill-sky-400' : 'fill-red-500'"
                        :fill-opacity="props.placementPreview.valid ? 0.25 : 0.35"
                    />
                </g>
                <!-- 右鍵框選範圍：設計稿 2570:421 選取色 #1CAEFD 10% 底、#1BADFC 邊線；不攔截事件 -->
                <rect
                    v-if="props.selectionBox"
                    data-selection-box
                    :x="props.selectionBox.x * props.cellSize"
                    :y="props.selectionBox.y * props.cellSize"
                    :width="props.selectionBox.width * props.cellSize"
                    :height="props.selectionBox.height * props.cellSize"
                    class="pointer-events-none fill-[#1caefd] stroke-[#1badfc]"
                    fill-opacity="0.1"
                    stroke-width="1"
                    vector-effect="non-scaling-stroke"
                />
                <!-- draft 使用獨立圖層，不混入正式 pipelines：有整數格路徑時畫半透明圖塊，不合法時每格鋪紅色（同拿取預覽的不可放色） -->
                <g
                    v-if="props.connectionPreview && previewPipeline"
                    data-connection-preview
                    :data-invalid="props.connectionPreview.invalid"
                    class="pointer-events-none"
                >
                    <g :opacity="PIPELINE_PREVIEW_OPACITY">
                        <PipelineShape
                            :waypoints="previewPipeline.waypoints"
                            :kind="previewPipeline.media"
                            :cell-size="props.cellSize"
                            :start-direction="previewPipeline.startDirection"
                            :end-direction="previewPipeline.endDirection"
                        />
                    </g>
                    <template v-if="props.connectionPreview.invalid">
                        <rect
                            v-for="cell in previewPipeline.cells"
                            :key="`${cell.x},${cell.y}`"
                            :x="cell.x * props.cellSize"
                            :y="cell.y * props.cellSize"
                            :width="props.cellSize"
                            :height="props.cellSize"
                            class="fill-red-500"
                            fill-opacity="0.35"
                        />
                    </template>
                </g>
                <!-- 尚無整數格路徑時（從埠拉線未命中目標）以連續座標虛線跟隨游標 -->
                <polyline
                    v-else-if="props.connectionPreview"
                    data-connection-preview
                    :data-invalid="props.connectionPreview.invalid"
                    :points="
                        props.connectionPreview.points
                            .map(
                                (point) =>
                                    `${point.x * props.cellSize},${point.y * props.cellSize}`,
                            )
                            .join(' ')
                    "
                    fill="none"
                    :class="
                        props.connectionPreview.invalid ? 'stroke-red-500' : 'stroke-yellow-500'
                    "
                    stroke-width="3"
                    stroke-dasharray="6 4"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    vector-effect="non-scaling-stroke"
                    class="pointer-events-none"
                />
                <!-- 埠畫在設備及管線之上；命中由容器統一處理，不讓圓點攔截事件。 -->
                <g class="pointer-events-none" data-ports>
                    <circle
                        v-for="port in props.ports"
                        :key="port.key"
                        :data-port-device="port.deviceId"
                        :data-port-type="port.portType"
                        :data-port-index="port.portIndex"
                        :data-port-media="port.media"
                        :data-port-highlighted="isHighlighted(port) || undefined"
                        :cx="port.x * props.cellSize"
                        :cy="port.y * props.cellSize"
                        :r="props.portRadius / props.zoom"
                        :class="
                            isHighlighted(port)
                                ? props.connectionPreview?.invalid
                                    ? 'fill-red-500'
                                    : 'fill-yellow-400'
                                : port.portType === 'input'
                                  ? 'fill-sky-400'
                                  : 'fill-emerald-400'
                        "
                        class="stroke-zinc-900"
                        stroke-width="1.5"
                        vector-effect="non-scaling-stroke"
                    >
                        <title>
                            {{ port.portType === 'input' ? '輸入' : '輸出' }}埠
                            {{ port.portIndex + 1 }}（{{
                                port.media === 'belt' ? '傳送帶' : '水管'
                            }}）
                        </title>
                    </circle>
                </g>
                <!-- 沿用其他作者交付的驚嘆號元件，只展示 L2 提供的斷線端點。 -->
                <g
                    v-for="end in props.disconnectedPipelineEnds"
                    :key="`${end.pipelineId}-${end.endpoint}`"
                    data-pipeline-warning
                    :data-pipeline-id="end.pipelineId"
                    :data-endpoint="end.endpoint"
                    :data-media="end.media"
                    role="img"
                    :aria-label="`管線 ${end.pipelineId} ${end.endpoint === 'from' ? '起點' : '終點'}未連接設備`"
                    class="pointer-events-none"
                >
                    <title>{{ end.endpoint === 'from' ? '管線起點' : '管線終點' }}未連接設備</title>
                    <WarningIcon
                        :size="WARNING_ICON_SIZE_PX / props.zoom"
                        :color="end.media === 'pipe' ? 'cyan' : 'yellow'"
                        :x="
                            (end.position.x + 0.5) * props.cellSize +
                            WARNING_ICON_GAP_PX / props.zoom
                        "
                        :y="
                            (end.position.y + 0.5) * props.cellSize -
                            WARNING_ICON_SIZE_PX / (2 * props.zoom)
                        "
                    />
                </g>
                <!-- 基地是世界座標框線；不攔截落子，也不限制視角 -->
                <rect
                    v-if="props.baseSize"
                    data-base-region
                    x="0"
                    y="0"
                    :width="props.baseSize.w * props.cellSize"
                    :height="props.baseSize.h * props.cellSize"
                    fill="none"
                    class="pointer-events-none stroke-white"
                    stroke-width="1"
                    stroke-dasharray="7 7"
                    vector-effect="non-scaling-stroke"
                />
            </g>
        </svg>
        <!-- 非彈窗狀態訊息由展示層統一呈現，避免 L2 容器承擔視覺樣式。 -->
        <p
            v-if="props.connectionFeedback"
            role="status"
            class="pointer-events-none absolute top-3 left-3 rounded bg-red-950/90 px-3 py-2 text-sm text-red-100"
        >
            {{ props.connectionFeedback }}
        </p>
        <!-- 模式提示：畫布頂部置中、頂欄下方，中性樣式以免看成錯誤。 -->
        <p
            v-if="props.modeHint"
            data-mode-hint
            class="pointer-events-none absolute top-24 left-1/2 -translate-x-1/2 rounded bg-neutral-900/90 px-3 py-2 text-sm whitespace-nowrap text-neutral-100"
        >
            {{ props.modeHint }}
        </p>
    </div>
</template>
