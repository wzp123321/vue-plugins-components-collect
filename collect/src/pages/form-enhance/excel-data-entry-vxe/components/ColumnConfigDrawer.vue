<script setup lang="ts">
// 列配置抽屉（vxe 版适配层）
// ---------------------------------------------------------------------------
// UI 已抽到 components/bi-column-drawer（三套录入台共用，交互唯一定义处）。
// 本文件只做「vxe 列定义 ⇄ 共享草稿」的映射，不写布局：
//   - 选项：vxe 存 { code, name }，抽屉按「名称 + 编码」两个数组来回，这里合成 / 拆开；
//   - 新增：由 openAddColumn 触发（add=true），确认后走 ops.insertColumnAt；
//   - 编辑：点表头触发，确认后走 ops.updateColumn。
//
// 能力差异（caps）：vxe 列宽由表头拖拽 + 容器等比分配决定，故不开放「手填列宽」；
// 物理字段名由系统按 col_N 生成，也不开放；冻结 / 表头分组是 vxe 原生能力，照常开放。
import { computed } from 'vue';
import { ElMessage } from 'element-plus';
import BiColumnDrawer from '@/components/bi-column-drawer/bi-column-drawer.vue';
import type { ColumnAddDraft, ColumnCaps, ColumnEditDraft } from '@/components/bi-column-drawer/types';
import type { BiColLike } from '@/utils/bi-entry';
import type { GridCore } from '../hooks/useGridCore';
import { mergeOptions, type ColumnInput, type GridOps } from '../hooks/useGridOps';
import type { ColDef } from '../types';

defineOptions({ name: 'ColumnConfigDrawer' });
const props = defineProps<{
  core: GridCore;
  ops: GridOps;
  /** 编辑模式的列 field（新增模式忽略） */
  field: string;
  /** 新增模式 */
  add?: boolean;
  visible: boolean;
}>();
const emit = defineEmits<{ (e: 'update:visible', v: boolean): void }>();

const { columnDefs } = props.core;
const { removeCol } = props.ops;

const proxyVisible = computed({
  get: () => props.visible,
  set: (v: boolean) => emit('update:visible', v),
});

const caps: ColumnCaps = {
  frozen: true,
  group: true,
  optionCode: true,
  percent: true,
  project: true,
  region: true,
};

/** 真实列定义（响应式）：field 变化或被删除时自动失效，抽屉里会显示"列不存在" */
const realDef = computed<ColDef | null>(
  () => columnDefs.value.find((d) => d.field === props.field) ?? null,
);

/** ColDef → 抽屉用的列定义（options 拆成名称数组，编码另走 columnCodes） */
const toDrawerCol = (d: ColDef): BiColLike => ({
  field: d.field,
  label: d.label,
  type: d.type,
  required: d.required,
  visible: d.visible,
  frozen: d.frozen,
  width: d.width,
  group: d.group,
  dateFormat: d.dateFormat,
  options: (d.options ?? []).map((o) => o.name),
  rules: d.rules,
  cross: d.cross,
});

const drawerColumn = computed(() => (realDef.value && !props.add ? toDrawerCol(realDef.value) : null));
const drawerCodes = computed(() => (realDef.value && !props.add ? (realDef.value.options ?? []).map((o) => o.code) : []));
const drawerSiblings = computed(() => columnDefs.value.map(toDrawerCol));

/** 抽屉载荷 → ops 入参（选项两数组合成 { code, name }，缺编码自动补） */
const toInput = (draft: ColumnEditDraft | ColumnAddDraft): ColumnInput => ({
  label: draft.label,
  type: draft.type,
  required: draft.required,
  visible: draft.visible,
  frozen: draft.frozen,
  group: draft.group,
  dateFormat: draft.dateFormat,
  options: draft.type === 'select' ? mergeOptions(draft.options, draft.optionCodes) : undefined,
  rules: draft.rules,
});

/** 改列：写回后重校（updateColumn 内部已入撤销栈、重校、bump） */
const applyEdit = (draft: ColumnEditDraft) => {
  if (!realDef.value) return;
  const res = props.ops.updateColumn(realDef.value.field, toInput(draft));
  if (res.ok) ElMessage.success(res.message ?? '已更新');
  else ElMessage.warning(res.message ?? '更新失败');
};

/** 新增列：按打开时记下的插入位置落位 */
const applyAdd = (draft: ColumnAddDraft) => {
  const at = props.ops.columnInsertAt.value;
  const res = props.ops.insertColumnAt(at === null ? -1 : at, toInput(draft));
  if (res.ok) ElMessage.success(res.message ?? '已新增列');
  else ElMessage.warning(res.message ?? '新增失败');
};

/** 删除该列（沿用 ops.removeCol：内部已入撤销栈并处理行/错误/筛选清理） */
const onRemove = () => {
  if (!realDef.value) return;
  const res = removeCol(realDef.value.field);
  if (res.ok) ElMessage.success(res.message ?? '已删除该列');
};
</script>

<template>
  <BiColumnDrawer
    v-model:visible="proxyVisible"
    :column="drawerColumn"
    :add="add"
    :next-field="ops.columnNextField.value"
    :column-codes="drawerCodes"
    :siblings="drawerSiblings"
    :caps="caps"
    @confirm="applyEdit"
    @add="applyAdd"
    @remove="onRemove"
  />
</template>
