<!--
  结构分析（漏斗 + 负荷仪表）
  ============================================================================
  新增展示单元：用电结构漏斗（动力/空调/照明）+ 整体负荷率仪表盘。
  两者订阅共享筛选状态，随工具条 / 下钻联动；漏斗段点击可切用电类型筛选。
-->
<template>
  <div class="structure-report">
    <div class="structure-report__panel">
      <header class="structure-report__head">
        <span class="structure-report__title">用电结构漏斗</span>
        <span class="structure-report__hint">点击段筛选用电类型</span>
      </header>
      <div ref="funnelEl" class="structure-report__funnel"></div>
    </div>

    <div class="structure-report__panel">
      <header class="structure-report__head">
        <span class="structure-report__title">整体负荷率</span>
        <span class="structure-report__hint">电量 / 设计容量</span>
      </header>
      <div ref="gaugeEl" class="structure-report__gauge"></div>
      <ul class="structure-report__facts">
        <li v-for="fact in facts" :key="fact.label">
          <span>{{ fact.label }}</span>
          <b>{{ fact.value }}</b>
        </li>
      </ul>
    </div>
  </div>
</template>

<script lang="ts" setup>
import { computed, watch } from 'vue';
import type { EChartsOption } from '@/config/echarts/setup';
import { chartToken } from '@/config/echarts/theme';
import { useChartContainer, type ChartEventParams } from '@/hooks';
import { fmtWan } from '../mock';
import { useReportFilter } from '../report-filter';

defineOptions({ name: 'StructureReport' });

const { state, energyShare, loadRate, totalKwh, activeParks, activeMonths } = useReportFilter();

const FUNNEL_COLORS = ['#7c5cff', '#3681ff', '#00b261'];

const buildFunnelOption = (): EChartsOption => {
  const dim = chartToken('textDim');
  return {
    tooltip: { trigger: 'item', formatter: '{b}<br/>{c} 万 kWh' },
    series: [
      {
        type: 'funnel',
        top: 8,
        bottom: 8,
        left: '8%',
        width: '84%',
        minSize: '32%',
        gap: 4,
        sort: 'descending',
        label: {
          show: true,
          position: 'inside',
          color: '#fff',
          formatter: (params) => `${params.name ?? ''}  ${fmtWan(Number(params.value ?? 0))}`,
        },
        itemStyle: { borderColor: chartToken('surface'), borderWidth: 2, opacity: 0.92 },
        emphasis: { label: { fontSize: 13, fontWeight: 'bold' } },
        data: energyShare.value.map((slice, i) => ({
          name: slice.name,
          value: Number((slice.value / 10000).toFixed(1)),
          itemStyle: {
            color: FUNNEL_COLORS[i % FUNNEL_COLORS.length],
            opacity: !state.energyTypes.length || state.energyTypes.includes(slice.name) ? 0.92 : 0.3,
          },
        })),
      },
    ],
    color: FUNNEL_COLORS,
    textStyle: { color: dim },
  };
};

const buildGaugeOption = (): EChartsOption => ({
  series: [
    {
      type: 'gauge',
      startAngle: 210,
      endAngle: -30,
      min: 0,
      max: 100,
      radius: '92%',
      center: ['50%', '56%'],
      progress: { show: true, width: 12, roundCap: true },
      pointer: { show: false },
      axisLine: { lineStyle: { width: 12, color: [[1, chartToken('border')]] } },
      axisTick: { show: false },
      splitLine: { distance: -16, length: 6, lineStyle: { color: chartToken('borderStrong'), width: 1 } },
      axisLabel: { distance: -6, color: chartToken('textMute'), fontSize: 10 },
      anchor: { show: false },
      title: { show: false },
      detail: {
        valueAnimation: true,
        offsetCenter: [0, '18%'],
        fontSize: 30,
        fontWeight: 600,
        color: chartToken('accent'),
        formatter: '{value}%',
      },
      data: [{ value: loadRate.value }],
    },
  ],
});

const onFunnelClick = (params: ChartEventParams) => {
  const name = params.name;
  if (!name) return;
  state.energyTypes = state.energyTypes.includes(name) ? [] : [name];
};

const { el: funnelEl, chart: funnelChart } = useChartContainer(buildFunnelOption, { events: { click: onFunnelClick } });
const { el: gaugeEl, chart: gaugeChart } = useChartContainer(buildGaugeOption);

watch([energyShare, () => state.energyTypes], () => funnelChart.value?.setOption(buildFunnelOption(), true));
watch(loadRate, () => gaugeChart.value?.setOption(buildGaugeOption(), true));

const facts = computed(() => [
  { label: '售电量', value: fmtWan(totalKwh.value) },
  { label: '园区数', value: `${activeParks.value.length} 个` },
  { label: '月份数', value: `${activeMonths.value.length} 月` },
]);
</script>

<style lang="less" scoped>
.structure-report {
  display: grid;
  grid-template-columns: 1.2fr 1fr;
  gap: 16px;

  @media (max-width: 900px) {
    grid-template-columns: 1fr;
  }

  &__panel {
    padding: 12px 14px 8px;
    border: 1px solid var(--ai-hairline);
    border-radius: var(--ai-radius-md);
    background: var(--ai-surface);
  }

  &__head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    margin-bottom: 4px;
  }

  &__title {
    font-size: 13px;
    font-weight: 600;
    color: var(--ai-text);
  }

  &__hint {
    font-size: 11px;
    color: var(--ai-text-mute);
  }

  &__funnel {
    height: 230px;
  }

  &__gauge {
    height: 190px;
  }

  &__facts {
    display: flex;
    justify-content: space-around;
    padding: 8px 0 4px;
    margin: 0;
    list-style: none;
    border-top: 1px dashed var(--ai-hairline);

    li {
      display: flex;
      flex-direction: column;
      gap: 2px;
      align-items: center;
      font-size: 11px;
      color: var(--ai-text-mute);
    }

    b {
      font-family: var(--ai-font-mono);
      font-size: 13px;
      color: var(--ai-text);
    }
  }
}
</style>
