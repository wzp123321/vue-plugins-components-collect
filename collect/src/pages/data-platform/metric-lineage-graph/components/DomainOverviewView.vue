<!--
  主题域全景视图
  ============================================================================
  按 node.domain 对指标节点（atomic / derived / compound）分组展示，纯展示用途：
  domain-metric 边不参与任何血缘追溯，本组件也不读取该边类型、不算传递闭包、不 fetch。
-->
<template>
  <div class="domain-overview-view">
    <div class="domain-overview-view__stats">
      <div class="domain-overview-view__stat">
        <span class="domain-overview-view__stat-value">{{ domainCount }}</span>
        <span class="domain-overview-view__stat-label">主题域总数</span>
      </div>
      <div class="domain-overview-view__stat">
        <span class="domain-overview-view__stat-value">{{ metricCount }}</span>
        <span class="domain-overview-view__stat-label">指标总数</span>
      </div>
    </div>

    <el-empty v-if="!groups.length" description="当前图中没有指标节点" :image-size="80" />

    <div v-else class="domain-overview-view__groups">
      <el-card v-for="group in groups" :key="group.name" shadow="never" class="domain-group">
        <template #header>
          <button type="button" class="domain-group__toggle" @click="toggleDomain(group.name)">
            <el-icon class="domain-group__caret">
              <component :is="isCollapsed(group.name) ? ArrowRight : ArrowDown" />
            </el-icon>
            <span class="domain-group__name">{{ group.name }}</span>
            <el-tag size="small" type="info" effect="light" round>{{ group.metrics.length }} 项指标</el-tag>
          </button>
        </template>

        <div v-show="!isCollapsed(group.name)" class="domain-group__metrics">
          <button
            v-for="metric in group.metrics"
            :key="metric.id"
            type="button"
            class="domain-group__metric"
            @click="onSelect(metric.id)"
          >
            <span class="domain-group__metric-name">{{ metric.label }}</span>
            <code class="domain-group__metric-code">{{ metric.code || metric.id }}</code>
            <el-tag size="small" :type="metricTagType(metric)" effect="plain">
              {{ metricKindText(metric) }}
            </el-tag>
          </button>
        </div>
      </el-card>
    </div>
  </div>
</template>

<script lang="ts" setup>
import { computed, ref } from 'vue';
import { ArrowDown, ArrowRight } from '@element-plus/icons-vue';
import {
  lineageNodeTypeLabel,
  type LineageGraph,
  type LineageNode,
} from '../lineage.types';

defineOptions({ name: 'DomainOverviewView' });

type MetricType = 'atomic' | 'derived' | 'compound';
type TagType = 'primary' | 'success' | 'info' | 'warning' | 'danger';

const props = defineProps<{
  graph: LineageGraph;
}>();

const emit = defineEmits<{
  (e: 'select', nodeId: string): void;
}>();

interface DomainGroup {
  name: string;
  metrics: LineageNode[];
}

const METRIC_TYPES: MetricType[] = ['atomic', 'derived', 'compound'];

const metricTypeTagType: Record<MetricType, TagType> = {
  atomic: 'primary',
  derived: 'warning',
  compound: 'danger',
};

/** 主题域只是一个分组字段，不作为血缘边；未标注 domain 的指标归入「未分类」 */
const metricNodes = computed<LineageNode[]>(() =>
  props.graph.nodes.filter(
    (node): node is LineageNode & { type: MetricType } => METRIC_TYPES.includes(node.type as MetricType),
  ),
);

const groups = computed<DomainGroup[]>(() => {
  const bucket = new Map<string, LineageNode[]>();
  metricNodes.value.forEach((node) => {
    const name = node.domain || '未分类';
    const list = bucket.get(name) ?? [];
    list.push(node);
    bucket.set(name, list);
  });
  return [...bucket.entries()]
    .map(([name, metrics]) => ({ name, metrics }))
    .sort((a, b) => b.metrics.length - a.metrics.length || a.name.localeCompare(b.name, 'zh-CN'));
});

const domainCount = computed(() => groups.value.length);
const metricCount = computed(() => metricNodes.value.length);

const collapsedDomains = ref<Set<string>>(new Set());

const isCollapsed = (name: string): boolean => collapsedDomains.value.has(name);

const toggleDomain = (name: string): void => {
  const next = new Set(collapsedDomains.value);
  if (next.has(name)) {
    next.delete(name);
  } else {
    next.add(name);
  }
  collapsedDomains.value = next;
};

const metricTagType = (node: LineageNode): TagType => metricTypeTagType[node.type as MetricType] ?? 'info';

const metricKindText = (node: LineageNode): string =>
  node.kindText || lineageNodeTypeLabel[node.type as MetricType];

const onSelect = (nodeId: string): void => emit('select', nodeId);
</script>

<style lang="less" scoped>
.domain-overview-view {
  &__stats {
    display: flex;
    gap: var(--ai-space-3);
    margin-bottom: var(--ai-space-4);
  }

  &__stat {
    display: flex;
    flex: 1 1 160px;
    flex-direction: column;
    gap: var(--ai-space-1);
    padding: var(--ai-space-3) var(--ai-space-4);
    background: var(--ai-surface);
    border: 1px solid var(--ai-hairline);
    border-radius: var(--ai-radius-md);
    box-shadow: var(--ai-ring);
  }

  &__stat-value {
    font-family: var(--ai-font-mono);
    font-size: var(--ai-font-size-lg);
    font-weight: 700;
    color: var(--ai-accent);
  }

  &__stat-label {
    font-size: var(--ai-font-size-xs);
    color: var(--ai-text-mute);
  }

  &__groups {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(320px, 1fr));
    gap: var(--ai-space-3);
  }
}

.domain-group {
  background: var(--ai-surface);
  border: 1px solid var(--ai-hairline);
  border-radius: var(--ai-radius-md);
  box-shadow: var(--ai-ring);

  :deep(.el-card__header) {
    padding: var(--ai-space-2) var(--ai-space-3);
  }

  :deep(.el-card__body) {
    padding: var(--ai-space-3);
  }

  &__toggle {
    display: flex;
    gap: var(--ai-space-2);
    align-items: center;
    width: 100%;
    text-align: left;
    cursor: pointer;
    background: transparent;
    border: 0;
  }

  &__caret {
    color: var(--ai-text-mute);
  }

  &__name {
    overflow: hidden;
    font-size: var(--ai-font-size-sm);
    font-weight: 600;
    color: var(--ai-text);
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  &__metrics {
    display: flex;
    flex-direction: column;
    gap: var(--ai-space-2);
  }

  &__metric {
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

  &__metric-name {
    overflow: hidden;
    font-size: var(--ai-font-size-sm);
    font-weight: 600;
    color: var(--ai-text);
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  &__metric-code {
    overflow: hidden;
    margin-left: auto;
    font-family: var(--ai-font-mono);
    font-size: var(--ai-font-size-xs);
    color: var(--ai-text-mute);
    text-overflow: ellipsis;
    white-space: nowrap;
  }
}
</style>
