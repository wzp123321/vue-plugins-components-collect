<!--
  指标健康总览 —— 4 个 KPI 计数卡
  ============================================================================
  只展示计数：总数 / 健康 / 告警 / 异常；三项之和由上游 summary 保证等于总数。
  等级仅用状态色区分，不做营销式强调。
-->
<template>
  <div class="health-summary">
    <div class="summary-card">
      <span class="summary-card__label">指标总数</span>
      <span class="summary-card__value">{{ summary.total }}</span>
      <span class="summary-card__hint">当前筛选范围内指标数</span>
    </div>
    <div class="summary-card summary-card--healthy">
      <span class="summary-card__label">健康</span>
      <span class="summary-card__value">{{ summary.healthy }}</span>
      <span class="summary-card__hint">全部检查项通过</span>
    </div>
    <div class="summary-card summary-card--warning">
      <span class="summary-card__label">告警</span>
      <span class="summary-card__value">{{ summary.warning }}</span>
      <span class="summary-card__hint">存在关注项，无异常项</span>
    </div>
    <div class="summary-card summary-card--critical">
      <span class="summary-card__label">异常</span>
      <span class="summary-card__value">{{ summary.critical }}</span>
      <span class="summary-card__hint">存在检查项异常</span>
    </div>
  </div>
</template>

<script lang="ts" setup>
import type { HealthSummary } from '../hooks/useMetricHealth';

defineOptions({ name: 'HealthSummaryCards' });

defineProps<{ summary: HealthSummary }>();
</script>

<style lang="less" scoped>
.health-summary {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 12px;
  margin-bottom: 12px;
}

.summary-card {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 14px 16px;
  border: 1px solid var(--ai-hairline);
  border-left: 3px solid var(--ai-border-strong);
  border-radius: var(--ai-radius-md);
  background: var(--ai-surface-raised);

  &--healthy {
    border-left-color: var(--el-color-success);
  }

  &--warning {
    border-left-color: var(--el-color-warning);
  }

  &--critical {
    border-left-color: var(--el-color-danger);
  }

  &__label {
    font-size: var(--ai-font-size-xs);
    color: var(--ai-text-dim);
  }

  &__value {
    font-size: var(--ai-font-size-lg);
    font-weight: 600;
    line-height: 1.2;
    color: var(--ai-text);
    font-variant-numeric: tabular-nums;
  }

  &__hint {
    font-size: var(--ai-font-size-xs);
    color: var(--ai-text-mute);
  }
}

@media (max-width: 960px) {
  .health-summary {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
</style>
