<script setup lang="ts">
// 顶部工具条（Excel ribbon 风格）：纯图标按钮 + 悬浮提示，能图标的都用图标。
// 状态与动作全部来自页面装配的 hooks，本组件只做展示与事件转发（纯 UI 层，不含业务判断）。
// 协作：props.core(校验/历史/搜索) / props.ops(行与列操作) / props.find(查找)
// 工具条口径对齐 Univer 录入台：新增行 / 新增列 / 撤销重做 / 搜索 / 查找替换 / 保存。
// ⚠️ 权限由页面按形态传入：不可录入时「新增行 / 保存」置灰，不可改结构时「新增列」置灰 ——
//    按钮消失会让人以为功能没了，置灰 + tooltip 说明才是可理解的。
import {
  Plus,
  Grid,
  RefreshLeft,
  RefreshRight,
  Search,
  EditPen,
  Select,
} from '@element-plus/icons-vue';
import type { GridCore } from '../hooks/useGridCore';
import type { GridOps } from '../hooks/useGridOps';
import type { GridFindReplace } from '../hooks/useGridFindReplace';

defineOptions({ name: 'GridToolbar' });
const props = defineProps<{
  core: GridCore;
  ops: GridOps;
  find: GridFindReplace;
  /** 单元格可录入（新增行 / 保存） */
  canEditCell: boolean;
  /** 结构可编辑（新增列） */
  canEditStructure: boolean;
}>();

// 把各个 hook 暴露的"动作/状态"解构到模板可直接用的局部变量（均为响应式 ref 或函数）
const { addRow, openAddColumn, submit, submitting } = props.ops;
const { canUndo, undo, canRedo, redo, searchText } = props.core;
const { findVisible } = props.find;

/** 不可用时的 tooltip 文案：说清"为什么不能点" */
const tip = (ok: boolean, text: string, blocked: string): string => (ok ? text : blocked);
</script>

<template>
  <div class="dt-toolbar bi-toolbar">
    <!-- 新增行 / 新增列 -->
    <div class="tb-group">
      <el-tooltip :content="tip(canEditCell, '新增行', '当前形态不可录入，无法新增行')" placement="bottom">
        <el-button :icon="Plus" size="small" :disabled="!canEditCell" @click="addRow" />
      </el-tooltip>
      <el-tooltip :content="tip(canEditStructure, '新增列', '当前形态不可改结构，无法新增列')" placement="bottom">
        <el-button :icon="Grid" size="small" :disabled="!canEditStructure" @click="openAddColumn()" />
      </el-tooltip>
    </div>
    <el-divider direction="vertical" />

    <!-- 撤销重做 -->
    <div class="tb-group">
      <el-tooltip content="撤销 (Ctrl+Z)" placement="bottom">
        <el-button :icon="RefreshLeft" size="small" :disabled="!canUndo" @click="undo" />
      </el-tooltip>
      <el-tooltip content="重做 (Ctrl+Y)" placement="bottom">
        <el-button :icon="RefreshRight" size="small" :disabled="!canRedo" @click="redo" />
      </el-tooltip>
    </div>
    <el-divider direction="vertical" />

    <!-- 查找 / 搜索 -->
    <div class="tb-group">
      <el-input v-model="searchText" placeholder="全局搜索…" clearable :prefix-icon="Search" size="small" style="width: 170px" />
      <el-tooltip content="查找替换 (Ctrl+F)" placement="bottom">
        <el-button :icon="EditPen" size="small" type="primary" plain @click="findVisible = !findVisible" />
      </el-tooltip>
    </div>
    <el-divider direction="vertical" />

    <!-- 保存（先结束编辑 → 列结构校验 → 全量复校验 → 标红 + 跳首个错误） -->
    <div class="tb-group">
      <el-tooltip :content="tip(canEditCell, '保存（先结束编辑，再全量校验）', '当前形态不可录入，无需保存')" placement="bottom">
        <el-button type="success" :icon="Select" size="small" :loading="submitting" :disabled="!canEditCell" @click="submit" />
      </el-tooltip>
    </div>
  </div>
</template>

<style scoped>
/* 骨架（横条 / 边框 / 圆角 / 分组间距）见全局 .bi-toolbar，此处只留 vxe 专有部分 */
/* 图标按钮去掉默认左右内边距，让 ribbon 更紧凑 */
.tb-group :deep(.el-button.is-circle),
.tb-group :deep(.el-button:not(.el-button--small) .el-icon) {
  padding: 0;
}
</style>
