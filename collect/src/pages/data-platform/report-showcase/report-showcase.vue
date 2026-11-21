<!--
  报表展示（数据中台 · 展示层）
  ============================================================================
  纵向画廊：七类报表单元依次排列，每个单元由 LazySection 包裹，
  未滚动到视口时只渲染骨架屏，命中视口后才挂载真实内容（含 echarts 初始化）。
  顶部工具条统一筛选 / 下钻 / 导出 / 打印 / 刷新 / 密度，写共享状态驱动全部单元。
-->
<template>
  <div :class="['rs-page', { 'is-compact': state.density === 'compact' }]">
    <header class="rs-head">
      <div class="rs-head__text">
        <div class="rs-head__eyebrow"><span></span> DATA PLATFORM · REPORT</div>
        <h5 class="rs-title">报表展示</h5>
        <p class="rs-desc">
          参考帆软报表形态整理的七类展示单元：交叉表、分组表、明细表、复杂表头、指标卡组、图文联动、结构分析。
          工具条筛选与下钻全表联动；各单元滚动到视口才渲染。
        </p>
      </div>

      <div class="rs-head__stat">
        <div class="rs-count">
          <span class="rs-count__num">{{ renderedCount }}</span>
          <span class="rs-count__total">/ {{ sections.length }}</span>
          <span class="rs-count__label">已渲染</span>
        </div>
      </div>
    </header>

    <div class="rs-overview">
      <div v-for="item in overview" :key="item.label" class="rs-overview__item">
        <span class="rs-overview__label">{{ item.label }}</span>
        <span class="rs-overview__value">
          <b>{{ item.value }}</b>
          <em>{{ item.unit }}</em>
        </span>
        <span
          v-if="item.delta !== undefined"
          :class="['rs-overview__delta', item.delta > 0 ? 'is-up' : item.delta < 0 ? 'is-down' : '']"
        >
          {{ item.delta > 0 ? '↑' : '↓' }} {{ Math.abs(item.delta).toFixed(1) }}%
        </span>
      </div>
    </div>

    <ReportToolbar @refresh="reload" />

    <LazySection
      v-for="item in sections"
      :key="`${item.id}-${reloadKey}`"
      :index="item.index"
      :title="item.title"
      :desc="item.desc"
      :tag="item.tag"
      :min-height="item.minHeight"
      @rendered="onRendered"
    >
      <component :is="item.component" />
    </LazySection>

    <footer class="rs-foot">
      数据为本地 mock，口径与「指标口径管理」示例一致（园区 × 台区 × 用电类型 × 月份 → 售电量）
    </footer>
  </div>
</template>

<script lang="ts" setup>
import { ref } from 'vue';
import LazySection from './components/LazySection.vue';
import ReportToolbar from './components/ReportToolbar.vue';
import CrossTableReport from './components/CrossTableReport.vue';
import GroupTableReport from './components/GroupTableReport.vue';
import DetailTableReport from './components/DetailTableReport.vue';
import ComplexHeaderReport from './components/ComplexHeaderReport.vue';
import KpiCardReport from './components/KpiCardReport.vue';
import ChartTableReport from './components/ChartTableReport.vue';
import StructureReport from './components/StructureReport.vue';
import { useReportFilter } from './report-filter';

defineOptions({ name: 'ReportShowcase' });

const { state, overview } = useReportFilter();

const sections = [
  {
    id: 'cross',
    index: 1,
    title: '交叉表',
    desc: '行 = 园区，列 = 月份，自动行列合计与总计；单元格按数值叠加色阶条件格式。点行下钻。',
    tag: '条件格式 · 下钻',
    minHeight: 340,
    component: CrossTableReport,
  },
  {
    id: 'group',
    index: 2,
    title: '分组表',
    desc: '按园区分组，组头给园区小计与占全量比，组内展开台区明细并标环比。点组头下钻。',
    tag: '分组小计',
    minHeight: 460,
    component: GroupTableReport,
  },
  {
    id: 'detail',
    index: 3,
    title: '明细表',
    desc: '全量明细按列排序后分页，表头随滚动固定，末行自动合计当前页。随筛选实时刷新。',
    tag: '分页 / 排序',
    minHeight: 400,
    component: DetailTableReport,
  },
  {
    id: 'complex',
    index: 4,
    title: '复杂表头',
    desc: '季度 → 月份 → 指标 三级表头合并，对齐中国式复杂报表的典型表样。',
    tag: '多级表头',
    minHeight: 320,
    component: ComplexHeaderReport,
  },
  {
    id: 'kpi',
    index: 5,
    title: '指标卡组',
    desc: '驾驶舱顶部形态：主数值 + 同比环比胶囊 + 纯 SVG 迷你走势线 + 顶部语义色条。',
    tag: 'KPI',
    minHeight: 200,
    component: KpiCardReport,
  },
  {
    id: 'chart',
    index: 6,
    title: '图文联动',
    desc: '柱线混合双轴图 + 台区明细；点击柱子下钻园区，全表联动刷新。',
    tag: '图表联动',
    minHeight: 460,
    component: ChartTableReport,
  },
  {
    id: 'structure',
    index: 7,
    title: '结构分析',
    desc: '用电结构漏斗 + 负荷率仪表盘；漏斗段点选直接筛选用电类型，与全表联动。',
    tag: '漏斗 / 仪表盘',
    minHeight: 320,
    component: StructureReport,
  },
];

const renderedCount = ref(0);
const renderedIndexes = ref<number[]>([]);
const reloadKey = ref(0);

const onRendered = (index: number) => {
  if (renderedIndexes.value.includes(index)) return;
  renderedIndexes.value = [...renderedIndexes.value, index];
  renderedCount.value = renderedIndexes.value.length;
};

/** 重建全部单元：key 变化会让 LazySection 重新走一遍骨架 → 渲染 */
const reload = () => {
  reloadKey.value += 1;
  renderedIndexes.value = [];
  renderedCount.value = 0;
};
</script>

<style lang="less" scoped>
.rs-page {
  --rs-pad: 16px;
  --rs-radius: 14px;

  padding: 20px;
  background: radial-gradient(1200px 400px at 12% -8%, rgb(124 92 255 / 8%), transparent 70%);

  &.is-compact {
    --rs-pad: 9px;
    --rs-radius: 9px;
  }
}

.rs-head {
  display: flex;
  gap: 16px;
  align-items: flex-start;
  justify-content: space-between;
  padding-bottom: 16px;
  margin-bottom: 16px;
  border-bottom: 1px solid var(--ai-hairline);

  &__text {
    min-width: 0;
  }

  &__stat {
    display: flex;
    flex: 0 0 auto;
    gap: 12px;
    align-items: center;
  }

  &__eyebrow {
    display: flex;
    gap: 8px;
    align-items: center;
    margin-bottom: 8px;
    font-family: var(--ai-font-mono);
    font-size: 10px;
    letter-spacing: 0.18em;
    color: var(--ai-text-mute);

    span {
      width: 18px;
      height: 2px;
      background: var(--ai-accent);
    }
  }
}

.rs-title {
  margin: 0;
  font-size: 20px;
  font-weight: 600;
  letter-spacing: 0.02em;
  color: var(--ai-text);
}

.rs-desc {
  max-width: 780px;
  margin: 6px 0 0;
  font-size: 13px;
  line-height: 1.7;
  color: var(--ai-text-mute);
}

.rs-count {
  display: flex;
  gap: 4px;
  align-items: baseline;
  padding: 6px 14px;
  border: 1px solid var(--ai-hairline);
  border-radius: 999px;
  background: var(--ai-surface);

  &__num {
    font-family: var(--ai-font-mono);
    font-size: 16px;
    font-weight: 600;
    color: var(--ai-accent);
  }

  &__total {
    font-family: var(--ai-font-mono);
    font-size: 12px;
    color: var(--ai-text-mute);
  }

  &__label {
    margin-left: 6px;
    font-size: 12px;
    color: var(--ai-text-mute);
  }
}

.rs-overview {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 12px;
  margin-bottom: 16px;

  @media (max-width: 1000px) {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  &__item {
    position: relative;
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding: 12px 16px;
    overflow: hidden;
    border: 1px solid var(--ai-hairline);
    border-radius: var(--rs-radius);
    background: linear-gradient(135deg, var(--ai-surface-raised), var(--ai-surface));

    &::before {
      position: absolute;
      top: 0;
      left: 0;
      width: 3px;
      height: 100%;
      content: '';
      background: linear-gradient(180deg, var(--ai-accent), transparent);
      opacity: 0.7;
    }
  }

  &__label {
    font-size: 11px;
    letter-spacing: 0.05em;
    color: var(--ai-text-mute);
  }

  &__value {
    display: flex;
    gap: 6px;
    align-items: baseline;

    b {
      font-family: var(--ai-font-mono);
      font-size: 20px;
      font-weight: 600;
      color: var(--ai-text);
    }

    em {
      font-size: 11px;
      font-style: normal;
      color: var(--ai-text-mute);
    }
  }

  &__delta {
    font-family: var(--ai-font-mono);
    font-size: 11px;

    &.is-up {
      color: #ff5a3c;
    }

    &.is-down {
      color: #38d39f;
    }
  }
}

.rs-foot {
  padding: 12px 4px 4px;
  font-size: 12px;
  color: var(--ai-text-mute);
}
</style>
