<!--
  迷你走势线（纯 SVG，本地实现）
  ============================================================================
  表格里的 sparkline 数量多、尺寸小，用 echarts 实例不划算，这里直接算点画折线。
  颜色只按健康等级取状态色，不做额外视觉强调。
-->
<template>
  <svg class="health-spark" :class="`health-spark--${level}`" viewBox="0 0 100 28" preserveAspectRatio="none" aria-hidden="true">
    <polygon v-if="areaPoints" :points="areaPoints" class="health-spark__area" />
    <polyline v-if="linePoints" :points="linePoints" class="health-spark__line" />
  </svg>
</template>

<script lang="ts" setup>
import { computed } from 'vue';
import type { HealthLevel } from '../health.api';

defineOptions({ name: 'HealthSpark' });

const props = defineProps<{ points: number[]; level: HealthLevel }>();

/** 把数值序列映射到 100 x 28 的 viewBox 坐标（上下各留 3px 边距） */
const coords = computed<string[]>(() => {
  const values = props.points;
  if (values.length === 0) {
    return [];
  }
  if (values.length === 1) {
    return ['0,14', '100,14'];
  }
  const max = Math.max(...values);
  const min = Math.min(...values);
  const span = max - min || 1;
  const step = 100 / (values.length - 1);
  return values.map((value, index) => {
    const x = index * step;
    const y = 25 - ((value - min) / span) * 22;
    return `${x.toFixed(2)},${y.toFixed(2)}`;
  });
});

const linePoints = computed(() => coords.value.join(' '));

/** 面积路径与折线共用顶点，首尾落到基线 */
const areaPoints = computed(() => {
  if (coords.value.length === 0) {
    return '';
  }
  return `${linePoints.value} 100,28 0,28`;
});
</script>

<style lang="less" scoped>
.health-spark {
  display: block;
  width: 100%;
  height: 28px;
  overflow: visible;
  color: var(--el-color-info);

  &--healthy {
    color: var(--el-color-success);
  }

  &--warning {
    color: var(--el-color-warning);
  }

  &--critical {
    color: var(--el-color-danger);
  }

  &__line {
    fill: none;
    stroke: currentColor;
    stroke-width: 1.6;
    stroke-linecap: round;
    stroke-linejoin: round;
  }

  &__area {
    fill: currentColor;
    opacity: 0.12;
  }
}
</style>
