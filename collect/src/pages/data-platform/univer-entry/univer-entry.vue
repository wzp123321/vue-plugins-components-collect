<!--
  Univer BI 数据录入台（宿主 · 极简版）
  ============================================================================
  结构：顶部保存入口 + 表格区（公共组件 bi-fill-grid，自带底部汇总栏）。
  改造说明（extract-bi-fill-grid · P5）：
    · 表格、列配置抽屉、项目/项目分区选择弹框、校验、粘贴约束与底部汇总全部由组件提供；
    · 页面顶部只保留「保存」入口，校验通过后由宿主决定提交方式；
    · 顶部工具栏（新增行/新增列/撤销重做/查找替换）按需求不再保留，原页面那套
      schema / useEntrySheet / useEntryFind / useEntryIO 不再被本页引用。
  ============================================================================ -->
<template>
  <div class="ue-page bi-page">
    <div class="ue-header bi-header">
      <div class="ue-title bi-title">
        <span class="bi-logo">U</span>
        <div>
          <h3>Univer BI 数据录入台</h3>
          <p class="bi-sub">填报 · 校验 · 提交</p>
        </div>
      </div>
      <el-button size="small" type="primary" @click="onSave">保存</el-button>
    </div>

    <div class="ue-grid bi-panel">
      <BiFillGrid ref="gridRef" :columns="columns" mode="edit" editable structure-editable />
    </div>
  </div>
</template>

<script lang="ts" setup>
import { ref } from 'vue';
import { ElMessage } from 'element-plus';
import { BiFillGrid, DEFAULT_COLS, toFillColumns, type FillColumn } from '@/components/bi-fill-grid';

defineOptions({ name: 'UniverEntry' });

/** 列定义直接取组件内置的默认列（与旧页面默认表头一致） */
const columns = ref<FillColumn[]>(toFillColumns(DEFAULT_COLS));

const gridRef = ref<InstanceType<typeof BiFillGrid> | null>(null);

/** 保存：先整表校验，通过才取有效行；错误已由组件就地标红 */
const onSave = () => {
  const grid = gridRef.value;
  if (!grid) return;
  const result = grid.validateRows();
  if (result.valid) {
    const total = grid.getData({ validOnly: true }).length;
    ElMessage.success(`校验通过，可提交 ${total} 行`);
    return;
  }
  ElMessage.error(`共 ${result.errors.length} 处错误${result.firstError ? `：${result.firstError.message}` : ''}`);
};
</script>

<style lang="less" scoped>
/* 页面骨架（.bi-page / .bi-header / .bi-panel）与色板由全局 assets/style/bi-entry.less 提供 */
.ue-grid {
  flex: 1;
  min-height: 0;
}

.ue-grid :deep(.bfg-root) {
  height: 100%;
}
</style>
