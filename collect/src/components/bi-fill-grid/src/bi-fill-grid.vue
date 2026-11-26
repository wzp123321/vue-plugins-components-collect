<!--
  BI 填报表格（bi-fill-grid · 容器层）
  ============================================================================
  本文件职责：
  1. 承载 Univer 画布挂载点、底部汇总栏（行数 / 选中 / 错误 / 选区统计）与组件根样式域；
  2. 由 mode / editable / structureEditable 三个开关推导三形态（查看 / 设计 / 填报），
     分支一律读 canEditCell / canEditStructure / canOperateRows，不再散判 mode；
  3. 对外暴露宿主契约方法（列、数据、选区、形态、权限），内部装配交给 use-fill-sheet；
  4. 保存按钮留在宿主页面，组件不提供提交入口。

  说明：
    - 查看态以 DOM 级输入拦截实现（Univer OSS 1.3 没有工作表级只读权限 API）；
    - 组件不弹任何全局提示，校验 / 粘贴拒绝一律以返回值或事件回传宿主。
  ============================================================================ -->
<template>
  <div
    ref="rootRef"
    class="bfg-root"
    :class="{ 'bfg-structure-editable': canEditStructure, 'bfg-row-operable': canOperateRows }"
  >
    <div ref="containerRef" class="bfg-canvas" />
    <div class="bfg-summary bi-statusbar">
      <span class="sb-item pos">{{ activeCell }}</span>
      <span class="sb-item">行数 <b>{{ summaryRows.toLocaleString() }}</b></span>
      <span class="sb-item">选中 <b :class="{ 'c-ok': selectionCellCount > 0 }">{{ selectionCellCount }}</b></span>
      <span class="sb-item">错误 <b :class="{ 'c-danger': summaryErrors > 0 }">{{ summaryErrors }}</b></span>
      <template v-if="selectionStats">
        <span class="sb-sep" />
        <span class="sb-item">选区统计：</span>
        <span class="sb-item">计数 <b>{{ selectionStats.count }}</b></span>
        <span class="sb-item">求和 <b>{{ selectionStats.sum }}</b></span>
        <span class="sb-item">平均 <b>{{ selectionStats.avg }}</b></span>
        <span class="sb-item">最大 <b>{{ selectionStats.max }}</b></span>
        <span class="sb-item">最小 <b>{{ selectionStats.min }}</b></span>
      </template>
    </div>
    <ColumnSettingDrawer
      v-model:visible="drawerVisible"
      :mode="drawerMode"
      :column="drawerColumn"
      :next-field="drawerNextField"
      :columns="defs"
      :locked="lockColumnType"
      :error="drawerError"
      @submit="onDrawerSubmit"
    />
    <FillPickerDialog
      v-model:visible="pickerVisible"
      :type="pickerType"
      :current="pickerCurrent"
      @confirm="onPickerConfirm"
    />
  </div>
</template>

<script lang="ts" setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import {
  DEFAULT_DATA_ROWS,
  HEADER_ROW,
  isOptionType,
  isPickerType,
  makeEmptyRecord,
  optionCodeOfName,
  optionNameOfCode,
  recordIsEmpty,
  recordSignature,
  toColDefs,
  toFillColumn,
  toFillColumns,
  type ColDef,
  type EntryRecord,
} from './schema';
import { useFillSheet } from './use-fill-sheet';
import { useFillOps, type ColumnInput } from './use-fill-ops';
import { useFillPaste } from './use-fill-paste';
import { LIVE_VALIDATE_LIMIT, useFillRules } from './use-fill-rules';
import ColumnSettingDrawer from './components/column-setting-drawer.vue';
import FillPickerDialog from './components/picker-dialog.vue';
import type { PickerType, PickerValue } from './project-data';
import type {
  FillCellDblClickPayload,
  FillColumn,
  FillError,
  FillGetDataOptions,
  FillGridMode,
  FillPasteRejectedPayload,
  FillPermissions,
  FillRow,
  FillSelection,
  FillValidationResult,
} from '../types';

defineOptions({ name: 'BiFillGrid' });

const emit = defineEmits<{
  (e: 'change', rows: FillRow[]): void;
  (e: 'columns-change', columns: FillColumn[]): void;
  (e: 'selection-change', selection: FillSelection | null): void;
  (e: 'cell-dblclick', payload: FillCellDblClickPayload): void;
  (e: 'validation-change', errors: FillError[]): void;
  (e: 'paste-rejected', payload: FillPasteRejectedPayload): void;
}>();

const props = withDefaults(
  defineProps<{
    /** 列定义（完全按传入顺序渲染，空列名 / 已停用列不渲染） */
    columns?: FillColumn[];
    /** 形态：view 压制其余开关，只渲染只读 */
    mode?: FillGridMode;
    /** 单元格可录入 */
    editable?: boolean;
    /** 结构可编辑（列配置 / 增删列），设计态专用 */
    structureEditable?: boolean;
    /** 新建时的空业务行数 */
    defaultRows?: number;
  }>(),
  { columns: () => [], mode: 'edit', editable: true, structureEditable: false, defaultRows: DEFAULT_DATA_ROWS },
);

// ===================== 形态推导 =====================
const modeState = ref<FillGridMode>(props.mode);
const editableState = ref(props.editable);
const structureEditableState = ref(props.structureEditable);
/** 已发布表单锁定列类型与物理字段名（P2 接入列抽屉后生效） */
const lockColumnType = ref(false);

const canEditCell = computed(() => modeState.value === 'edit' && editableState.value);
const canEditStructure = computed(() => modeState.value === 'edit' && structureEditableState.value);
const canOperateRows = computed(() => canEditCell.value);

watch(
  () => props.mode,
  (v) => {
    modeState.value = v;
  },
);
watch(
  () => props.editable,
  (v) => {
    editableState.value = v;
  },
);
watch(
  () => props.structureEditable,
  (v) => {
    structureEditableState.value = v;
  },
);

const setMode = (mode: FillGridMode) => {
  modeState.value = mode;
};

const setPermissions = (permissions: FillPermissions) => {
  if (permissions.editable !== undefined) editableState.value = permissions.editable;
  if (permissions.structureEditable !== undefined) structureEditableState.value = permissions.structureEditable;
  if (permissions.lockColumnType !== undefined) lockColumnType.value = permissions.lockColumnType;
};

// ===================== 网格底座 =====================
const rootRef = ref<HTMLElement>();
const containerRef = ref<HTMLElement>();
const sheetApi = useFillSheet();
const defs = ref<ColDef[]>(toColDefs(props.columns));

/** 行标识：Univer 没有行对象，用并列数组维护 rowId ⇄ 数据行下标 */
let rowSeq = 0;
const rowIds = ref<string[]>([]);
const nextRowId = (): string => {
  rowSeq += 1;
  return `bfg_row_${rowSeq}`;
};
const ensureRowIds = (count: number, seed: string[] = []): string[] => {
  const out = new Array<string>(count);
  for (let i = 0; i < count; i += 1) out[i] = seed[i] ?? nextRowId();
  return out;
};

const releaseSelection = () => {
  sheetApi.clearSelection().then((ok) => {
    if (!ok) sheetApi.focusCell(1, 0);
  });
};

/** 重下发"表格外观与约束"：表头 → 列宽 → 显隐 → 列格式 → 数据验证 → 冻结 → 筛选区 */
const applyChrome = () => {
  sheetApi.writeHeader(defs.value);
  sheetApi.applyColumnWidths(defs.value);
  sheetApi.applyColumnVisibility(defs.value);
  sheetApi.applyColumnFormats(defs.value);
  sheetApi.applyDataValidation(defs.value);
  sheetApi.applyFreeze(false);
  sheetApi.ensureFilter();
  releaseSelection();
};

const rowIdentity = {
  ids: rowIds,
  next: nextRowId,
  ensure: (count: number) => {
    if (rowIds.value.length < count) rowIds.value = ensureRowIds(count, rowIds.value);
    else if (rowIds.value.length > count) rowIds.value = rowIds.value.slice(0, count);
  },
};

// ===================== 校验引擎 =====================
/** 数据行下标 → rowId（取不到就补号，保证错误一定能落到稳定标识上） */
const rowIdAt = (dataIndex: number): string => {
  if (rowIds.value.length <= dataIndex) rowIds.value = ensureRowIds(dataIndex + 1, rowIds.value);
  return rowIds.value[dataIndex];
};
const rowIdIndex = computed(() => {
  const map = new Map<string, number>();
  rowIds.value.forEach((id, i) => map.set(id, i));
  return map;
});
const dataIndexOf = (rowId: string): number => rowIdIndex.value.get(rowId) ?? -1;

const rules = useFillRules({ sheetApi, defs, rowIdAt, dataIndexOf });

/**
 * 下拉列：Univer 原生数据验证只能存列表里的文本，网格内保留名称以便展示；
 * 进出组件时统一做「名称 ⇄ 编码」映射，宿主拿到的一直是编码。
 */
const toPublicRow = (rec: EntryRecord, rowId: string): FillRow => {
  const row = { ...rec, rowId } as FillRow;
  defs.value.forEach((d) => {
    if (!isOptionType(d.type)) return;
    const value = row[d.field];
    if (value === undefined || value === null || value === '') return;
    row[d.field] = optionCodeOfName(d, value) ?? value;
  });
  return row;
};
const toSheetRecord = (row: FillRow): EntryRecord => {
  const record: EntryRecord = { ...row };
  delete record.rowId;
  defs.value.forEach((d) => {
    if (!isOptionType(d.type)) return;
    const value = record[d.field];
    if (value === undefined || value === null || value === '') return;
    record[d.field] = optionNameOfCode(d, value) ?? value;
  });
  return record;
};

/** 宿主取数：草稿取全量，提交只取有效行；每行携带稳定 rowId，下拉列输出编码 */
const getData = (options: FillGetDataOptions = {}): FillRow[] => {
  const records = sheetApi.readRecords(defs.value);
  if (rowIds.value.length < records.length) rowIds.value = ensureRowIds(records.length, rowIds.value);
  const rows = records.map((rec, i) => toPublicRow(rec, rowIds.value[i]));
  return options.validOnly ? rows.filter((r) => !recordIsEmpty(defs.value, r)) : rows;
};

// ===================== 底部汇总（组件自带，宿主不再维护状态栏） =====================
const summaryRows = ref(sheetApi.dataRowCount());
const summaryErrors = ref(0);
const syncSummaryRows = () => {
  summaryRows.value = sheetApi.dataRowCount();
};
const selection = computed(() => sheetApi.selection.value);
const activeCell = computed(() => selection.value?.a1 ?? '-');
const selectionCellCount = computed(() => (selection.value ? selection.value.rows * selection.value.cols : 0));

/** 选区数值统计：只统计可转成有限数字的格子，口径与旧状态栏一致 */
const selectionStats = computed(() => {
  const sel = selection.value;
  if (!sel) return null;
  const nums = sel.values.flat().reduce<number[]>((acc, v) => {
    if (v === null || v === undefined || v === '') return acc;
    const n = Number(v);
    if (Number.isFinite(n)) acc.push(n);
    return acc;
  }, []);
  if (!nums.length) return { count: 0, sum: '-', avg: '-', max: '-', min: '-' };
  const sum = nums.reduce((a, b) => a + b, 0);
  const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2));
  return { count: nums.length, sum: fmt(sum), avg: fmt(sum / nums.length), max: fmt(Math.max(...nums)), min: fmt(Math.min(...nums)) };
});

const emitRowsChange = () => emit('change', getData());
const emitValidationChange = (errors: FillError[]) => {
  summaryErrors.value = errors.length;
  emit('validation-change', errors);
};

/** 实时标红基线：与上一次逐行签名比对，只重算变化行（>3000 行整段关闭） */
let liveSignatures: string[] = [];
const resetLiveBaseline = () => {
  if (!sheetApi.ready.value) {
    liveSignatures = [];
    return;
  }
  liveSignatures = sheetApi.readRecords(defs.value).map((r) => recordSignature(defs.value, r));
};

const runLiveValidation = () => {
  if (!canEditCell.value) return;
  if (sheetApi.dataRowCount() > LIVE_VALIDATE_LIMIT) return;
  const records = sheetApi.readRecords(defs.value);
  const sigs = records.map((r) => recordSignature(defs.value, r));
  const changed: number[] = [];
  const known = Math.min(sigs.length, liveSignatures.length);
  for (let i = 0; i < known; i += 1) {
    if (sigs[i] !== liveSignatures[i]) changed.push(i);
  }
  for (let i = known; i < sigs.length; i += 1) changed.push(i);
  liveSignatures = sigs;
  if (!changed.length) return;
  rowIdentity.ensure(sigs.length);
  rules.revalidateRows(changed);
  emitRowsChange();
  emitValidationChange(rules.getErrors());
};

const ops = useFillOps({
  sheetApi,
  defs,
  rowIds: rowIdentity,
  rebuild: () => {
    rowIdentity.ensure(sheetApi.dataRowCount());
    applyChrome();
    rules.clearErrors();
    resetLiveBaseline();
  },
  isTypeLocked: () => lockColumnType.value,
});

const paste = useFillPaste({
  sheetApi,
  defs,
  canEdit: () => canEditCell.value,
  onReject: (payload) => emit('paste-rejected', payload),
});

const seedRecords = (records: EntryRecord[]) => {
  sheetApi.writeRecords(defs.value, records);
  applyChrome();
  rowIds.value = ensureRowIds(records.length);
  resetLiveBaseline();
  syncSummaryRows();
  // 程序化装载也算数据变化：宿主据此拿到行数 / 内容，不用猜初始化时机
  emitRowsChange();
};

const seedEmptyRows = () => {
  seedRecords(Array.from({ length: Math.max(0, props.defaultRows) }, () => makeEmptyRecord(defs.value)));
};

// ===================== 列 / 数据 API =====================
const getColumns = (): FillColumn[] => toFillColumns(defs.value);

const syncColumns = (columns: FillColumn[]) => {
  const previous = sheetApi.ready.value ? sheetApi.readRecords(defs.value) : [];
  defs.value = toColDefs(columns);
  if (!sheetApi.ready.value) return;
  sheetApi.writeRecords(defs.value, previous);
  applyChrome();
  rules.clearErrors();
  resetLiveBaseline();
  syncSummaryRows();
};

const setColumns = (columns: FillColumn[]) => syncColumns(columns);

const setData = (rows: FillRow[]) => {
  const records: EntryRecord[] = rows.map(toSheetRecord);
  sheetApi.writeRecords(defs.value, records);
  rowIds.value = ensureRowIds(records.length, rows.map((r) => r.rowId));
  applyChrome();
  rules.clearErrors();
  resetLiveBaseline();
  syncSummaryRows();
  emitRowsChange();
};

const reset = () => seedEmptyRows();

const focusCell = (row: number, col: number) => sheetApi.focusCell(row, col);

const getSelection = (): FillSelection | null => sheetApi.selection.value;

// ===================== 校验 API（统一派发 validation-change） =====================
const validateRows = (): FillValidationResult => {
  const result = rules.validateRows();
  emitValidationChange(result.errors);
  return result;
};
const setErrors = (list: FillError[]) => {
  rules.setErrors(list);
  emitValidationChange(rules.getErrors());
};
const clearErrors = () => {
  rules.clearErrors();
  emitValidationChange([]);
};

// ===================== 事件与实时校验接线 =====================
// 任何命令执行后 revision 推进：先归一百分比文本，再做行级增量校验（>3000 行自动跳过）
watch(
  () => sheetApi.revision.value,
  () => {
    syncSummaryRows();
    sheetApi.normalizePercentCells(defs.value);
    runLiveValidation();
  },
);
watch(
  () => sheetApi.selection.value,
  (selection) => emit('selection-change', selection),
);

// ===================== 列配置抽屉与结构操作 =====================
const drawerVisible = ref(false);
const drawerMode = ref<'add' | 'edit'>('add');
const drawerColumn = ref<ColDef | null>(null);
const drawerNextField = ref('');
/** 表头右键「在左/右侧插入列」的目标下标：非 null 时确认后插到该位置，否则追加到末尾 */
const drawerInsertAt = ref<number | null>(null);
const drawerError = ref('');

const openColumnConfig = (colIndex: number) => {
  const col = defs.value[colIndex];
  if (!col || !canEditStructure.value) return;
  drawerInsertAt.value = null;
  drawerColumn.value = col;
  drawerNextField.value = '';
  drawerError.value = '';
  drawerMode.value = 'edit';
  drawerVisible.value = true;
};

const openAddColumn = (insertAt: number | null = null) => {
  if (!canEditStructure.value) return;
  drawerInsertAt.value = insertAt;
  drawerColumn.value = null;
  drawerNextField.value = ops.nextColumnField();
  drawerError.value = '';
  drawerMode.value = 'add';
  drawerVisible.value = true;
};

const onDrawerSubmit = ({ originalField, input }: { originalField: string | null; input: ColumnInput }) => {
  drawerError.value = '';
  let result;
  if (originalField) {
    result = ops.updateColumn(originalField, {
      field: input.field,
      label: input.label,
      type: input.type,
      dataFormat: input.dataFormat,
      required: input.required,
      visible: input.visible,
      options: input.options,
      dateFormat: input.dateFormat,
      defaultValue: input.defaultValue,
    });
  } else if (drawerInsertAt.value != null) {
    result = ops.insertColumnAt(drawerInsertAt.value, input);
  } else {
    result = ops.addColumn(input);
  }
  if (!result.ok) {
    drawerError.value = result.message ?? '保存失败';
    return;
  }
  drawerVisible.value = false;
  emit('columns-change', getColumns());
};

/** 表头点击 / 右键插入列 / 右键删除列：统一走业务链路（同步 defs），设计态才响应 */
const registerColumnInteractions = () => {
  sheetApi.onCellClick(({ row, column }) => {
    if (row !== HEADER_ROW) return;
    openColumnConfig(column);
  });
  sheetApi.onInsertColumnRequest(({ index }) => {
    openAddColumn(index);
  });
  sheetApi.onDeleteColumnRequest(({ start, count }) => {
    if (!canEditStructure.value) return;
    const fields = defs.value.slice(start, start + count).map((d) => d.field);
    fields.forEach((field) => ops.removeColumn(field));
    emit('columns-change', getColumns());
  });
  /*
   * 右键插入 / 删除行：原生命令照常执行，这里只负责
   *   1. 非填报态（设计态 / 查看态）直接拦截；
   *   2. 按插入位置 / 删除范围同步 rowId ⇄ 行号映射，保证错误回填定位不漂移。
   */
  sheetApi.onInsertRowRequest(({ startRow, count, direction }) => {
    if (!canOperateRows.value) return true;
    // direction=0 表示向上插入（插到 startRow 之前），1 表示向下
    const at = direction === 0 ? Math.max(0, startRow - HEADER_ROW - 1) : Math.max(0, startRow - HEADER_ROW);
    const ids = rowIds.value.slice();
    const fresh = Array.from({ length: count }, () => nextRowId());
    ids.splice(Math.min(at, ids.length), 0, ...fresh);
    rowIds.value = ids;
    return false;
  });
  sheetApi.onDeleteRowRequest(({ startRow, count }) => {
    if (!canOperateRows.value) return true;
    const at = Math.max(0, startRow - HEADER_ROW - 1);
    const ids = rowIds.value.slice();
    ids.splice(at, count);
    rowIds.value = ids;
    return false;
  });
};

// ===================== 项目 / 项目分区选择器 =====================
/** 内置选择器状态：双击项目/分区列打开，确定后直接写回单元格（v 存名称，custom 存完整对象） */
const pickerVisible = ref(false);
const pickerType = ref<PickerType>('project');
const pickerCurrent = ref<PickerValue | null>(null);
const pickerCell = ref<{ row: number; col: number } | null>(null);

const openPicker = (row: number, col: number, type: PickerType) => {
  pickerCell.value = { row, col };
  pickerType.value = type;
  pickerCurrent.value = sheetApi.getPickerValue(row, col, type);
  pickerVisible.value = true;
};

const onPickerConfirm = (value: PickerValue | null) => {
  const pos = pickerCell.value;
  pickerCell.value = null;
  if (!pos) return;
  sheetApi.setPickerCell(pos.row, pos.col, pickerType.value, value);
  // 写值会推进 revision，实时校验（含标红）由 revision 监听统一触发
};

/** 双击业务行单元格：上报坐标与列定义；项目/分区列由内置选择器接管 */
const onCanvasDblClick = () => {
  const origin = sheetApi.selectionOrigin();
  if (!origin || origin.row <= HEADER_ROW) return;
  const def = defs.value[origin.col];
  if (!def) return;
  emit('cell-dblclick', { row: origin.row, col: origin.col, column: toFillColumn(def) });
  if (canEditCell.value && isPickerType(def.type)) openPicker(origin.row, origin.col, def.type);
};

watch(
  () => canEditStructure.value,
  (editable) => {
    if (!editable) drawerVisible.value = false;
  },
);

// ===================== 输入守卫（查看态 + 项目/分区列） =====================
/*
 * Univer OSS 1.3 没有工作表级只读权限 API（无 setSheetEditPermission / protection），
 * 只能在容器捕获层拦下"会改数据或弹菜单"的输入。两种场景共用一套监听，handler 内按当前格判断：
 *   1. 查看态：拦 dblclick / cut / paste / contextmenu / 可打印键与删除键，选区与滚动仍可用；
 *   2. 填报态的项目/分区列：只拦键盘改字与 cut（单格粘贴由 use-fill-paste 拦截），
 *      dblclick 与右键必须放行——前者打开选择器，后者要能插入/删除行。
 * 监听在挂载时一次性装上、卸载时移除，避免形态切换时反复装卸。
 */
const READONLY_BLOCKED_KEYS = new Set(['Delete', 'Backspace', 'Enter', 'F2']);
let guardedEl: HTMLElement | null = null;

const blockEvent = (e: Event) => {
  e.preventDefault();
  e.stopPropagation();
};

/** 当前活动格是否为项目/项目分区列（这两类只能由选择器写入） */
const activeCellIsPicker = (): boolean => {
  const origin = sheetApi.selectionOrigin();
  if (!origin) return false;
  const def = defs.value[origin.col];
  return !!def && isPickerType(def.type);
};

const onCanvasKeydown = (e: KeyboardEvent) => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (canEditCell.value && !activeCellIsPicker()) return;
  if (e.key.length === 1 || READONLY_BLOCKED_KEYS.has(e.key)) blockEvent(e);
};
const onCanvasCut = (e: Event) => {
  if (!canEditCell.value || activeCellIsPicker()) blockEvent(e);
};
const onReadOnlyDblClick = (e: Event) => {
  if (!canEditCell.value) blockEvent(e);
};
const onReadOnlyPaste = (e: Event) => {
  if (!canEditCell.value) blockEvent(e);
};
const onReadOnlyContextMenu = (e: Event) => {
  if (!canEditCell.value) blockEvent(e);
};

const attachInputGuards = () => {
  const el = containerRef.value;
  if (!el || guardedEl) return;
  el.addEventListener('keydown', onCanvasKeydown, true);
  el.addEventListener('cut', onCanvasCut, true);
  el.addEventListener('dblclick', onReadOnlyDblClick, true);
  el.addEventListener('paste', onReadOnlyPaste, true);
  el.addEventListener('contextmenu', onReadOnlyContextMenu, true);
  guardedEl = el;
};
const detachInputGuards = () => {
  if (!guardedEl) return;
  guardedEl.removeEventListener('keydown', onCanvasKeydown, true);
  guardedEl.removeEventListener('cut', onCanvasCut, true);
  guardedEl.removeEventListener('dblclick', onReadOnlyDblClick, true);
  guardedEl.removeEventListener('paste', onReadOnlyPaste, true);
  guardedEl.removeEventListener('contextmenu', onReadOnlyContextMenu, true);
  guardedEl = null;
};

// ===================== 主题 =====================
/** 站点 dark 类变化 → Univer 切换自身主题（Univer 不读 html.dark） */
const isDarkTheme = () => document.documentElement.classList.contains('dark');
const syncTheme = () => sheetApi.setDark(isDarkTheme());

let themeObserver: MutationObserver | null = null;

// ===================== 生命周期 =====================
const destroy = () => {
  detachInputGuards();
  paste.detach();
  containerRef.value?.removeEventListener('dblclick', onCanvasDblClick);
  themeObserver?.disconnect();
  themeObserver = null;
  if (sheetApi.ready.value) sheetApi.destroy();
  document.documentElement.classList.remove('univer-normal-rem');
};

onMounted(async () => {
  await nextTick();
  if (!containerRef.value) return;
  // 本应用 :root 字号被大屏方案放大，会把 Univer 的 rem 尺寸一起放大；挂载期间恢复 16px，卸载移除
  document.documentElement.classList.add('univer-normal-rem');
  sheetApi.init(containerRef.value);
  registerColumnInteractions();
  paste.attach(containerRef.value);
  containerRef.value.addEventListener('dblclick', onCanvasDblClick);
  syncTheme();
  themeObserver = new MutationObserver(syncTheme);
  themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
  seedEmptyRows();
  attachInputGuards();
});

onBeforeUnmount(() => {
  destroy();
});

// 列定义由宿主驱动：整批替换时重写表头与数据
watch(
  () => props.columns,
  (columns) => syncColumns(columns),
  { deep: true },
);

defineExpose({
  getColumns,
  getData,
  setColumns,
  setData,
  validateRows,
  validateColumns: ops.validateColumns,
  setErrors,
  clearErrors,
  getErrors: rules.getErrors,
  setMode,
  setPermissions,
  focusCell,
  getSelection,
  reset,
  destroy,
});
</script>

<style lang="less">
/* Univer 浮层（右键菜单 / 单元格下拉 / 筛选面板）由 React + Tailwind 原子类渲染，createPortal 到 body，
   实际挂在 <section class="univer-popup"> / <section class="univer-pointer-events-auto"> 下，
   scoped 样式够不到，故本块不 scoped。
   ⚠️ 根字号：本应用 :root 字号被大屏方案放大到 ~78px，会把 Univer 的 rem 尺寸放大 ~4.88 倍；
      进入组件时给 html 加 univer-normal-rem 恢复 16px，卸载时移除。 */
html.univer-normal-rem {
  font-size: 16px;
}

.univer-popup {
  font-size: 12.5px;
  line-height: 18px;
}

.univer-popup .univer-text-xs,
.univer-popup .univer-text-sm,
.univer-popup .univer-text-base,
.univer-popup .univer-text-lg,
.univer-popup .univer-text-2xl {
  font-size: 12.5px !important;
  line-height: 18px !important;
}

/* 菜单项高度 min-h-8(32px) → 24px；顶部图标行按钮 size-8/7 → 24/22px */
.univer-popup .univer-min-h-8 {
  min-height: 24px !important;
}
.univer-popup .univer-size-8 {
  width: 24px !important;
  height: 24px !important;
}
.univer-popup .univer-size-7 {
  width: 22px !important;
  height: 22px !important;
}
/* 面板宽度 min-w-52(208px) → 184px；项水平内边距 px-2(8px) → 6px；分组 py-1(4px) → 2px */
.univer-popup .univer-min-w-52 {
  min-width: 184px !important;
}
.univer-popup .univer-px-2 {
  padding-left: 6px !important;
  padding-right: 6px !important;
}
.univer-popup .univer-py-1 {
  padding-top: 2px !important;
  padding-bottom: 2px !important;
}

/* 兜底：popup 内所有文本统一收口（覆盖任何 Tailwind 工具类 / CSS-module 固定字号） */
.univer-popup * {
  font-size: 12.5px !important;
  line-height: 18px !important;
}

/* ===== 下拉候选面板（数据验证下拉）=====
   它**不是** .univer-popup，而是 teleport 到 body 的另一个 portal：
   <section class="univer-pointer-events-auto univer-fixed univer-z-[1020]">
   统一成「28px 高菜单行 + 12.5px 字」，与左侧工具栏同密度；
   选择器一律带 section.univer-pointer-events-auto 前缀，避免误伤主画布上的其它浮层。 */
section.univer-pointer-events-auto {
  font-size: 12.5px;
  line-height: 20px;
}
section.univer-pointer-events-auto .univer-max-h-52 {
  max-height: 264px !important;
}
section.univer-pointer-events-auto .univer-gap-1 {
  gap: 0 !important;
}
section.univer-pointer-events-auto .univer-px-2 {
  padding-left: 4px !important;
  padding-right: 4px !important;
}
section.univer-pointer-events-auto .univer-cursor-pointer {
  min-height: 28px !important;
  padding: 4px 8px !important;
  border-radius: 6px !important;
}
section.univer-pointer-events-auto .univer-cursor-pointer .univer-rounded-full {
  height: auto !important;
  padding: 0 !important;
  border-radius: 0 !important;
  background: transparent !important;
}
section.univer-pointer-events-auto .univer-text-xs {
  font-size: 12.5px !important;
  line-height: 20px !important;
}
/* 暗色主题下候选值仍是深色字，落在深色面板上几乎看不见；勾选 svg 单独还给品牌蓝 */
html.dark section.univer-pointer-events-auto .univer-cursor-pointer,
html.dark section.univer-pointer-events-auto .univer-cursor-pointer * {
  color: #e8eaee !important;
}
html.dark section.univer-pointer-events-auto .univer-cursor-pointer svg {
  color: #4c8dfd !important;
}
html.dark section.univer-pointer-events-auto input::placeholder {
  color: #9aa0aa !important;
}
</style>

<style lang="less" scoped>
.bfg-root {
  width: 100%;
  height: 100%;
  min-height: 0;
  display: flex;
  flex-direction: column;
}

/* 画布挂载点：必须有确定尺寸（父级 flex 撑满 + min-height 兜底），否则初始化时拿到 0 尺寸 */
.bfg-canvas {
  flex: 1;
  width: 100%;
  height: 100%;
  min-height: 0;
}

/* 汇总栏：复用全局 .bi-statusbar 骨架，但在面板内贴底，不再留外侧间距 */
.bfg-summary {
  flex: 0 0 auto;
  margin-top: 0;
  padding: 4px 10px;
  border-width: 1px 0 0;
  border-radius: 0;
}
</style>
