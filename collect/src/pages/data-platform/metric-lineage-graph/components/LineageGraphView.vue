<template>
  <div class="lineage-graph-view">
    <div ref="canvasRef" class="lineage-graph-view__canvas"></div>

    <div class="lineage-graph-view__legend">
      <div class="lineage-graph-view__legend-title">节点类型</div>
      <div v-for="item in legendItems" :key="item.type" class="lineage-graph-view__legend-item">
        <span class="lineage-graph-view__legend-dot" :style="{ '--legend-color': item.color }"></span>
        <span>{{ item.label }}</span>
      </div>
    </div>

    <div ref="minimapRef" class="lineage-graph-view__minimap-host"></div>
  </div>
</template>

<script lang="ts" setup>
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import G6, { type IG6GraphEvent } from '@antv/g6';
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

type NodeVisual = { shape: string; color: string; fill: string; lineDash?: number[] };
type EdgeVisual = { color: string; lineDash?: number[] };
type ThemeColors = { text: string; accent: string; edge: string };
type NodeModelLike = { id?: string; lineageType?: LineageNodeType };
type EdgeModelLike = { source?: unknown; target?: unknown; lineageEdgeType?: LineageEdgeType };
type LineageG6Graph = InstanceType<typeof G6.Graph>;

const NODE_SIZE: [number, number] = [176, 62];
// 选中节点后按尺寸分级：链路内放大、链路外缩小，配合描边/淡化形成强弱对比
const ACTIVE_SCALE = 1.15;
const INACTIVE_SCALE = 0.78;

const NODE_VISUAL: Record<LineageNodeType, NodeVisual> = {
  fact: { shape: 'rect', color: '#38bdf8', fill: 'rgba(56, 189, 248, 0.16)' },
  dimension: { shape: 'ellipse', color: '#34d399', fill: 'rgba(52, 211, 153, 0.16)' },
  atomic: { shape: 'rect', color: '#818cf8', fill: 'rgba(129, 140, 248, 0.18)' },
  derived: { shape: 'rect', color: '#f472b6', fill: 'rgba(244, 114, 182, 0.18)' },
  compound: { shape: 'rect', color: '#fbbf24', fill: 'rgba(251, 191, 36, 0.18)' },
  domain: { shape: 'diamond', color: '#22d3ee', fill: 'rgba(34, 211, 238, 0.16)' },
};

const EDGE_VISUAL: Record<LineageEdgeType, EdgeVisual> = {
  depends: { color: '#7c5cff' },
  'fact-metric': { color: '#22d3ee', lineDash: [6, 4] },
  'metric-dimension': { color: '#f59e0b', lineDash: [3, 3] },
  'domain-metric': { color: '#94a3b8', lineDash: [2, 4] },
};

const LEGEND_TYPES: LineageNodeType[] = ['fact', 'dimension', 'atomic', 'derived', 'compound', 'domain'];

const legendItems = LEGEND_TYPES.map((type) => ({
  type,
  label: lineageNodeTypeLabel[type],
  color: NODE_VISUAL[type].color,
}));

const canvasRef = ref<HTMLDivElement | null>(null);
const minimapRef = ref<HTMLDivElement | null>(null);

let g6Graph: LineageG6Graph | null = null;
let resizeObserver: ResizeObserver | null = null;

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

const buildGraphData = () => {
  const theme = resolveThemeColors();

  return {
    nodes: props.graph.nodes.map((node) => {
      const visual = NODE_VISUAL[node.type] ?? NODE_VISUAL.atomic;
      return {
        id: node.id,
        x: node.x,
        y: node.y,
        label: node.label,
        type: visual.shape,
        lineageType: node.type,
        size: NODE_SIZE,
        style: {
          fill: visual.fill,
          stroke: visual.color,
          lineWidth: 1.2,
          radius: visual.shape === 'rect' ? 8 : 0,
          lineDash: visual.lineDash ?? [],
          shadowColor: visual.color,
          shadowBlur: 0,
          cursor: 'pointer',
        },
        labelCfg: {
          style: {
            fill: theme.text,
            fontSize: 12,
            fontWeight: 500,
          },
        },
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
          lineWidth: 1.2,
          lineDash: visual.lineDash ?? [],
          lineAppendWidth: 8,
          endArrow: createArrow(visual.color),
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

const applyHighlightStyles = (): void => {
  const instance = g6Graph;
  if (!instance) return;

  const activeIds = new Set(props.highlightIds ?? []);
  const hasHighlight = activeIds.size > 0;
  const theme = resolveThemeColors();

  instance.getNodes().forEach((nodeItem) => {
    const model = nodeItem.getModel() as NodeModelLike;
    const id = String(model.id ?? '');
    const visual = NODE_VISUAL[model.lineageType ?? 'atomic'] ?? NODE_VISUAL.atomic;
    const isActive = !hasHighlight || activeIds.has(id);
    const isEmphasized = hasHighlight && activeIds.has(id);

    let scale = 1;
    if (hasHighlight) scale = isEmphasized ? ACTIVE_SCALE : INACTIVE_SCALE;
    const nodeSize: [number, number] = [
      Math.round(NODE_SIZE[0] * scale),
      Math.round(NODE_SIZE[1] * scale),
    ];

    let lineWidth = 0.8;
    if (isActive) lineWidth = 1.2;
    if (isEmphasized) lineWidth = 2.8;

    let fontSize = 12;
    if (isEmphasized) fontSize = 13;
    else if (!isActive) fontSize = 10;

    let fontWeight = 500;
    if (isEmphasized) fontWeight = 700;

    instance.updateItem(nodeItem, {
      size: nodeSize,
      style: {
        fill: visual.fill,
        stroke: isEmphasized ? theme.accent : visual.color,
        lineWidth,
        opacity: isActive ? 1 : 0.18,
        fillOpacity: isActive ? 1 : 0.08,
        lineDash: visual.lineDash ?? [],
        shadowColor: visual.color,
        shadowBlur: isEmphasized ? 14 : 0,
      },
      labelCfg: {
        style: {
          fill: theme.text,
          opacity: isActive ? 1 : 0.22,
          fontSize,
          fontWeight,
        },
      },
    });
  });

  instance.getEdges().forEach((edgeItem) => {
    const model = edgeItem.getModel() as EdgeModelLike;
    const visual = EDGE_VISUAL[model.lineageEdgeType ?? 'depends'] ?? EDGE_VISUAL.depends;
    const sourceId = getEndpointId(model.source);
    const targetId = getEndpointId(model.target);
    const inChain = hasHighlight && activeIds.has(sourceId) && activeIds.has(targetId);
    const isVisible = !hasHighlight || inChain;
    const stroke = inChain ? theme.accent : visual.color;

    instance.updateItem(edgeItem, {
      style: {
        stroke,
        lineWidth: inChain ? 2.8 : 1.2,
        opacity: isVisible ? 1 : 0.1,
        lineDash: visual.lineDash ?? [],
        endArrow: createArrow(stroke),
      },
    });
  });

  // 节点尺寸变更后需整体重绘一次，让边端点按新的节点包围盒重新锚定
  instance.paint();
};

const fitView = (): void => {
  const instance = g6Graph;
  if (!instance || instance.getNodes().length === 0) return;
  instance.fitView([28, 28, 28, 28]);
};

const handleNodeClick = (event: IG6GraphEvent): void => {
  const nodeId = event.item?.getID();
  if (nodeId) emit('select', nodeId);
};

const refreshGraphData = (): void => {
  if (!g6Graph) return;
  g6Graph.changeData(buildGraphData());
  applyHighlightStyles();
  fitView();
};

const initializeGraph = (): void => {
  const canvasEl = canvasRef.value;
  const minimapEl = minimapRef.value;
  if (!canvasEl || !minimapEl) return;

  const theme = resolveThemeColors();
  g6Graph = new G6.Graph({
    container: canvasEl,
    width: Math.max(canvasEl.clientWidth, 1),
    height: Math.max(canvasEl.clientHeight, 1),
    minZoom: 0.2,
    maxZoom: 3,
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
        radius: 8,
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
  fitView();

  resizeObserver = new ResizeObserver((entries) => {
    const entry = entries[0];
    if (!entry || !g6Graph) return;
    const { width, height } = entry.contentRect;
    g6Graph.changeSize(Math.max(Math.floor(width), 1), Math.max(Math.floor(height), 1));
  });
  resizeObserver.observe(canvasEl);
};

watch(() => props.graph, refreshGraphData, { deep: true });
watch(() => props.highlightIds, applyHighlightStyles, { deep: true });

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

  &__legend-dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--legend-color);
    box-shadow: 0 0 0 2px color-mix(in srgb, var(--legend-color) 24%, transparent);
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
