<!--
  图文报表（图表 ↔ 明细联动）
  ============================================================================
  柱线混合（柱 = 售电量，线 = 同比，双轴）+ 下方台区明细表。
  点击柱子下钻到该园区，写入共享 drillPark，所有单元一起联动；
  再次点击取消下钻回到全量。明细表跟随当前下钻园区。
-->
<template>
  <div class="chart-table">
    <div class="chart-table__head">
      <span class="chart-table__title">园区售电量与同比</span>
      <span class="chart-table__hint">点击柱子联动全部单元</span>
    </div>

    <div ref="el" class="chart-table__chart"></div>

    <div class="chart-table__detail">
      <div class="chart-table__detail-head">
        <span class="chart-table__park">{{ activePark }}</span>
        <span class="chart-table__sub">台区 × 月份明细 (kWh) · 小计 {{ totalText }}</span>
      </div>
      <table class="mini-table">
        <thead>
          <tr>
            <th class="is-stub">台区</th>
            <th v-for="month in activeMonths" :key="month">{{ month }}</th>
            <th>合计</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="row in detailRows" :key="row.transformer">
            <td class="is-stub">{{ row.transformer }}</td>
            <td v-for="(value, i) in row.values" :key="`${row.transformer}-${i}`">{{ fmtKwh(value) }}</td>
            <td class="is-strong">{{ fmtKwh(row.total) }}</td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
</template>

<script lang="ts" setup>
import { computed, watch } from 'vue';
import type { EChartsOption } from '@/config/echarts/setup';
import { chartToken } from '@/config/echarts/theme';
import { useChartContainer, type ChartEventParams } from '@/hooks';
import { PARKS, fmtKwh, fmtWan, parkDetail } from '../mock';
import { useReportFilter } from '../report-filter';

defineOptions({ name: 'ChartTableReport' });

const { state, chartParks, activeMonths, filteredRows, toggleDrillPark } = useReportFilter();

/** 未下钻时明细全量汇总展示，下钻后只展示该园区 */
const activePark = computed(() => state.drillPark || '全部园区');
const detailRows = computed(() =>
  state.drillPark
    ? parkDetail(filteredRows.value, state.drillPark, activeMonths.value)
    : PARKS.map((park) => ({
        transformer: park,
        values: activeMonths.value.map(
          (month) => filteredRows.value.filter((r) => r.park === park && r.month === month).reduce((a, r) => a + r.kwh, 0),
        ),
        total: filteredRows.value.filter((r) => r.park === park).reduce((a, r) => a + r.kwh, 0),
      })),
);

const buildOption = (): EChartsOption => {
  const dim = chartToken('textDim');
  const border = chartToken('borderStrong');
  const drill = state.drillPark;

  return {
    grid: { left: 4, right: 4, top: 34, bottom: 4, containLabel: true },
    legend: { top: 0, right: 0, itemWidth: 8, itemHeight: 8, icon: 'roundRect' },
    tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' } },
    xAxis: {
      type: 'category',
      data: PARKS,
      axisTick: { show: false },
      axisLabel: { color: dim, formatter: (value: string) => (drill === value ? `{active|${value}}` : value), rich: { active: { color: chartToken('accent'), fontWeight: 'bold' } } },
      axisLine: { lineStyle: { color: border } },
    },
    yAxis: [
      {
        type: 'value',
        name: '万 kWh',
        nameTextStyle: { color: dim, align: 'left' },
        axisLabel: { color: dim },
        splitLine: { lineStyle: { color: chartToken('border'), type: 'dashed' } },
      },
      {
        type: 'value',
        name: '同比 %',
        nameTextStyle: { color: dim, align: 'right' },
        axisLabel: { color: dim },
        splitLine: { show: false },
      },
    ],
    series: [
      {
        name: '售电量',
        type: 'bar',
        barWidth: 26,
        itemStyle: { borderRadius: [4, 4, 0, 0], color: chartToken('accent') },
        data: chartParks.value.map((item) => ({
          value: Number((item.kwh / 10000).toFixed(1)),
          itemStyle: { opacity: !drill || drill === item.park ? 1 : 0.3 },
        })),
      },
      {
        name: '同比',
        type: 'line',
        yAxisIndex: 1,
        smooth: true,
        symbolSize: 6,
        lineStyle: { width: 2 },
        data: chartParks.value.map((item) => Number(item.yoy.toFixed(1))),
      },
    ],
  };
};

const onChartClick = (params: ChartEventParams) => {
  const park = params.name;
  if (park) toggleDrillPark(park);
};

const { el, chart } = useChartContainer(buildOption, { events: { click: onChartClick } });

/** 下钻 / 筛选变化 → 重建柱图配置 */
watch([() => state.drillPark, chartParks, activeMonths], () => chart.value?.setOption(buildOption(), true));

const totalText = computed(() => fmtWan(detailRows.value.reduce((acc, row) => acc + row.total, 0)));
</script>

<style lang="less" scoped>
.chart-table {
  &__head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 8px;
  }

  &__title {
    font-size: 13px;
    font-weight: 600;
    color: var(--ai-text);
  }

  &__hint {
    font-size: 12px;
    color: var(--ai-text-mute);
  }

  &__chart {
    height: 240px;
  }

  &__detail {
    margin-top: 12px;
    border-top: 1px dashed var(--ai-hairline);
  }

  &__detail-head {
    display: flex;
    gap: 8px;
    align-items: baseline;
    padding: 10px 0 6px;
  }

  &__park {
    font-size: 13px;
    font-weight: 600;
    color: var(--ai-text);
  }

  &__sub {
    font-size: 11px;
    color: var(--ai-text-mute);
  }
}

.mini-table {
  width: 100%;
  font-size: 13px;
  color: var(--ai-text-dim);
  border-collapse: separate;
  border-spacing: 0;

  th,
  td {
    padding: 8px 10px;
    text-align: right;
    border-bottom: 1px solid var(--ai-hairline);
  }

  thead th {
    font-weight: 600;
    color: var(--ai-text);
    text-align: right;
    background: var(--ai-surface-hover);
  }

  .is-stub {
    text-align: left;
    color: var(--ai-text);
  }

  thead .is-stub {
    text-align: left;
  }

  .is-strong {
    font-weight: 600;
    color: var(--ai-text);
  }

  tbody tr:hover td {
    background: var(--ai-surface-hover);
  }
}
</style>
