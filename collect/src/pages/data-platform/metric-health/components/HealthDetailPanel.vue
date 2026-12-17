<!--
  选中指标详情：头部概况 + 健康趋势图 + 检查项清单
  ============================================================================
  metric 为 null 时只显示引导文案；趋势图用 useChartContainer + chartToken，
  切换指标时只 setOption 更新数据，不重建实例（主题切换由 hook 负责重建）。
-->
<template>
  <el-card class="detail-panel" shadow="never">
    <template #header>
      <div class="detail-head">
        <span class="detail-head__title">指标详情</span>
        <span v-if="metric" class="detail-head__code">{{ metric.code }}</span>
      </div>
    </template>

    <el-empty v-if="!metric" description="点击明细表中的指标查看检查项与趋势" :image-size="72" />

    <template v-else>
      <div class="detail-meta">
        <div class="detail-meta__main">
          <span class="detail-meta__name">{{ metric.name }}</span>
          <el-tag :type="tagType(metric.level)" effect="plain" size="small">{{ levelLabel[metric.level] }}</el-tag>
          <span class="detail-meta__score">
            {{ metric.score }}<span class="detail-meta__unit"> / 100</span>
          </span>
        </div>
        <div class="detail-meta__sub">
          主题域：{{ metric.domain }} · 责任人：{{ metric.owner }} · 最近更新：{{ metric.updateTime }}
        </div>
      </div>

      <div class="detail-section">
        <div class="section-title">健康趋势（近 12 点 · 演示值）</div>
        <div ref="el" class="detail-trend"></div>
      </div>

      <div class="detail-section">
        <div class="section-title">检查项</div>
        <ul class="check-list">
          <li
            v-for="check in metric.checks"
            :key="check.key"
            class="check-item"
            :class="`check-item--${check.status}`"
          >
            <span class="check-item__status">{{ statusLabel[check.status] }}</span>
            <div class="check-item__body">
              <div class="check-item__label">{{ check.label }}</div>
              <div class="check-item__detail">{{ check.detail }}</div>
            </div>
          </li>
        </ul>
      </div>
    </template>
  </el-card>
</template>

<script lang="ts" setup>
import { nextTick, watch } from 'vue';
import type { EChartsOption } from '@/config/echarts/setup';
import { chartToken } from '@/config/echarts/theme';
import { useChartContainer } from '@/hooks';
import type { HealthCheckStatus, HealthLevel, MetricHealth } from '../health.api';

defineOptions({ name: 'HealthDetailPanel' });

const props = defineProps<{ metric: MetricHealth | null }>();

const levelLabel: Record<HealthLevel, string> = {
  healthy: '健康',
  warning: '告警',
  critical: '异常',
};

/** 趋势线颜色与健康等级状态色同源（与 echarts 默认色卡一致） */
const levelColor: Record<HealthLevel, string> = {
  healthy: '#00B261',
  warning: '#FF9120',
  critical: '#FE4B4E',
};

const statusLabel: Record<HealthCheckStatus, string> = {
  pass: '通过',
  warn: '关注',
  fail: '异常',
};

const tagType = (level: HealthLevel): 'success' | 'warning' | 'danger' => {
  if (level === 'critical') {
    return 'danger';
  }
  return level === 'warning' ? 'warning' : 'success';
};

const buildOption = (): EChartsOption => {
  const metric = props.metric;
  if (!metric) {
    return {};
  }
  const color = levelColor[metric.level];
  const dim = chartToken('textDim');

  return {
    grid: { left: 4, right: 12, top: 16, bottom: 4, containLabel: true },
    tooltip: { trigger: 'axis' },
    xAxis: {
      type: 'category',
      boundaryGap: false,
      data: metric.trend.map((_, index) => `第 ${index + 1} 点`),
      axisTick: { show: false },
      axisLabel: { color: dim },
      axisLine: { lineStyle: { color: chartToken('borderStrong') } },
    },
    yAxis: {
      type: 'value',
      min: 0,
      max: 100,
      axisLabel: { color: dim },
      splitLine: { lineStyle: { color: chartToken('border'), type: 'dashed' } },
    },
    series: [
      {
        name: '健康分（演示值）',
        type: 'line',
        smooth: true,
        showSymbol: false,
        lineStyle: { width: 2, color },
        itemStyle: { color },
        areaStyle: { color, opacity: 0.14 },
        data: metric.trend,
      },
    ],
  };
};

const { el, chart, render } = useChartContainer(buildOption);

/**
 * 指标切换：等 DOM 更新后再判断实例状态。
 * - 首次选中（图表容器刚挂载）：render 初始化实例；
 * - 已选中其他指标：setOption 仅更新数据；
 * - 回到空态：释放实例，避免绑定在已卸载的容器上。
 */
watch(
  () => props.metric?.code,
  async () => {
    await nextTick();
    if (!props.metric) {
      chart.value?.dispose();
      chart.value = null;
      return;
    }
    if (chart.value) {
      chart.value.setOption(buildOption(), true);
    } else {
      render();
    }
  },
);
</script>

<style lang="less" scoped>
.detail-panel {
  border-color: var(--ai-hairline);
  background: var(--ai-surface);

  :deep(.el-card__header) {
    padding: 10px 14px;
  }

  :deep(.el-card__body) {
    padding: 14px;
  }
}

.detail-head {
  display: flex;
  align-items: baseline;
  gap: 10px;

  &__title {
    font-size: var(--ai-font-size-sm);
    font-weight: 600;
    color: var(--ai-text);
  }

  &__code {
    font-size: var(--ai-font-size-xs);
    color: var(--ai-text-mute);
    font-family: var(--ai-font-mono);
  }
}

.detail-meta {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin-bottom: 14px;

  &__main {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 10px;
  }

  &__name {
    font-size: var(--ai-font-size-md);
    font-weight: 600;
    color: var(--ai-text);
  }

  &__score {
    margin-left: auto;
    font-size: var(--ai-font-size-lg);
    font-weight: 600;
    color: var(--ai-text);
    font-variant-numeric: tabular-nums;
  }

  &__unit {
    font-size: var(--ai-font-size-xs);
    font-weight: 400;
    color: var(--ai-text-mute);
  }

  &__sub {
    font-size: var(--ai-font-size-xs);
    color: var(--ai-text-dim);
  }
}

.detail-section {
  margin-top: 14px;
}

.section-title {
  margin-bottom: 8px;
  font-size: var(--ai-font-size-sm);
  font-weight: 600;
  color: var(--ai-text);
}

.detail-trend {
  height: 200px;
}

.check-list {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
  padding: 0;
  margin: 0;
  list-style: none;
}

.check-item {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 10px 12px;
  border: 1px solid var(--ai-hairline);
  border-left: 3px solid var(--el-color-info);
  border-radius: var(--ai-radius-sm);
  background: var(--ai-surface-raised);

  &--pass {
    border-left-color: var(--el-color-success);
  }

  &--warn {
    border-left-color: var(--el-color-warning);
  }

  &--fail {
    border-left-color: var(--el-color-danger);
  }

  &__status {
    flex: 0 0 auto;
    padding: 1px 6px;
    border-radius: var(--ai-radius-xxs);
    font-size: var(--ai-font-size-xs);
    line-height: 1.6;
    color: var(--el-color-info);
    background: var(--ai-surface-hover);
  }

  &--pass &__status {
    color: var(--el-color-success);
  }

  &--warn &__status {
    color: var(--el-color-warning);
  }

  &--fail &__status {
    color: var(--el-color-danger);
  }

  &__body {
    min-width: 0;
  }

  &__label {
    font-size: var(--ai-font-size-sm);
    font-weight: 600;
    color: var(--ai-text);
  }

  &__detail {
    margin-top: 2px;
    font-size: var(--ai-font-size-xs);
    line-height: 1.6;
    color: var(--ai-text-dim);
    word-break: break-word;
  }
}

@media (max-width: 960px) {
  .check-list {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
