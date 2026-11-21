<!--
  指标卡组（KPI + 同比环比 + 迷你走势）
  ============================================================================
  驾驶舱顶部的指标卡形态：主数值 + 变化率胶囊 + sparkline 走势线。
  数据来自共享筛选状态，随工具条筛选 / 下钻实时刷新。
-->
<template>
  <div class="kpi-report">
    <article v-for="card in cards" :key="card.label" class="kpi-card">
      <span class="kpi-card__bar" :style="{ background: card.color }"></span>
      <header class="kpi-card__head">
        <span class="kpi-card__label">{{ card.label }}</span>
        <span v-if="card.delta !== undefined" :class="['kpi-card__delta', deltaClass(card.delta)]">
          {{ card.delta > 0 ? '↑' : '↓' }} {{ Math.abs(card.delta).toFixed(1) }}%
        </span>
      </header>

      <div class="kpi-card__value">
        <span class="kpi-card__num">{{ card.value }}</span>
        <span class="kpi-card__unit">{{ card.unit }}</span>
      </div>

      <SparkLine :values="card.spark" :color="card.color" class="kpi-card__spark" />

      <footer class="kpi-card__foot">{{ card.note }}</footer>
    </article>
  </div>
</template>

<script lang="ts" setup>
import { computed } from 'vue';
import SparkLine from './SparkLine.vue';
import { fmtWan } from '../mock';
import { useReportFilter } from '../report-filter';

defineOptions({ name: 'KpiCardReport' });

const { monthSummary, parkSummary, totalKwh, totalYoy, mom, peakPark, loadRate } = useReportFilter();

interface KpiCard {
  label: string;
  value: string;
  unit: string;
  delta?: number;
  note: string;
  spark: number[];
  color: string;
}

/** 涨红跌绿（国内习惯） */
const deltaClass = (value: number) => {
  if (value > 0) return 'is-up';
  if (value < 0) return 'is-down';
  return '';
};

const cards = computed<KpiCard[]>(() => {
  const monthSpark = monthSummary.value.map((item) => item.kwh);
  const parkSpark = parkSummary.value.map((item) => item.kwh);
  return [
    {
      label: '售电量',
      value: fmtWan(totalKwh.value).replace(' 万', ''),
      unit: '万 kWh',
      delta: totalYoy.value,
      note: `当前筛选 · ${monthSummary.value.length} 个月`,
      spark: monthSpark,
      color: 'var(--ai-accent)',
    },
    {
      label: '末月环比',
      value: mom.value.toFixed(1),
      unit: '%',
      delta: mom.value,
      note: '末月对次末月',
      spark: monthSpark,
      color: 'var(--ai-accent-2)',
    },
    {
      label: '峰值园区',
      value: peakPark.value.park,
      unit: fmtWan(peakPark.value.kwh),
      delta: peakPark.value.yoy,
      note: '当前范围内最高',
      spark: parkSpark,
      color: '#f5a623',
    },
    {
      label: '负荷率',
      value: loadRate.value.toFixed(1),
      unit: '%',
      note: '电量 / 设计容量',
      spark: parkSpark,
      color: '#38d39f',
    },
  ];
});
</script>

<style lang="less" scoped>
.kpi-report {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 12px;

  @media (max-width: 1100px) {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

.kpi-card {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 14px 16px 12px;
  overflow: hidden;
  border: 1px solid var(--ai-hairline);
  border-radius: var(--ai-radius-md);
  background: var(--ai-surface);

  &__bar {
    position: absolute;
    top: 0;
    right: 0;
    left: 0;
    height: 2px;
    opacity: 0.8;
  }

  &__head {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }

  &__label {
    font-size: 12px;
    color: var(--ai-text-mute);
  }

  &__delta {
    padding: 1px 7px;
    font-family: var(--ai-font-mono);
    font-size: 11px;
    border-radius: 999px;

    &.is-up {
      color: #ff5a3c;
      background: rgb(255 90 60 / 12%);
    }

    &.is-down {
      color: #38d39f;
      background: rgb(56 211 159 / 12%);
    }
  }

  &__value {
    display: flex;
    gap: 6px;
    align-items: baseline;
  }

  &__num {
    font-family: var(--ai-font-mono);
    font-size: 24px;
    font-weight: 600;
    line-height: 1.1;
    color: var(--ai-text);
  }

  &__unit {
    font-size: 12px;
    color: var(--ai-text-mute);
  }

  &__spark {
    margin: 2px 0;
  }

  &__foot {
    font-size: 11px;
    color: var(--ai-text-mute);
  }
}
</style>
