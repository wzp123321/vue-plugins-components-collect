<!--
  影响分析表格视图
  ============================================================================
  以行表列出当前血缘链路（上游/下游）的节点、深度与口径信息。
  数据是页面算好传进来的传递闭包结果，本组件只负责展示与方向切换交互：
  不重算 trace、不 fetch、不做页面编排。
-->
<template>
  <div class="impact-table-view">
    <div class="impact-table-view__toolbar">
      <el-radio-group v-model="currentDirection" size="small">
        <el-radio-button value="upstream">上游 · 我依赖谁</el-radio-button>
        <el-radio-button value="downstream">下游 · 影响谁</el-radio-button>
      </el-radio-group>
      <span class="impact-table-view__count">
        当前方向 {{ traceItems.length }} 个节点
        <span class="impact-table-view__count-hint">（含当前节点）</span>
      </span>
    </div>

    <el-empty
      v-if="rows.length <= 1"
      description="该节点无上下游依赖"
      :image-size="72"
      class="impact-table-view__empty"
    />

    <el-table
      v-else
      :data="rows"
      row-key="nodeId"
      size="small"
      max-height="420"
      :row-class-name="rowClassName"
      @row-click="onRowClick"
    >
      <el-table-column label="节点名称" min-width="180">
        <template #default="{ row }">
          <span class="impact-table-view__name">{{ row.node?.label ?? row.nodeId }}</span>
          <span v-if="row.node?.code" class="impact-table-view__code">{{ row.node.code }}</span>
        </template>
      </el-table-column>

      <el-table-column label="类型" width="110">
        <template #default="{ row }">
          <el-tag v-if="row.node" size="small" :type="tagTypeOf(row.node)" effect="light" round>
            {{ typeLabelOf(row.node) }}
          </el-tag>
          <span v-else class="impact-table-view__mute">—</span>
        </template>
      </el-table-column>

      <el-table-column label="深度" width="100" align="center">
        <template #default="{ row }">
          <el-tag v-if="row.depth === 0" size="small" effect="dark" round>当前节点</el-tag>
          <span v-else class="impact-table-view__depth">+{{ row.depth }}</span>
        </template>
      </el-table-column>

      <el-table-column label="所属主题域" width="140">
        <template #default="{ row }">
          {{ row.node?.domain || '—' }}
        </template>
      </el-table-column>

      <el-table-column label="口径表达式" min-width="240">
        <template #default="{ row }">
          <el-tooltip
            v-if="row.node?.expr"
            :content="row.node.expr"
            placement="top"
            :show-after="200"
            :disabled="!row.node.expr || row.node.expr.length < 24"
          >
            <span class="impact-table-view__expr">{{ row.node.expr }}</span>
          </el-tooltip>
          <span v-else class="impact-table-view__mute">—</span>
        </template>
      </el-table-column>
    </el-table>
  </div>
</template>

<script lang="ts" setup>
import { computed } from 'vue';
import {
  lineageNodeTypeLabel,
  type LineageGraph,
  type LineageNode,
  type TraceItem,
} from '../lineage.types';

defineOptions({ name: 'ImpactTableView' });

type Direction = 'upstream' | 'downstream';
type TagType = 'primary' | 'success' | 'info' | 'warning' | 'danger';

const props = defineProps<{
  graph: LineageGraph;
  traceItems: TraceItem[];
  direction: Direction;
}>();

const emit = defineEmits<{
  (e: 'select', nodeId: string): void;
  (e: 'update:direction', d: Direction): void;
}>();

interface ImpactRow {
  nodeId: string;
  depth: number;
  node?: LineageNode;
}

/** 不同节点类型用不同 tag 色，便于一眼区分事实表 / 维度 / 各级指标 */
const nodeTypeTagType: Record<LineageNode['type'], TagType> = {
  fact: 'success',
  dimension: 'info',
  atomic: 'primary',
  derived: 'warning',
  compound: 'danger',
  domain: 'info',
};

/** 方向切换上报页面重算，不在本地维护真正的 trace 状态 */
const currentDirection = computed<Direction>({
  get: () => props.direction,
  set: (d: Direction) => emit('update:direction', d),
});

/** 按 nodeId 建索引，避免每行对 graph.nodes 做 find */
const nodeMap = computed(() => new Map(props.graph.nodes.map((node) => [node.id, node])));

const rows = computed<ImpactRow[]>(() =>
  props.traceItems.map((item) => ({
    nodeId: item.nodeId,
    depth: item.depth,
    node: nodeMap.value.get(item.nodeId),
  })),
);

/** el-table 插槽 row 被推断为 any，用带类型的箭头函数收口映射查表 */
const tagTypeOf = (node: LineageNode): TagType => nodeTypeTagType[node.type];
const typeLabelOf = (node: LineageNode): string => lineageNodeTypeLabel[node.type];

const rowClassName = ({ row }: { row: ImpactRow }) => (row.depth === 0 ? 'impact-table-view__row--current' : '');

const onRowClick = (row: ImpactRow) => emit('select', row.nodeId);
</script>

<style lang="less" scoped>
.impact-table-view {
  &__toolbar {
    display: flex;
    flex-wrap: wrap;
    gap: 12px;
    align-items: center;
    justify-content: space-between;
    padding-bottom: 10px;
  }

  &__count {
    font-size: var(--ai-font-size-sm);
    color: var(--ai-text-dim);
  }

  &__count-hint {
    color: var(--ai-text-mute);
  }

  &__empty {
    padding: 32px 0;
  }

  &__name {
    font-weight: 600;
    color: var(--ai-text);
  }

  &__code {
    margin-left: 6px;
    font-family: var(--ai-font-mono);
    font-size: var(--ai-font-size-xs);
    color: var(--ai-text-mute);
  }

  &__depth {
    font-family: var(--ai-font-mono);
    font-size: var(--ai-font-size-sm);
    font-weight: 600;
    color: var(--ai-accent);
  }

  &__expr {
    display: block;
    overflow: hidden;
    font-family: var(--ai-font-mono);
    font-size: var(--ai-font-size-xs);
    color: var(--ai-text-dim);
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  &__mute {
    color: var(--ai-text-mute);
  }

  :deep(.el-table) {
    font-size: var(--ai-font-size-sm);
    border: 1px solid var(--ai-hairline);
    border-radius: var(--ai-radius-md);
  }

  :deep(.impact-table-view__row--current) {
    font-weight: 600;
    background: var(--ai-accent-soft);
  }
}
</style>
