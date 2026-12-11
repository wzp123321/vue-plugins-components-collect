<!--
  语义模型视图：一张事实表 + 它的直接邻域
  ============================================================================
  只展示一跳：fact --fact-metric--> 原子指标 --metric-dimension--> 维度。
  不展开 depends 链、不算传递闭包、不 fetch，主题域不参与本视图的血缘表达。
-->
<template>
  <div class="semantic-model-view">
    <el-empty v-if="!factNodes.length" description="当前图中没有事实表" :image-size="80" />

    <template v-else>
      <div class="semantic-model-view__toolbar">
        <span class="semantic-model-view__label">选择事实表</span>
        <el-select v-model="selectedFactId" placeholder="选择事实表" class="semantic-model-view__select">
          <el-option
            v-for="node in factNodes"
            :key="node.id"
            :label="factOptionLabel(node)"
            :value="node.id"
          />
        </el-select>
        <span class="semantic-model-view__hint">共 {{ factNodes.length }} 张 · 仅展示直接邻域</span>
      </div>

      <div class="semantic-model-view__chain">
        <el-card shadow="never" class="semantic-model-view__section">
          <template #header>
            <div class="semantic-model-view__section-head">
              <span>中心事实表</span>
              <el-tag size="small" effect="plain" round>{{ lineageNodeTypeLabel.fact }}</el-tag>
            </div>
          </template>
          <div class="semantic-model-view__fact">
            <span class="semantic-model-view__fact-name">{{ selectedFact?.table || selectedFact?.label || '—' }}</span>
            <span class="semantic-model-view__fact-field">
              来源字段：<code>{{ selectedFact?.field || '—' }}</code>
            </span>
          </div>
        </el-card>

        <span class="semantic-model-view__arrow" aria-hidden="true">→</span>

        <el-card shadow="never" class="semantic-model-view__section">
          <template #header>
            <div class="semantic-model-view__section-head">
              <span>关联原子指标</span>
              <el-tag size="small" type="primary" effect="light" round>{{ atomicMetrics.length }}</el-tag>
            </div>
          </template>
          <div v-if="!atomicMetrics.length" class="semantic-model-view__blank">该事实表暂无直接关联的原子指标</div>
          <div v-else class="semantic-model-view__items">
            <button
              v-for="metric in atomicMetrics"
              :key="metric.id"
              type="button"
              class="semantic-model-view__item"
              @click="onSelect(metric.id)"
            >
              <span class="semantic-model-view__item-main">
                <span class="semantic-model-view__item-name">{{ metric.label }}</span>
                <code class="semantic-model-view__item-code">{{ metric.code || metric.id }}</code>
              </span>
              <el-tag size="small" effect="plain">{{ metric.kindText || lineageNodeTypeLabel.atomic }}</el-tag>
            </button>
          </div>
        </el-card>

        <span class="semantic-model-view__arrow" aria-hidden="true">→</span>

        <el-card shadow="never" class="semantic-model-view__section">
          <template #header>
            <div class="semantic-model-view__section-head">
              <span>可用维度</span>
              <el-tag size="small" type="info" effect="light" round>{{ dimensions.length }}</el-tag>
            </div>
          </template>
          <div v-if="!dimensions.length" class="semantic-model-view__blank">上述指标暂无可用维度</div>
          <div v-else class="semantic-model-view__items">
            <button
              v-for="dimension in dimensions"
              :key="dimension.id"
              type="button"
              class="semantic-model-view__item"
              @click="onSelect(dimension.id)"
            >
              <span class="semantic-model-view__item-main">
                <span class="semantic-model-view__item-name">{{ dimension.label }}</span>
                <code class="semantic-model-view__item-code">{{ dimension.id }}</code>
              </span>
              <el-tag size="small" type="info" effect="plain">{{ lineageNodeTypeLabel.dimension }}</el-tag>
            </button>
          </div>
        </el-card>
      </div>
    </template>
  </div>
</template>

<script lang="ts" setup>
import { computed, ref, watch } from 'vue';
import {
  lineageNodeTypeLabel,
  type LineageEdge,
  type LineageGraph,
  type LineageNode,
} from '../lineage.types';

defineOptions({ name: 'SemanticModelView' });

const props = defineProps<{
  graph: LineageGraph;
}>();

const emit = defineEmits<{
  (e: 'select', nodeId: string): void;
}>();

const factNodes = computed<LineageNode[]>(() => props.graph.nodes.filter((node) => node.type === 'fact'));
const nodeMap = computed(() => new Map(props.graph.nodes.map((node) => [node.id, node])));

/** 按边类型预分组，避免每个指标都全量扫一遍 edges */
const edgesByType = computed(() => {
  const grouped = new Map<LineageEdge['type'], LineageEdge[]>();
  props.graph.edges.forEach((edge) => {
    const list = grouped.get(edge.type) ?? [];
    list.push(edge);
    grouped.set(edge.type, list);
  });
  return grouped;
});

const selectedFactId = ref('');

/** 图数据切换后保持选中项有效：默认落到第一张事实表 */
watch(
  factNodes,
  (nodes) => {
    if (!nodes.some((node) => node.id === selectedFactId.value)) {
      selectedFactId.value = nodes[0]?.id ?? '';
    }
  },
  { immediate: true },
);

const selectedFact = computed(() => nodeMap.value.get(selectedFactId.value));

/** 按 id 取指定类型的节点，并按 id 去重，保证一跳邻域不出现重复项 */
const pickNodes = (ids: string[], type: LineageNode['type']): LineageNode[] => {
  const seen = new Set<string>();
  const picked: LineageNode[] = [];
  ids.forEach((id) => {
    const node = nodeMap.value.get(id);
    if (node?.type === type && !seen.has(id)) {
      seen.add(id);
      picked.push(node);
    }
  });
  return picked;
};

/** 第一跳：事实表 --fact-metric--> 原子指标（只认 target 为 atomic 的边） */
const atomicMetrics = computed<LineageNode[]>(() => {
  const targetIds = (edgesByType.value.get('fact-metric') ?? [])
    .filter((edge) => edge.source === selectedFactId.value)
    .map((edge) => edge.target);
  return pickNodes(targetIds, 'atomic');
});

/** 第二跳：仅由上述原子指标出发 --metric-dimension--> 维度，不扩散到全局 */
const dimensions = computed<LineageNode[]>(() => {
  const metricIds = new Set(atomicMetrics.value.map((metric) => metric.id));
  const targetIds = (edgesByType.value.get('metric-dimension') ?? [])
    .filter((edge) => metricIds.has(edge.source))
    .map((edge) => edge.target);
  return pickNodes(targetIds, 'dimension');
});

const factOptionLabel = (node: LineageNode): string =>
  node.field ? `${node.label} · ${node.field}` : node.label;

const onSelect = (nodeId: string): void => emit('select', nodeId);
</script>

<style lang="less" scoped>
.semantic-model-view {
  &__toolbar {
    display: flex;
    flex-wrap: wrap;
    gap: var(--ai-space-3);
    align-items: center;
    margin-bottom: var(--ai-space-4);
  }

  &__label {
    font-size: var(--ai-font-size-sm);
    font-weight: 600;
    color: var(--ai-text-dim);
  }

  &__select {
    width: 280px;
    max-width: 100%;
  }

  &__hint {
    font-size: var(--ai-font-size-xs);
    color: var(--ai-text-mute);
  }

  &__chain {
    display: flex;
    flex-wrap: wrap;
    gap: var(--ai-space-3);
    align-items: flex-start;
  }

  &__section {
    flex: 1 1 220px;
    min-width: 220px;
    background: var(--ai-surface);
    border: 1px solid var(--ai-hairline);
    border-radius: var(--ai-radius-md);
    box-shadow: var(--ai-ring);

    :deep(.el-card__header) {
      padding: var(--ai-space-2) var(--ai-space-3);
    }

    :deep(.el-card__body) {
      min-height: 180px;
      padding: var(--ai-space-3);
    }
  }

  &__section-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: var(--ai-font-size-sm);
    font-weight: 600;
    color: var(--ai-text);
  }

  &__arrow {
    align-self: center;
    font-size: var(--ai-font-size-lg);
    color: var(--ai-text-mute);
  }

  &__fact {
    display: flex;
    flex-direction: column;
    gap: var(--ai-space-2);
  }

  &__fact-name {
    font-size: var(--ai-font-size-md);
    font-weight: 600;
    color: var(--ai-text);
  }

  &__fact-field {
    font-size: var(--ai-font-size-xs);
    color: var(--ai-text-mute);

    code {
      font-family: var(--ai-font-mono);
      color: var(--ai-text-dim);
    }
  }

  &__items {
    display: flex;
    flex-direction: column;
    gap: var(--ai-space-2);
  }

  &__item {
    display: flex;
    gap: var(--ai-space-2);
    align-items: center;
    justify-content: space-between;
    width: 100%;
    padding: var(--ai-space-2) var(--ai-space-3);
    text-align: left;
    cursor: pointer;
    background: var(--ai-surface-raised);
    border: 1px solid var(--ai-border);
    border-radius: var(--ai-radius-sm);
    transition: background 0.2s, border-color 0.2s;

    &:hover {
      background: var(--ai-accent-soft);
      border-color: var(--ai-accent);
    }
  }

  &__item-main {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }

  &__item-name {
    overflow: hidden;
    font-size: var(--ai-font-size-sm);
    font-weight: 600;
    color: var(--ai-text);
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  &__item-code {
    overflow: hidden;
    font-family: var(--ai-font-mono);
    font-size: var(--ai-font-size-xs);
    color: var(--ai-text-mute);
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  &__blank {
    padding: var(--ai-space-5) 0;
    font-size: var(--ai-font-size-xs);
    color: var(--ai-text-mute);
    text-align: center;
  }
}
</style>
