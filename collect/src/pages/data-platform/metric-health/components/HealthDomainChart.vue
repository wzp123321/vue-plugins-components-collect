<!--
  主题域健康度分布（纯 CSS 堆叠条）
  ============================================================================
  按主题域聚合 healthy / warning / critical 计数，用状态色堆叠条呈现占比。
  纯 CSS 实现，颜色取 Element Plus 状态变量，天然支持亮 / 暗双模。
-->
<template>
  <el-card class="domain-chart" shadow="never">
    <template #header>
      <div class="domain-chart__head">
        <span class="domain-chart__title">主题域健康度分布</span>
        <div class="domain-chart__legend">
          <span class="legend-item legend-item--healthy">健康</span>
          <span class="legend-item legend-item--warning">告警</span>
          <span class="legend-item legend-item--critical">异常</span>
        </div>
      </div>
    </template>

    <el-empty v-if="rows.length === 0" description="当前筛选条件下暂无指标数据" :image-size="60" />

    <div v-else class="domain-list">
      <div v-for="row in rows" :key="row.domain" class="domain-row">
        <span class="domain-row__name" :title="row.domain">{{ row.domain }}</span>
        <div class="domain-row__track">
          <span
            v-if="row.healthy > 0"
            class="domain-row__segment domain-row__segment--healthy"
            :style="{ width: percentOf(row.healthy, row.total) }"
            :title="`健康 ${row.healthy} / ${row.total}`"
          />
          <span
            v-if="row.warning > 0"
            class="domain-row__segment domain-row__segment--warning"
            :style="{ width: percentOf(row.warning, row.total) }"
            :title="`告警 ${row.warning} / ${row.total}`"
          />
          <span
            v-if="row.critical > 0"
            class="domain-row__segment domain-row__segment--critical"
            :style="{ width: percentOf(row.critical, row.total) }"
            :title="`异常 ${row.critical} / ${row.total}`"
          />
        </div>
        <span class="domain-row__counts">
          健康 {{ row.healthy }} · 告警 {{ row.warning }} · 异常 {{ row.critical }}
        </span>
      </div>
    </div>
  </el-card>
</template>

<script lang="ts" setup>
import { computed } from 'vue';
import type { MetricHealth } from '../health.api';

defineOptions({ name: 'HealthDomainChart' });

const props = defineProps<{ list: MetricHealth[] }>();

interface DomainRow {
  domain: string;
  total: number;
  healthy: number;
  warning: number;
  critical: number;
}

/** 按主题域聚合健康等级计数；排序保证同一数据每次呈现顺序一致 */
const rows = computed<DomainRow[]>(() => {
  const map = new Map<string, DomainRow>();
  props.list.forEach((metric) => {
    const current = map.get(metric.domain) ?? {
      domain: metric.domain,
      total: 0,
      healthy: 0,
      warning: 0,
      critical: 0,
    };
    current.total += 1;
    current[metric.level] += 1;
    map.set(metric.domain, current);
  });
  return [...map.values()].sort((a, b) => a.domain.localeCompare(b.domain, 'zh-Hans-CN'));
});

const percentOf = (count: number, total: number): string =>
  `${total > 0 ? ((count / total) * 100).toFixed(2) : '0.00'}%`;
</script>

<style lang="less" scoped>
.domain-chart {
  margin-bottom: 12px;
  border-color: var(--ai-hairline);
  background: var(--ai-surface);

  :deep(.el-card__header) {
    padding: 10px 14px;
  }

  :deep(.el-card__body) {
    padding: 12px 14px;
  }

  &__head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }

  &__title {
    font-size: var(--ai-font-size-sm);
    font-weight: 600;
    color: var(--ai-text);
  }

  &__legend {
    display: flex;
    align-items: center;
    gap: 12px;
  }
}

.legend-item {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: var(--ai-font-size-xs);
  color: var(--ai-text-dim);

  &::before {
    width: 8px;
    height: 8px;
    border-radius: 2px;
    background: var(--el-color-info);
    content: '';
  }

  &--healthy::before {
    background: var(--el-color-success);
  }

  &--warning::before {
    background: var(--el-color-warning);
  }

  &--critical::before {
    background: var(--el-color-danger);
  }
}

.domain-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.domain-row {
  display: grid;
  grid-template-columns: 96px minmax(0, 1fr) 178px;
  align-items: center;
  gap: 12px;

  &__name {
    overflow: hidden;
    font-size: var(--ai-font-size-xs);
    color: var(--ai-text-dim);
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  &__track {
    display: flex;
    height: 10px;
    overflow: hidden;
    border-radius: var(--ai-radius-xxs);
    background: var(--ai-surface-hover);
  }

  &__segment {
    height: 100%;
    transition: width 0.2s ease;

    &--healthy {
      background: var(--el-color-success);
      opacity: 0.85;
    }

    &--warning {
      background: var(--el-color-warning);
      opacity: 0.9;
    }

    &--critical {
      background: var(--el-color-danger);
      opacity: 0.9;
    }
  }

  &__counts {
    font-size: var(--ai-font-size-xs);
    color: var(--ai-text-mute);
    text-align: right;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
}

@media (max-width: 960px) {
  .domain-row {
    grid-template-columns: 80px minmax(0, 1fr);

    &__counts {
      grid-column: 1 / -1;
      text-align: left;
    }
  }
}
</style>
