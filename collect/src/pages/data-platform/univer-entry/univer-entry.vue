<!--
  Univer BI 数据录入台（宿主 · 极简版）
  ============================================================================
  结构：顶部保存入口 + 表格区（公共组件 bi-fill-grid，自带底部汇总栏）。
  形态：mode="fill"（填报态：可录入、可增删行），另显式 structure-editable 打开列设置——
        本页是组件收集站的「设计 + 填报一体」演示，业务填报页不需要这个覆盖（hlms 的 fill 态不允许改结构）。
  保存：先 await endEditing() 结束单元格编辑，再整表校验取数。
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
      <el-button size="small" type="primary" :loading="saving" @click="onSave">保存</el-button>
    </div>

    <div class="ue-grid bi-panel">
      <BiFillGrid
        ref="gridRef"
        :columns="columns"
        mode="fill"
        structure-editable
        @ready="onReady"
        @paste-rejected="onPasteRejected"
      />
    </div>
  </div>
</template>

<script lang="ts" setup>
import { ref } from 'vue';
import { ElMessage } from 'element-plus';
import {
  BiFillGrid,
  DEFAULT_COLS,
  toFillColumns,
  type FillColumn,
  type FillPasteRejectedPayload,
} from '@/components/bi-fill-grid';

defineOptions({ name: 'UniverEntry' });

/** 列定义直接取组件内置的默认列（与旧页面默认表头一致） */
const columns = ref<FillColumn[]>(toFillColumns(DEFAULT_COLS));

const gridRef = ref<InstanceType<typeof BiFillGrid> | null>(null);
const saving = ref(false);

const onReady = () => {
  ElMessage.success('表格已就绪，可直接录入');
};

/** 粘贴被拒：组件不弹提示，由宿主决定呈现方式 */
const onPasteRejected = (payload: FillPasteRejectedPayload) => {
  ElMessage.warning(payload.message);
};

/**
 * 保存：先结束单元格编辑（否则编辑框仍在聚焦时会取到上一次落格的值），再整表校验。
 * 校验通过才取有效行；错误已由组件就地标红。
 */
const onSave = async () => {
  const grid = gridRef.value;
  if (!grid) return;
  saving.value = true;
  try {
    await grid.endEditing();
    const result = grid.validateRows();
    if (result.valid) {
      const total = grid.getData({ validOnly: true }).length;
      ElMessage.success(`校验通过，可提交 ${total} 行`);
      return;
    }
    ElMessage.error(`共 ${result.errors.length} 处错误${result.firstError ? `：${result.firstError.message}` : ''}`);
  } finally {
    saving.value = false;
  }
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
