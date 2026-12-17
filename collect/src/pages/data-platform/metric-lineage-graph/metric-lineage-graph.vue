<!--
  指标血缘图谱（页面集成层）
  ============================================================================
  页面持有全部状态与编排：图谱加载、主题域过滤、方向/深度追溯、三视图切换、
  图表展示切换、详情面板取数。四个视图组件只接收 props 并回抛 select，
  不各自维护选中态，确保图、表、详情两侧始终来自同一份 traceItems。
  ============================================================================
-->
<template>
  <div class="metric-lineage-page">
    <div class="page-head">
      <div>
        <h5>指标血缘图谱</h5>
        <p class="page-desc">
          从原子指标到派生 / 复合指标的依赖链路，支持上游溯源与下游影响分析；
          语义模型与主题域全景共享同一份选中节点与口径详情。
        </p>
      </div>
      <el-tag type="success" effect="plain">只读分析</el-tag>
    </div>

    <el-skeleton :loading="graphLoading" animated :rows="8">
      <el-tabs v-model="mainView" class="lineage-tabs">
        <el-tab-pane label="血缘视图" name="lineage">
          <div class="lineage-toolbar">
            <el-radio-group v-model="direction" size="small">
              <el-radio-button value="upstream">上游 · 我依赖谁</el-radio-button>
              <el-radio-button value="downstream">下游 · 影响谁</el-radio-button>
            </el-radio-group>

            <div class="toolbar-item">
              <span class="toolbar-label">追溯深度</span>
              <el-input-number
                v-model="depthLimit"
                size="small"
                controls-position="right"
                :min="1"
                :max="depthMax"
                :width="96"
              />
            </div>

            <div class="toolbar-item">
              <span class="toolbar-label">主题域</span>
              <el-select
                v-model="domainFilter"
                size="small"
                clearable
                placeholder="全部主题域"
                style="width: 160px"
              >
                <el-option v-for="domain in domainOptions" :key="domain" :label="domain" :value="domain" />
              </el-select>
            </div>

            <el-radio-group v-model="presentMode" size="small">
              <el-radio-button value="graph">图谱</el-radio-button>
              <el-radio-button value="table">影响表</el-radio-button>
            </el-radio-group>

            <el-button size="small" :disabled="presentMode !== 'graph'" @click="fitGraph">
              适应屏幕
            </el-button>
            <el-button size="small" @click="detailCollapsed = !detailCollapsed">
              {{ detailCollapsed ? '显示详情' : '隐藏详情' }}
            </el-button>
          </div>

          <div class="lineage-body">
            <div class="lineage-main">
              <el-empty v-if="filteredGraph.nodes.length === 0" description="当前主题域暂无血缘数据" />
              <LineageGraphView
                v-else-if="presentMode === 'graph'"
                ref="graphViewRef"
                :graph="filteredGraph"
                :highlight-ids="highlightIds"
                @select="onSelect"
              />
              <ImpactTableView
                v-else
                :graph="filteredGraph"
                :trace-items="traceItems"
                :direction="direction"
                @select="onSelect"
                @update:direction="onDirectionUpdate"
              />
            </div>
            <aside v-if="!detailCollapsed" class="detail-aside">
              <MetricDetailPanel :detail="detail" :loading="detailLoading" />
            </aside>
          </div>
        </el-tab-pane>

        <el-tab-pane label="语义模型" name="semantic">
          <div class="view-with-detail">
            <div class="view-main">
              <SemanticModelView :graph="filteredGraph" @select="onSelect" />
            </div>
            <aside class="detail-aside">
              <MetricDetailPanel :detail="detail" :loading="detailLoading" />
            </aside>
          </div>
        </el-tab-pane>

        <el-tab-pane label="主题域全景" name="overview">
          <div class="view-with-detail">
            <div class="view-main">
              <DomainOverviewView :graph="filteredGraph" @select="onSelect" />
            </div>
            <aside class="detail-aside">
              <MetricDetailPanel :detail="detail" :loading="detailLoading" />
            </aside>
          </div>
        </el-tab-pane>
      </el-tabs>
    </el-skeleton>
  </div>
</template>

<script lang="ts" setup>
import { computed, onMounted, ref, watch } from 'vue';
import { ElMessage } from 'element-plus';
import { fetchMetricDetail, type MetricDetail } from '../metric-catalog/metric.api';
import MetricDetailPanel from '../metric-catalog/components/MetricDetailPanel.vue';
import { fetchLineageGraph, layoutGraph, traceDownstream, traceUpstream } from './lineage.api';
import {
  lineageNodeTypeLabel,
  type LineageGraph,
  type LineageNode,
  type TraceItem,
} from './lineage.types';
import LineageGraphView from './components/LineageGraphView.vue';
import ImpactTableView from './components/ImpactTableView.vue';
import SemanticModelView from './components/SemanticModelView.vue';
import DomainOverviewView from './components/DomainOverviewView.vue';

defineOptions({ name: 'MetricLineageGraph' });

type Direction = 'upstream' | 'downstream';
type MainView = 'lineage' | 'semantic' | 'overview';
type PresentMode = 'graph' | 'table';

/** 默认选中主链起点，数据里存在时优先采用 */
const DEFAULT_NODE_ID = 'MTR_ENERGY_DAILY';

const graph = ref<LineageGraph>({ nodes: [], edges: [] });
const graphLoading = ref(false);
const selectedNodeId = ref('');
const direction = ref<Direction>('downstream');
const depthLimit = ref(3);
const domainFilter = ref('');
const mainView = ref<MainView>('lineage');
const presentMode = ref<PresentMode>('graph');
const detail = ref<MetricDetail | null>(null);
const detailLoading = ref(false);
const detailCollapsed = ref(false);
const graphViewRef = ref<InstanceType<typeof LineageGraphView> | null>(null);

/** 用递增序号丢弃过期请求，快速切换节点时不会把旧详情写回面板 */
let detailRequestSeq = 0;

const isMetricNode = (node: LineageNode): boolean =>
  node.type === 'atomic' || node.type === 'derived' || node.type === 'compound';

const domainOptions = computed<string[]>(() =>
  [...new Set(graph.value.nodes.map((node) => node.domain).filter((domain): domain is string => !!domain))].sort(),
);

/** 深度上限跟随图规模，避免输入无意义的层级 */
const depthMax = computed(() => Math.max(1, graph.value.nodes.length));

/**
 * 主题域过滤：保留该域的指标节点，以及与这些指标直接相连的事实表 / 维度 / 主题域节点；
 * 过滤后无任何边相连的节点被剔除；过滤结果需重跑 layoutGraph 生成新坐标，
 * 否则节点仍带着全图布局的旧坐标而错位稀疏。未选主题域时直接返回原图（含 dagre 坐标）。
 */
const filteredGraph = computed<LineageGraph>(() => {
  const source = graph.value;
  if (!domainFilter.value) {
    return source;
  }
  const metricIds = new Set(
    source.nodes
      .filter((node) => isMetricNode(node) && node.domain === domainFilter.value)
      .map((node) => node.id),
  );
  const edges = source.edges.filter((edge) => metricIds.has(edge.source) || metricIds.has(edge.target));
  const connectedIds = new Set<string>();
  edges.forEach((edge) => {
    connectedIds.add(edge.source);
    connectedIds.add(edge.target);
  });
  return layoutGraph({
    nodes: source.nodes.filter((node) => connectedIds.has(node.id)),
    edges,
  });
});

/** 图与表共用同一份追溯结果：先按方向求传递闭包，再按深度截断并升序排列 */
const traceItems = computed<TraceItem[]>(() => {
  const nodeId = selectedNodeId.value;
  if (!nodeId || !filteredGraph.value.nodes.some((node) => node.id === nodeId)) {
    return [];
  }
  const items =
    direction.value === 'upstream'
      ? traceUpstream(filteredGraph.value, nodeId)
      : traceDownstream(filteredGraph.value, nodeId);
  return items.filter((item) => item.depth <= depthLimit.value).sort((a, b) => a.depth - b.depth);
});

/** 图谱高亮严格跟随当前链路，避免图、表口径不一致 */
const highlightIds = computed<string[]>(() => traceItems.value.map((item) => item.nodeId));

const loadDetail = async (metricId: string): Promise<void> => {
  const requestSeq = ++detailRequestSeq;
  detailLoading.value = true;
  try {
    const result = await fetchMetricDetail(metricId);
    if (requestSeq === detailRequestSeq) {
      detail.value = result;
    }
  } catch (error) {
    if (requestSeq === detailRequestSeq) {
      detail.value = null;
      ElMessage.error('指标详情加载失败');
    }
  } finally {
    if (requestSeq === detailRequestSeq) {
      detailLoading.value = false;
    }
  }
};

/** 四个视图统一的选中入口：只有指标节点才去取口径详情 */
const onSelect = (nodeId: string): void => {
  selectedNodeId.value = nodeId;
  const node = graph.value.nodes.find((item) => item.id === nodeId);
  if (!node) {
    detail.value = null;
    return;
  }
  if (!node.metricId) {
    detailRequestSeq += 1;
    detail.value = null;
    detailLoading.value = false;
    ElMessage.info(`「${node.label}」是${lineageNodeTypeLabel[node.type]}节点，暂无指标口径详情`);
    return;
  }
  loadDetail(node.metricId);
};

/** 表格内部的方向切换也回抛到页面，统一驱动 traceItems 重算 */
const onDirectionUpdate = (next: Direction): void => {
  direction.value = next;
};

const fitGraph = (): void => {
  graphViewRef.value?.fitView();
};

/** 主题域切换后若当前选中节点被过滤掉，自动落到该域第一个指标节点 */
watch(domainFilter, (nextDomain) => {
  if (!nextDomain || filteredGraph.value.nodes.some((node) => node.id === selectedNodeId.value)) {
    return;
  }
  const firstMetric = filteredGraph.value.nodes.find(isMetricNode);
  selectedNodeId.value = firstMetric?.id ?? '';
  detail.value = null;
  if (firstMetric) {
    onSelect(firstMetric.id);
  }
});

onMounted(async () => {
  graphLoading.value = true;
  try {
    const loaded = await fetchLineageGraph();
    graph.value = loaded;
    const defaultNode =
      loaded.nodes.find((node) => node.id === DEFAULT_NODE_ID) ?? loaded.nodes.find(isMetricNode);
    if (defaultNode) {
      onSelect(defaultNode.id);
    }
  } catch (error) {
    ElMessage.error('血缘图谱加载失败');
  } finally {
    graphLoading.value = false;
  }
});
</script>

<style lang="less" scoped>
.metric-lineage-page {
  padding: 20px;
  overflow-y: auto;
  color: var(--ai-text);
}

.page-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  margin-bottom: 12px;
}

.page-desc {
  max-width: 760px;
  margin: 6px 0 0;
  font-size: var(--ai-font-size-sm);
  line-height: 1.7;
  color: var(--ai-text-dim);
}

.lineage-tabs {
  :deep(.el-tabs__content) {
    padding-top: 4px;
  }
}

.lineage-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px;
  padding: 10px 12px;
  margin-bottom: 12px;
  border: 1px solid var(--ai-hairline);
  border-radius: var(--ai-radius-md);
  background: var(--ai-surface-raised);
}

.toolbar-item {
  display: flex;
  align-items: center;
  gap: 6px;
}

.toolbar-label {
  font-size: var(--ai-font-size-sm);
  color: var(--ai-text-dim);
  white-space: nowrap;
}

.lineage-body,
.view-with-detail {
  display: flex;
  align-items: flex-start;
  gap: 16px;
}

.lineage-body {
  height: 620px;
}

.lineage-main {
  flex: 1;
  min-width: 0;
  height: 100%;
  overflow: hidden;
  border: 1px solid var(--ai-hairline);
  border-radius: var(--ai-radius-md);
  background: var(--ai-surface);
}

.view-main {
  flex: 1;
  min-width: 0;
  min-height: 520px;
}

.detail-aside {
  flex: 0 0 320px;
  max-height: 620px;
  overflow-y: auto;
}
</style>
