<!--
  指标健康看板（页面集成层）
  ============================================================================
  页面只负责编排：标题 + 常驻演示披露、主题域筛选、总览卡、主题域分布、
  明细表与选中详情。全部状态（加载、筛选、选中、汇总）来自 useMetricHealth，
  子组件只接 props / 回抛 select，保证总览、表格、详情同源。
-->
<template>
  <div class="metric-health-page">
    <div class="page-head">
      <div>
        <h5>指标健康看板</h5>
        <p class="page-desc">
          从既有指标与血缘数据派生健康等级、健康分与检查项，支持按主题域筛选并查看选中指标的健康趋势与检查明细；
          健康度与治理状态相互独立，仅作为观察维度展示。
        </p>
      </div>
    </div>

    <el-alert
      class="disclosure-alert"
      type="warning"
      :closable="false"
      show-icon
      title="演示数据由 mock 生成，非真实监控"
      description="健康检查项由既有 mock 指标与血缘数据派生，健康分与趋势为确定性演示值，不代表真实采集结果。"
    />

    <div class="health-toolbar">
      <div class="toolbar-item">
        <span class="toolbar-label">主题域</span>
        <el-select v-model="domainFilter" size="small" clearable placeholder="全部主题域" style="width: 180px">
          <el-option v-for="domain in domains" :key="domain" :label="domain" :value="domain" />
        </el-select>
      </div>
      <span class="toolbar-hint">筛选后总览计数、主题域分布与明细表同步更新</span>
    </div>

    <el-alert
      v-if="error"
      class="error-alert"
      type="error"
      :closable="false"
      show-icon
      :title="`指标健康数据加载失败：${error}`"
    />

    <el-skeleton :loading="loading" animated :rows="8">
      <template #default>
        <HealthSummaryCards :summary="summary" />
        <HealthDomainChart :list="filteredList" />
        <HealthTable :list="filteredList" :selected-code="selected?.code" @select="selectMetric" />
        <HealthDetailPanel :metric="selected" />
      </template>
    </el-skeleton>
  </div>
</template>

<script lang="ts" setup>
import { useMetricHealth } from './hooks/useMetricHealth';
import HealthSummaryCards from './components/HealthSummaryCards.vue';
import HealthDomainChart from './components/HealthDomainChart.vue';
import HealthTable from './components/HealthTable.vue';
import HealthDetailPanel from './components/HealthDetailPanel.vue';

defineOptions({ name: 'MetricHealth' });

const { loading, error, domains, domainFilter, filteredList, selected, selectMetric, summary } = useMetricHealth();
</script>

<style lang="less" scoped>
.metric-health-page {
  padding: 20px;
  overflow-y: auto;
  color: var(--ai-text);
}

.page-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  margin-bottom: 12px;
}

.page-desc {
  max-width: 760px;
  margin: 6px 0 0;
  font-size: var(--ai-font-size-sm);
  line-height: 1.7;
  color: var(--ai-text-dim);
}

.disclosure-alert,
.error-alert {
  margin-bottom: 12px;
}

.health-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px;
  padding: 10px 12px;
  margin-bottom: 12px;
  border: 1px solid var(--ai-hairline);
  border-radius: var(--ai-radius-md);
  background: var(--ai-surface-raised);
}

.toolbar-item {
  display: flex;
  align-items: center;
  gap: 6px;
}

.toolbar-label {
  font-size: var(--ai-font-size-sm);
  color: var(--ai-text-dim);
  white-space: nowrap;
}

.toolbar-hint {
  font-size: var(--ai-font-size-xs);
  color: var(--ai-text-mute);
}
</style>
