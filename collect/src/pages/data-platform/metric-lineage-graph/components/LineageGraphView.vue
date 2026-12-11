<template>
  <div class="lineage-graph-view">
    <div ref="canvasRef" class="lineage-graph-view__canvas"></div>

    <div class="lineage-graph-view__legend">
      <div class="lineage-graph-view__legend-title">节点类型</div>
      <div v-for="item in legendItems" :key="item.type" class="lineage-graph-view__legend-item">
        <svg class="lineage-graph-view__legend-shape" viewBox="0 0 16 16" aria-hidden="true">
          <path
            :d="item.path"
            :fill="item.color"
            fill-opacity="0.26"
            :stroke="item.color"
            stroke-width="1.2"
            stroke-linejoin="round"
          />
        </svg>
        <span>{{ item.label }}</span>
      </div>
      <div class="lineage-graph-view__legend-hint">节点越大，关联边越多</div>
    </div>

    <div ref="minimapRef" class="lineage-graph-view__minimap-host"></div>
  </div>
</template>

<script lang="ts" setup>
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import G6, { type IG6GraphEvent, type IGroup, type IShape, type ModelConfig } from '@antv/g6';
import {
  lineageNodeTypeLabel,
  type LineageEdgeType,
  type LineageGraph,
  type LineageNodeType,
} from '../lineage.types';

defineOptions({ name: 'LineageGraphView' });

const props = defineProps<{
  graph: LineageGraph;
  highlightIds: string[];
}>();

const emit = defineEmits<{ (e: 'select', nodeId: string): void }>();

type NodeVisual = { shape: string; color: string; fill: string; radius?: number };
type EdgeVisual = { color: string; lineDash?: number[]; weak?: boolean };
type ThemeColors = { text: string; accent: string; edge: string };
type NodeStyleAttrs = {
  fill: string;
  stroke: string;
  lineWidth: number;
  radius: number;
  lineDash: number[];
  shadowColor: string;
  shadowBlur: number;
  cursor: string;
};
type LabelStyleAttrs = { fill: string; fontSize: number; fontWeight: number };
type NodeModelLike = { id?: string; lineageType?: LineageNodeType; size?: number | number[] };
type EdgeModelLike = { source?: unknown; target?: unknown; lineageEdgeType?: LineageEdgeType };
type LineageG6Graph = InstanceType<typeof G6.Graph>;

/** 基准尺寸，与 lineage.api.ts 的 NODE_WIDTH / NODE_HEIGHT 对齐；实际尺寸由 dagre 布局按关联度写入 */
const NODE_SIZE: [number, number] = [176, 62];

/**
 * 节点形状按类型区分，颜色只做辅助：
 * 事实表=直角矩形 / 维度=椭圆 / 原子=胶囊 / 派生=切角矩形 / 复合=六边形 / 主题域=菱形
 */
const NODE_VISUAL: Record<LineageNodeType, NodeVisual> = {
  fact: { shape: 'rect', color: '#38bdf8', fill: 'rgba(56, 189, 248, 0.16)', radius: 4 },
  dimension: { shape: 'ellipse', color: '#34d399', fill: 'rgba(52, 211, 153, 0.16)' },
  atomic: { shape: 'rect', color: '#818cf8', fill: 'rgba(129, 140, 248, 0.2)' },
  derived: { shape: 'lineage-cutcorner', color: '#f472b6', fill: 'rgba(244, 114, 182, 0.2)' },
  compound: { shape: 'lineage-hexagon', color: '#fbbf24', fill: 'rgba(251, 191, 36, 0.2)' },
  domain: { shape: 'diamond', color: '#22d3ee', fill: 'rgba(34, 211, 238, 0.16)' },
};

/**
 * depends / fact-metric 是血缘边，画实；
 * metric-dimension / domain-metric 是分类边（一个维度被十几个指标共用），画成极淡细线，
 * 只当背景上下文——否则 90 条分类边会把血缘链路糊成蜘蛛网。
 */
const EDGE_VISUAL: Record<LineageEdgeType, EdgeVisual> = {
  depends: { color: '#7c5cff' },
  'fact-metric': { color: '#22d3ee', lineDash: [6, 4] },
  'metric-dimension': { color: '#f59e0b', lineDash: [2, 3], weak: true },
  'domain-metric': { color: '#94a3b8', lineDash: [2, 4], weak: true },
};

/** 图例里的形状缩略，与画布上的形状一一对应 */
const LEGEND_SHAPE_PATH: Record<LineageNodeType, string> = {
  fact: 'M2.5 4h11v8h-11z',
  dimension: 'M1.5 8a6.5 4 0 1 0 13 0a6.5 4 0 1 0-13 0z',
  atomic: 'M5.6 3.8h4.8a4.2 4.2 0 0 1 0 8.4H5.6a4.2 4.2 0 0 1 0-8.4z',
  derived: 'M2.5 3.8h7.1l3.9 3.9v3.8a.5.5 0 0 1-.5.5H2.5a.5.5 0 0 1-.5-.5V4.3a.5.5 0 0 1 .5-.5z',
  compound: 'M5 3.5h6L14 8l-3 4.5H5L2 8z',
  domain: 'M8 2.2L13.8 8 8 13.8 2.2 8z',
};

const LEGEND_TYPES: LineageNodeType[] = ['fact', 'dimension', 'atomic', 'derived', 'compound', 'domain'];

const legendItems = LEGEND_TYPES.map((type) => ({
  type,
  label: lineageNodeTypeLabel[type],
  color: NODE_VISUAL[type].color,
  path: LEGEND_SHAPE_PATH[type],
}));

const canvasRef = ref<HTMLDivElement | null>(null);
const minimapRef = ref<HTMLDivElement | null>(null);

let g6Graph: LineageG6Graph | null = null;
let resizeObserver: ResizeObserver | null = null;
let shapesRegistered = false;

const readCssVar = (name: string, fallback: string): string => {
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return value || fallback;
};

const resolveThemeColors = (): ThemeColors => ({
  text: readCssVar('--ai-text', '#edf0f7'),
  accent: readCssVar('--ai-accent', '#7c5cff'),
  edge: readCssVar('--ai-text-mute', '#8b94a8'),
});

const createArrow = (color: string) => ({
  path: G6.Arrow.vee(5, 7, 0),
  fill: color,
  stroke: color,
});

/** 从 model.size 读高度，兼容 G6 把 size 归一成数组或数字两种情况 */
const resolveNodeHeight = (size: NodeModelLike['size']): number => {
  if (Array.isArray(size)) return size[1] ?? NODE_SIZE[1];
  if (typeof size === 'number') return size;
  return NODE_SIZE[1];
};

/** 标签字号跟随节点高度，保证放大后的节点字不至于空荡 */
const resolveFontSize = (height: number): number => Math.min(14, Math.max(11, Math.round(height / 5)));

/** 节点样式单一来源：构建与高亮共用，避免 updateItem 局部覆盖时丢掉 radius / 字号 */
const resolveNodeStyle = (
  nodeType: LineageNodeType,
  height: number,
  isEmphasized: boolean,
  theme: ThemeColors,
): NodeStyleAttrs => {
  const visual = NODE_VISUAL[nodeType] ?? NODE_VISUAL.atomic;
  return {
    fill: visual.fill,
    stroke: isEmphasized ? theme.accent : visual.color,
    lineWidth: isEmphasized ? 2.6 : 1.2,
    // 胶囊靠圆角实现，半径跟随高度，避免放大后圆角比例失真
    radius: nodeType === 'atomic' ? height / 2 : visual.radius ?? 0,
    lineDash: [],
    shadowColor: visual.color,
    shadowBlur: isEmphasized ? 16 : 0,
    cursor: 'pointer',
  };
};

const resolveLabelStyle = (
  height: number,
  isEmphasized: boolean,
  theme: ThemeColors,
): LabelStyleAttrs => ({
  fill: theme.text,
  fontSize: resolveFontSize(height),
  fontWeight: isEmphasized ? 700 : 500,
});

/**
 * 自定义形状只负责轮廓，标签绘制沿用 single-node 基类。
 * G6 v4 的连线交点在自定义类型下走矩形包围盒相交，因此箭头能正确落在轮廓边缘。
 */
type DrawShape = (cfg: ModelConfig, group: IGroup) => IShape;
/** G6 的 drawShape 声明参数为可选，这里把必填签名适配过去，避免在绘制体内做无意义判空 */
const asDrawShape = (fn: DrawShape): ((cfg?: ModelConfig, group?: IGroup) => IShape) =>
  fn as unknown as (cfg?: ModelConfig, group?: IGroup) => IShape;

const drawHexagon: DrawShape = (cfg, group) => {
  const size = (cfg.size ?? NODE_SIZE) as [number, number];
  const halfWidth = size[0] / 2;
  const halfHeight = size[1] / 2;
  const inset = Math.min(size[0] * 0.14, halfHeight);
  const path = [
    ['M', -halfWidth + inset, -halfHeight],
    ['L', halfWidth - inset, -halfHeight],
    ['L', halfWidth, 0],
    ['L', halfWidth - inset, halfHeight],
    ['L', -halfWidth + inset, halfHeight],
    ['L', -halfWidth, 0],
    ['Z'],
  ];
  return group.addShape('path', {
    attrs: { path, ...cfg.style },
    name: 'lineage-hexagon-key',
    draggable: true,
  }) as IShape;
};

const drawCutcorner: DrawShape = (cfg, group) => {
  const size = (cfg.size ?? NODE_SIZE) as [number, number];
  const halfWidth = size[0] / 2;
  const halfHeight = size[1] / 2;
  const cut = Math.min(size[1] * 0.42, 20);
  const path = [
    ['M', -halfWidth, -halfHeight],
    ['L', halfWidth - cut, -halfHeight],
    ['L', halfWidth, -halfHeight + cut],
    ['L', halfWidth, halfHeight],
    ['L', -halfWidth + cut, halfHeight],
    ['L', -halfWidth, halfHeight - cut],
    ['Z'],
  ];
  return group.addShape('path', {
    attrs: { path, ...cfg.style },
    name: 'lineage-cutcorner-key',
    draggable: true,
  }) as IShape;
};

const registerCustomShapes = (): void => {
  if (shapesRegistered) return;
  shapesRegistered = true;

  G6.registerNode('lineage-hexagon', { drawShape: asDrawShape(drawHexagon) }, 'single-node');
  G6.registerNode('lineage-cutcorner', { drawShape: asDrawShape(drawCutcorner) }, 'single-node');
};

const buildGraphData = () => {
  const theme = resolveThemeColors();

  return {
    nodes: props.graph.nodes.map((node) => {
      const width = node.width ?? NODE_SIZE[0];
      const height = node.height ?? NODE_SIZE[1];

      return {
        id: node.id,
        x: node.x,
        y: node.y,
        label: node.label,
        type: (NODE_VISUAL[node.type] ?? NODE_VISUAL.atomic).shape,
        lineageType: node.type,
        size: [width, height],
        style: resolveNodeStyle(node.type, height, false, theme),
        labelCfg: { style: resolveLabelStyle(height, false, theme) },
      };
    }),
    edges: props.graph.edges.map((edge) => {
      const visual = EDGE_VISUAL[edge.type] ?? EDGE_VISUAL.depends;
      return {
        id: edge.id,
        source: edge.source,
        target: edge.target,
        type: 'cubic-horizontal',
        lineageEdgeType: edge.type,
        style: {
          stroke: visual.color,
          lineWidth: visual.weak ? 0.9 : 1.3,
          opacity: visual.weak ? 0.3 : 1,
          lineDash: visual.lineDash ?? [],
          lineAppendWidth: 8,
          endArrow: visual.weak ? false : createArrow(visual.color),
        },
      };
    }),
  };
};

const getEndpointId = (endpoint: unknown): string => {
  if (typeof endpoint === 'string') return endpoint;
  if (endpoint && typeof endpoint === 'object' && 'id' in endpoint) {
    return String((endpoint as { id?: unknown }).id ?? '');
  }
  return '';
};

/**
 * 高亮只做「叠加」：链路节点描边换主色、加光晕、字重加粗；
 * 非链路节点保持原色满不透明，不做缩小/淡化——按大小和形状看结构才是主线。
 */
const applyHighlightStyles = (): void => {
  const instance = g6Graph;
  if (!instance) return;

  const activeIds = new Set(props.highlightIds ?? []);
  const hasHighlight = activeIds.size > 0;
  const theme = resolveThemeColors();

  instance.getNodes().forEach((nodeItem) => {
    const model = nodeItem.getModel() as NodeModelLike;
    const id = String(model.id ?? '');
    const nodeType = model.lineageType ?? 'atomic';
    const height = resolveNodeHeight(model.size);
    const isEmphasized = hasHighlight && activeIds.has(id);

    instance.updateItem(nodeItem, {
      style: resolveNodeStyle(nodeType, height, isEmphasized, theme),
      labelCfg: { style: resolveLabelStyle(height, isEmphasized, theme) },
    });
  });

  instance.getEdges().forEach((edgeItem) => {
    const model = edgeItem.getModel() as EdgeModelLike;
    const visual = EDGE_VISUAL[model.lineageEdgeType ?? 'depends'] ?? EDGE_VISUAL.depends;
    const sourceId = getEndpointId(model.source);
    const targetId = getEndpointId(model.target);
    const inChain = hasHighlight && activeIds.has(sourceId) && activeIds.has(targetId);
    const stroke = inChain ? theme.accent : visual.color;
    const isWeak = visual.weak === true && !inChain;
    let lineWidth = visual.weak ? 0.9 : 1.3;
    if (inChain) lineWidth = 2.6;

    instance.updateItem(edgeItem, {
      style: {
        stroke,
        lineWidth,
        opacity: isWeak ? 0.3 : 1,
        lineDash: visual.lineDash ?? [],
        endArrow: isWeak ? false : createArrow(stroke),
      },
    });
  });
};

const fitView = (): void => {
  const instance = g6Graph;
  if (!instance || instance.getNodes().length === 0) return;
  instance.fitView([28, 28, 28, 28]);
};

/** 聚焦缩放上限：链路节点少时 focusItems 会放得过大，这里压回可读区间 */
const FOCUS_ZOOM_CAP = 1.05;

/**
 * 默认视口只框住当前链路，而不是整张图。
 * 39 个节点全塞进一屏会被压到 0.15 倍，标签必然糊成一片；全图交给「适应屏幕」按钮。
 * 无链路时（未选中）退回整图适配。
 */
const applyViewport = (): void => {
  const instance = g6Graph;
  if (!instance) return;
  const ids = new Set(props.highlightIds ?? []);
  const chainItems = ids.size
    ? instance.getNodes().filter((item) => ids.has(String((item.getModel() as NodeModelLike).id ?? '')))
    : [];
  if (chainItems.length <= 1) {
    fitView();
    return;
  }
  instance.focusItems(chainItems, true);
  if (instance.getZoom() > FOCUS_ZOOM_CAP) {
    instance.zoomTo(FOCUS_ZOOM_CAP);
  }
};

const handleNodeClick = (event: IG6GraphEvent): void => {
  const nodeId = event.item?.getID();
  if (nodeId) emit('select', nodeId);
};

const refreshGraphData = (): void => {
  if (!g6Graph) return;
  g6Graph.changeData(buildGraphData());
  applyHighlightStyles();
  applyViewport();
};

const initializeGraph = (): void => {
  const canvasEl = canvasRef.value;
  const minimapEl = minimapRef.value;
  if (!canvasEl || !minimapEl) return;

  registerCustomShapes();

  const theme = resolveThemeColors();
  g6Graph = new G6.Graph({
    container: canvasEl,
    width: Math.max(canvasEl.clientWidth, 1),
    height: Math.max(canvasEl.clientHeight, 1),
    minZoom: 0.2,
    maxZoom: 3,
    // 同时作用于 fitView 与 focusItems，保证聚焦后链路四周留出呼吸空间
    fitViewPadding: [40, 40, 40, 40],
    modes: {
      default: ['drag-canvas', { type: 'zoom-canvas', sensitivity: 0.85 }, 'drag-node'],
    },
    plugins: [
      new G6.Minimap({
        container: minimapEl,
        size: [176, 110],
        type: 'keyShape',
        padding: 12,
      }),
    ],
    defaultNode: {
      type: 'rect',
      size: NODE_SIZE,
      style: {
        fill: 'rgba(124, 92, 255, 0.16)',
        stroke: theme.accent,
        lineWidth: 1.2,
        radius: 4,
      },
      labelCfg: {
        style: {
          fill: theme.text,
          fontSize: 12,
        },
      },
    },
    defaultEdge: {
      type: 'cubic-horizontal',
      style: {
        stroke: theme.edge,
        lineWidth: 1.2,
        lineAppendWidth: 8,
        endArrow: createArrow(theme.edge),
      },
    },
  });

  g6Graph.data(buildGraphData());
  g6Graph.render();
  g6Graph.on('node:click', handleNodeClick);
  applyHighlightStyles();
  applyViewport();

  resizeObserver = new ResizeObserver((entries) => {
    const entry = entries[0];
    if (!entry || !g6Graph) return;
    const { width, height } = entry.contentRect;
    g6Graph.changeSize(Math.max(Math.floor(width), 1), Math.max(Math.floor(height), 1));
  });
  resizeObserver.observe(canvasEl);
};

watch(() => props.graph, refreshGraphData, { deep: true });
// 选中 / 方向 / 深度变化会重算链路，这里同步重设视口，保证当前链路始终铺满可读区域
watch(
  () => props.highlightIds,
  () => {
    applyHighlightStyles();
    applyViewport();
  },
  { deep: true },
);

onMounted(initializeGraph);

onBeforeUnmount(() => {
  resizeObserver?.disconnect();
  resizeObserver = null;
  g6Graph?.destroy();
  g6Graph = null;
});

defineExpose({ fitView });
</script>

<style lang="less" scoped>
.lineage-graph-view {
  position: relative;
  width: 100%;
  height: 100%;
  min-height: 320px;
  overflow: hidden;
  border: 1px solid var(--ai-border);
  border-radius: var(--ai-radius-md);
  background: var(--ai-surface);
  box-shadow: var(--ai-ring);

  &__canvas {
    width: 100%;
    height: 100%;
  }

  &__legend {
    position: absolute;
    top: var(--ai-space-3);
    left: var(--ai-space-3);
    z-index: 3;
    display: flex;
    flex-direction: column;
    gap: var(--ai-space-1);
    padding: var(--ai-space-2) var(--ai-space-3);
    border: 1px solid var(--ai-border);
    border-radius: var(--ai-radius-sm);
    background: var(--ai-surface-solid);
    color: var(--ai-text-dim);
    font-family: var(--ai-font-sans);
    font-size: var(--ai-font-size-xs);
    pointer-events: none;
  }

  &__legend-title {
    color: var(--ai-text);
    font-weight: 600;
  }

  &__legend-item {
    display: flex;
    align-items: center;
    gap: var(--ai-space-2);
    white-space: nowrap;
  }

  &__legend-shape {
    flex: none;
    width: 14px;
    height: 14px;
  }

  &__legend-hint {
    margin-top: var(--ai-space-1);
    padding-top: var(--ai-space-1);
    border-top: 1px dashed var(--ai-border);
    color: var(--ai-text-mute);
  }

  &__minimap-host {
    position: absolute;
    right: var(--ai-space-3);
    bottom: var(--ai-space-3);
    z-index: 3;
    width: 176px;
    height: 110px;
    overflow: hidden;
    border: 1px solid var(--ai-border);
    border-radius: var(--ai-radius-sm);
    background: var(--ai-surface-solid);
    box-shadow: var(--ai-shadow-sm);

    :deep(.g6-minimap) {
      background: transparent;
    }
  }
}
</style>
