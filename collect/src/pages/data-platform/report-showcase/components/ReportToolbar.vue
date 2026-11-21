<!--
  报表工具条
  ============================================================================
  集中承载全局操作：园区/月份/用电类型筛选、下钻面包屑、密度切换、
  导出 CSV / 打印 / 刷新。所有筛选写入 report-filter 单例，驱动全部单元。
-->
<template>
  <div class="report-toolbar">
    <div class="report-toolbar__filters">
      <el-select
        v-model="state.parks"
        multiple
        collapse-tags
        collapse-tags-tooltip
        clearable
        placeholder="全部园区"
        size="small"
        class="report-toolbar__select"
      >
        <el-option v-for="park in PARKS" :key="park" :label="park" :value="park" />
      </el-select>

      <el-select
        v-model="state.months"
        multiple
        collapse-tags
        collapse-tags-tooltip
        clearable
        placeholder="全部月份"
        size="small"
        class="report-toolbar__select"
      >
        <el-option v-for="month in MONTHS" :key="month" :label="month" :value="month" />
      </el-select>

      <el-select
        v-model="state.energyTypes"
        multiple
        collapse-tags
        collapse-tags-tooltip
        clearable
        placeholder="全部用电类型"
        size="small"
        class="report-toolbar__select report-toolbar__select--wide"
      >
        <el-option v-for="type in ENERGY_TYPES" :key="type" :label="type" :value="type" />
      </el-select>
    </div>

    <div class="report-toolbar__actions">
      <transition name="rs-fade">
        <button v-if="isFiltered" type="button" class="report-toolbar__drill" @click="clearAll">
          <span class="report-toolbar__drill-dot"></span>
          {{ state.drillPark ? `已下钻：${state.drillPark}` : '已筛选' }}
          <span class="report-toolbar__drill-x">×</span>
        </button>
      </transition>

      <el-radio-group v-model="state.density" size="small" class="report-toolbar__density">
        <el-radio-button value="comfortable">舒适</el-radio-button>
        <el-radio-button value="compact">紧凑</el-radio-button>
      </el-radio-group>

      <el-tooltip content="导出当前视图 CSV" placement="bottom">
        <el-button size="small" :icon="Download" @click="exportCsv" />
      </el-tooltip>
      <el-tooltip content="打印" placement="bottom">
        <el-button size="small" :icon="Printer" @click="print" />
      </el-tooltip>
      <el-button size="small" :icon="Refresh" @click="emit('refresh')">刷新</el-button>
    </div>
  </div>
</template>

<script lang="ts" setup>
import { Download, Printer, Refresh } from '@element-plus/icons-vue';
import { ENERGY_TYPES, MONTHS, PARKS } from '../mock';
import { useReportFilter } from '../report-filter';

defineOptions({ name: 'ReportToolbar' });

const emit = defineEmits<{ (e: 'refresh'): void }>();

const { state, isFiltered, clearAll, exportCsv, print } = useReportFilter();
</script>

<style lang="less" scoped>
.report-toolbar {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  align-items: center;
  justify-content: space-between;
  padding: 12px 14px;
  margin-bottom: 16px;
  border: 1px solid var(--ai-hairline);
  border-radius: var(--ai-radius-md);
  background: var(--ai-surface-raised);

  &__filters,
  &__actions {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    align-items: center;
  }

  &__select {
    width: 140px;
  }

  &__select--wide {
    width: 170px;
  }

  &__density {
    margin-right: 2px;
  }

  &__drill {
    display: inline-flex;
    gap: 7px;
    align-items: center;
    padding: 5px 11px;
    font-size: 12px;
    color: var(--ai-accent);
    cursor: pointer;
    background: var(--ai-accent-soft);
    border: 1px dashed var(--ai-accent);
    border-radius: 999px;

    &:hover {
      border-style: solid;
    }
  }

  &__drill-dot {
    width: 6px;
    height: 6px;
    background: var(--ai-accent);
    border-radius: 50%;
    box-shadow: 0 0 0 3px rgb(124 92 255 / 18%);
  }

  &__drill-x {
    margin-left: 2px;
    font-size: 14px;
    line-height: 1;
  }
}

.rs-fade-enter-active,
.rs-fade-leave-active {
  transition: opacity 0.2s ease, transform 0.2s ease;
}

.rs-fade-enter-from,
.rs-fade-leave-to {
  opacity: 0;
  transform: translateX(-6px);
}
</style>
