<!--
  指标健康明细表
  ============================================================================
  纯展示组件：接收 list 与 selectedCode，行点击只回抛 select(code)，
  选中态由页面持有并回灌 selectedCode，确保表、详情同源。
-->
<template>
  <el-card class="health-table-card" shadow="never">
    <template #header>
      <div class="table-head">
        <span class="table-head__title">健康明细</span>
        <span class="table-head__meta">共 {{ list.length }} 个指标 · 点击行查看检查项与趋势</span>
      </div>
    </template>

    <el-table
      :data="list"
      size="small"
      class="health-table"
      empty-text="当前筛选条件下暂无指标数据"
      :row-class-name="rowClassName"
      @row-click="onRowClick"
    >
      <el-table-column label="指标名称" min-width="220">
        <template #default="{ row }">
          <div class="metric-cell">
            <span class="metric-cell__name">{{ row.name }}</span>
            <span class="metric-cell__code">{{ row.code }}</span>
          </div>
        </template>
      </el-table-column>

      <el-table-column prop="domain" label="主题域" min-width="110" />

      <el-table-column label="健康等级" width="104">
        <template #default="{ row }">
          <el-tag :type="tagType(row.level)" effect="plain" size="small">{{ levelText(row.level) }}</el-tag>
        </template>
      </el-table-column>

      <el-table-column label="健康分" width="88" align="right">
        <template #default="{ row }">
          <span class="score-cell">{{ row.score }}</span>
        </template>
      </el-table-column>

      <el-table-column label="近期走势" width="132">
        <template #default="{ row }">
          <HealthSpark :points="row.trend" :level="row.level" />
        </template>
      </el-table-column>

      <el-table-column prop="owner" label="责任人" width="104" />

      <el-table-column prop="updateTime" label="最近更新" width="124" />
    </el-table>
  </el-card>
</template>

<script lang="ts" setup>
import type { HealthLevel, MetricHealth } from '../health.api';
import HealthSpark from './HealthSpark.vue';

defineOptions({ name: 'HealthTable' });

const props = defineProps<{ list: MetricHealth[]; selectedCode?: string }>();

const emit = defineEmits<{ (e: 'select', code: string): void }>();

const levelLabel: Record<HealthLevel, string> = {
  healthy: '健康',
  warning: '告警',
  critical: '异常',
};

/** 表格插槽的 row 为 any，用函数收窄后再查表，避免模板内索引隐式 any */
const levelText = (level: HealthLevel): string => levelLabel[level];

const tagType = (level: HealthLevel): 'success' | 'warning' | 'danger' => {
  if (level === 'critical') {
    return 'danger';
  }
  return level === 'warning' ? 'warning' : 'success';
};

const rowClassName = ({ row }: { row: MetricHealth }): string =>
  row.code === props.selectedCode ? 'is-selected-row' : '';

/** 行点击统一回抛指标编码，由页面决定是否切换详情 */
const onRowClick = (row: MetricHealth): void => {
  emit('select', row.code);
};
</script>

<style lang="less" scoped>
.health-table-card {
  margin-bottom: 12px;
  border-color: var(--ai-hairline);
  background: var(--ai-surface);

  :deep(.el-card__header) {
    padding: 10px 14px;
  }

  :deep(.el-card__body) {
    padding: 8px 14px 14px;
  }
}

.table-head {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;

  &__title {
    font-size: var(--ai-font-size-sm);
    font-weight: 600;
    color: var(--ai-text);
  }

  &__meta {
    font-size: var(--ai-font-size-xs);
    color: var(--ai-text-mute);
  }
}

.health-table {
  :deep(.el-table__row) {
    cursor: pointer;
  }

  :deep(.el-table__row.is-selected-row td.el-table__cell) {
    background: var(--ai-accent-soft);
  }

  :deep(.el-table__row.is-selected-row td.el-table__cell:first-child) {
    box-shadow: inset 2px 0 0 var(--ai-accent);
  }
}

.metric-cell {
  display: flex;
  flex-direction: column;
  gap: 2px;

  &__name {
    font-size: var(--ai-font-size-sm);
    color: var(--ai-text);
  }

  &__code {
    font-size: var(--ai-font-size-xs);
    color: var(--ai-text-mute);
    font-family: var(--ai-font-mono);
  }
}

.score-cell {
  font-weight: 600;
  color: var(--ai-text);
  font-variant-numeric: tabular-nums;
}
</style>
