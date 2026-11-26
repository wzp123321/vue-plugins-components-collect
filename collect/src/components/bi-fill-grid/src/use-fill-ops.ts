// BI 填报表格（bi-fill-grid）—— 行列 / 列结构操作
// ============================================================================
// 从页面侧 useEntryOps 抽取后只保留组件需要的能力：
//   行：追加 / 上方插入 / 下方插入 / 删除选中行；
//   列：新增 / 指定位置插入 / 改列定义 / 删除列；
// 去掉模板、批量填充、数据质量清理、提交与本地提示（提示交给宿主）。
// 所有方法返回 OpResult，组件据此派发事件或回传原因，不弹全局消息。
// ============================================================================
import type { Ref } from 'vue';
import {
  HEADER_ROW,
  SHEET_COLUMN_COUNT,
  emptyValueFor,
  isBlank,
  isOptionType,
  isPickerType,
  makeEmptyRecord,
  optionNames,
  recordValueOf,
  removeRecordValue,
  setRecordValue,
  typeLabel,
  type ColDef,
  type ColRule,
  type ColType,
  type CrossRule,
  type EntryRecord,
} from './schema';
import { PICKER_META } from './project-data';
import type { FillSheet } from './use-fill-sheet';
import type { FillError, FillNumberFormat, FillOption, FillValidationResult } from '../types';

/** 业务列上限（与网格物理列数一致；禁止静默截断） */
export const MAX_FILL_COLUMNS = SHEET_COLUMN_COUNT;

/** 物理字段名约定：字母 / 下划线开头，只含字母数字下划线 */
const FIELD_NAME_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/;
/** 新增列的默认宽度 */
const NEW_COL_WIDTH = 120;

/** 结构操作结果：组件不弹提示，由调用方（组件 / 宿主）决定如何呈现 */
export interface OpResult {
  ok: boolean;
  message?: string;
}

/** 行标识通道：Univer 没有行对象，插入/删除行时由本层同步维护 rowId ⇄ 行号 */
export interface FillRowIdentity {
  ids: Ref<string[]>;
  next: () => string;
  ensure: (count: number) => void;
}

/** 列配置草稿（列抽屉回传） */
export interface ColumnInput {
  field?: string;
  label: string;
  type: ColType;
  dataFormat?: FillNumberFormat;
  required?: boolean;
  visible?: boolean;
  options?: FillOption[];
  rules?: ColRule;
  cross?: CrossRule[];
  dateFormat?: string;
  /** 默认值（仅作列配置记录，新增行不预填） */
  defaultValue?: unknown;
}

export interface FillOpsOptions {
  sheetApi: FillSheet;
  defs: Ref<ColDef[]>;
  rowIds: FillRowIdentity;
  /** 结构性变更后重下发（表头 / 列宽 / 验证 / 冻结 / 筛选） */
  rebuild: () => void;
  /** 已发布表单锁定列类型与物理字段名 */
  isTypeLocked: () => boolean;
}

/** dataFormat → 内部列类型 + 规则（number + percent 走内部 percent，integer 落到 rules.integer） */
const buildColDef = (input: ColumnInput, field: string): ColDef => {
  const type = (input.type === 'number' && input.dataFormat === 'percent' ? 'percent' : input.type) as ColType;
  const rules =
    input.type === 'number' && input.dataFormat === 'integer' ? { ...(input.rules ?? {}), integer: true } : input.rules;
  return {
    field,
    label: input.label.trim(),
    type,
    options: isOptionType(type) ? input.options : undefined,
    required: input.required ?? false,
    visible: input.visible !== false,
    width: NEW_COL_WIDTH,
    rules,
    cross: input.cross,
    dateFormat: type === 'date' ? input.dateFormat : undefined,
    defaultValue: input.defaultValue,
  };
};

export const useFillOps = (options: FillOpsOptions) => {
  const { sheetApi, defs, rowIds, rebuild } = options;
  let colSeq = defs.value.length;

  // ===================== 行操作 =====================
  const appendRows = (count = 1): OpResult => {
    const n = Math.max(1, Math.floor(count));
    const records = sheetApi.readRecords(defs.value);
    for (let i = 0; i < n; i += 1) records.push(makeEmptyRecord(defs.value));
    sheetApi.writeRecords(defs.value, records);
    for (let i = 0; i < n; i += 1) rowIds.ids.value.push(rowIds.next());
    rebuild();
    return { ok: true, message: `已新增 ${n} 行` };
  };

  /** 在活动行上方插入 N 行；无活动格时追加到末尾 */
  const insertRowsAbove = (count = 1): OpResult => {
    const n = Math.max(1, Math.floor(count));
    const origin = sheetApi.selectionOrigin();
    const records = sheetApi.readRecords(defs.value);
    const at = origin ? Math.max(0, origin.row - HEADER_ROW - 1) : records.length;
    const insertAt = Math.min(at, records.length);
    const blanks = Array.from({ length: n }, () => makeEmptyRecord(defs.value));
    records.splice(insertAt, 0, ...blanks);
    sheetApi.writeRecords(defs.value, records);
    rowIds.ids.value.splice(insertAt, 0, ...blanks.map(() => rowIds.next()));
    rebuild();
    return { ok: true, message: `已插入 ${n} 行` };
  };

  /** 在活动行下方插入 N 行；无活动格时追加到末尾 */
  const insertRowsBelow = (count = 1): OpResult => {
    const n = Math.max(1, Math.floor(count));
    const origin = sheetApi.selectionOrigin();
    const records = sheetApi.readRecords(defs.value);
    const at = origin ? Math.max(0, origin.row - HEADER_ROW) : records.length;
    const insertAt = Math.min(at, records.length);
    const blanks = Array.from({ length: n }, () => makeEmptyRecord(defs.value));
    records.splice(insertAt, 0, ...blanks);
    sheetApi.writeRecords(defs.value, records);
    rowIds.ids.value.splice(insertAt, 0, ...blanks.map(() => rowIds.next()));
    rebuild();
    return { ok: true, message: `已插入 ${n} 行` };
  };

  /** 删除选区覆盖的数据行（表头行永远不动） */
  const deleteSelectedRows = (): OpResult => {
    const origin = sheetApi.selectionOrigin();
    if (!origin) return { ok: false, message: '请先框选要删除的行' };
    const firstData = HEADER_ROW + 1;
    const start = Math.max(origin.row, firstData);
    const end = Math.min(origin.row + origin.rows - 1, sheetApi.lastRow());
    if (end < start) return { ok: false, message: '选区内没有可删除的数据行' };
    const count = end - start + 1;
    const records = sheetApi.readRecords(defs.value);
    records.splice(start - firstData, count);
    sheetApi.writeRecords(defs.value, records);
    rowIds.ids.value.splice(start - firstData, count);
    rebuild();
    return { ok: true, message: `已删除 ${count} 行` };
  };

  // ===================== 列操作 =====================
  /** 项目 / 项目分区列只能各有一列（扁平行里分别占三个固定业务字段，多一列会互相覆盖） */
  const pickerTaken = (type: ColType, exceptField?: string): ColDef | undefined =>
    isPickerType(type) ? defs.value.find((d) => d.type === type && d.field !== exceptField) : undefined;

  /** 项目类列的物理字段名固定（新增 / 插入列时同样不允许被 col_N 覆盖） */
  const pickerFixedField = (type: ColType): string => (isPickerType(type) ? PICKER_META[type].idKey : '');

  /** 下一个可用的物理字段名（新增抽屉预填用；只读不占号） */
  const nextColumnField = (): string => `col_${colSeq + 1}`;

  /** 落定物理字段名：填了就用（格式 + 唯一校验），留空按 col_N 递增生成 */
  const resolveField = (preferred?: string): { ok: true; field: string } | { ok: false; message: string } => {
    const name = (preferred ?? '').trim();
    if (name) {
      if (!FIELD_NAME_PATTERN.test(name)) {
        return { ok: false, message: '物理字段名需以字母或下划线开头，只能包含字母、数字、下划线' };
      }
      if (defs.value.some((d) => d.field === name)) {
        return { ok: false, message: `物理字段名「${name}」已存在` };
      }
      const m = /^col_(\d+)$/.exec(name);
      if (m) colSeq = Math.max(colSeq, Number(m[1]));
      return { ok: true, field: name };
    }
    let candidate = `col_${colSeq + 1}`;
    const taken = new Set(defs.value.map((d) => d.field));
    while (taken.has(candidate)) {
      colSeq += 1;
      candidate = `col_${colSeq + 1}`;
    }
    colSeq += 1;
    return { ok: true, field: candidate };
  };

  /** 列数上限校验：达到上限后禁止再加列 */
  const canAddColumn = (): OpResult =>
    defs.value.length >= MAX_FILL_COLUMNS
      ? { ok: false, message: `列数已达上限 ${MAX_FILL_COLUMNS}，无法继续新增` }
      : { ok: true };

  /** 新增列：插到末尾，回填空值 */
  const addColumn = (input: ColumnInput): OpResult => {
    const label = input.label.trim();
    if (!label) return { ok: false, message: '请输入列名' };
    const limit = canAddColumn();
    if (!limit.ok) return limit;
    if (pickerTaken(input.type)) {
      return { ok: false, message: `已存在${typeLabel[input.type]}列，不能重复添加` };
    }
    const fixed = pickerFixedField(input.type);
    const field: { ok: true; field: string } | { ok: false; message: string } = fixed
      ? { ok: true, field: fixed }
      : resolveField(input.field);
    if (!field.ok) return { ok: false, message: field.message };
    const records = sheetApi.readRecords(defs.value);
    defs.value = [...defs.value, buildColDef({ ...input, label }, field.field)];
    sheetApi.writeRecords(defs.value, records);
    rebuild();
    return { ok: true, message: `已新增列「${label}」` };
  };

  /** 在指定下标插入列（表头右键「在左 / 右侧插入列」走这里） */
  const insertColumnAt = (index: number, input: ColumnInput): OpResult => {
    const label = input.label.trim();
    if (!label) return { ok: false, message: '请输入列名' };
    const limit = canAddColumn();
    if (!limit.ok) return limit;
    if (pickerTaken(input.type)) {
      return { ok: false, message: `已存在${typeLabel[input.type]}列，不能重复添加` };
    }
    const fixed = pickerFixedField(input.type);
    const field: { ok: true; field: string } | { ok: false; message: string } = fixed
      ? { ok: true, field: fixed }
      : resolveField(input.field);
    if (!field.ok) return { ok: false, message: field.message };
    // 必须先按旧 defs 读出数据：readRecords 按列下标取格，defs 一插列下标映射就失效
    const records = sheetApi.readRecords(defs.value);
    const at = Math.max(0, Math.min(index, defs.value.length));
    const next = defs.value.slice();
    next.splice(at, 0, buildColDef({ ...input, label }, field.field));
    defs.value = next;
    sheetApi.writeRecords(defs.value, records);
    rebuild();
    return { ok: true, message: `已新增列「${label}」` };
  };

  /** 改列定义（名称 / 类型 / 必填 / 选项 / 可见性 / 物理字段名 / 默认值）；宽度沿用原值 */
  const updateColumn = (field: string, patch: Partial<ColDef> & { dataFormat?: FillNumberFormat }): OpResult => {
    const prev = defs.value.find((d) => d.field === field);
    if (!prev) return { ok: false, message: '列不存在' };
    const wanted = patch.field?.trim() ?? '';
    const renaming = !!wanted && wanted !== field;
    // 项目 / 项目分区列的物理字段名与列类型由数据契约固定（行结构恒为固定三字段），任何状态下都不许改
    if (isPickerType(prev.type) && ((patch.type && patch.type !== prev.type) || renaming)) {
      return { ok: false, message: `${typeLabel[prev.type]}列的物理字段名与列类型固定，不可修改` };
    }
    if (options.isTypeLocked() && ((patch.type && patch.type !== prev.type) || renaming)) {
      return { ok: false, message: '表单已发布，列类型与物理字段名不可修改' };
    }
    // dataFormat 落到内部类型 / 规则上（不直接写进 ColDef）
    const dataFormat = patch.dataFormat;
    const nextPatch: Partial<ColDef> = { ...patch };
    delete (nextPatch as { dataFormat?: FillNumberFormat }).dataFormat;
    if (dataFormat && prev.type !== 'percent') {
      if (dataFormat === 'percent') {
        nextPatch.type = 'percent';
        nextPatch.rules = { ...(patch.rules ?? prev.rules ?? {}) };
      } else if (dataFormat === 'integer') {
        nextPatch.type = 'number';
        nextPatch.rules = { ...(patch.rules ?? prev.rules ?? {}), integer: true };
      } else {
        nextPatch.type = 'number';
        const rules = { ...(patch.rules ?? prev.rules ?? {}) };
        delete rules.integer;
        nextPatch.rules = rules;
      }
    }
    if (nextPatch.type && pickerTaken(nextPatch.type, field)) {
      return { ok: false, message: `已存在${typeLabel[nextPatch.type]}列，不能重复设置` };
    }
    if (renaming) {
      if (!FIELD_NAME_PATTERN.test(wanted)) {
        return { ok: false, message: '物理字段名需以字母或下划线开头，只能包含字母、数字、下划线' };
      }
      if (defs.value.some((d) => d.field === wanted)) {
        return { ok: false, message: `物理字段名「${wanted}」已存在` };
      }
    }
    const nextDef: ColDef = { ...prev, ...nextPatch, field: renaming ? wanted : field };
    // 改字段名必须先按旧结构读一遍，改完 defs 再迁移，否则这一列的值会读丢
    const oldRecords = renaming ? sheetApi.readRecords(defs.value) : null;
    defs.value = defs.value.map((d) => (d.field === field ? nextDef : d));
    const records = sheetApi.readRecords(defs.value);
    if (oldRecords) {
      records.forEach((r, i) => {
        const old = oldRecords[i];
        if (old) setRecordValue(r, nextDef, recordValueOf(prev, old));
      });
    }
    // 下拉选项被删掉后，已填值不能留「已不存在的选项」；只在选项集合真的变了才清理
    const optionsChanged = JSON.stringify(prev.options ?? []) !== JSON.stringify(nextDef.options ?? []);
    if (optionsChanged && isOptionType(nextDef.type)) {
      const allowed = new Set(optionNames(nextDef));
      records.forEach((r) => {
        const v = recordValueOf(nextDef, r);
        if (isBlank(v)) return;
        if (!allowed.has(String(v))) setRecordValue(r, nextDef, emptyValueFor(nextDef));
      });
    }
    sheetApi.writeRecords(defs.value, records);
    rebuild();
    return { ok: true };
  };

  /** 删除列：先按旧结构迁出剩余数据，再删网格列与列定义 */
  const removeColumn = (field: string): OpResult => {
    const idx = defs.value.findIndex((d) => d.field === field);
    if (idx < 0) return { ok: false, message: '列不存在' };
    const removed = defs.value[idx];
    const ws = sheetApi.sheet.value;
    const records = sheetApi.readRecords(defs.value).map((r) => {
      const next: EntryRecord = { ...r };
      removeRecordValue(next, removed);
      return next;
    });
    defs.value = defs.value.filter((d) => d.field !== field);
    ws?.deleteColumn(idx);
    sheetApi.writeRecords(defs.value, records);
    rebuild();
    return { ok: true, message: '已删除该列' };
  };

  const toggleColumnVisible = (field: string): OpResult => {
    const def = defs.value.find((d) => d.field === field);
    if (!def) return { ok: false, message: '列不存在' };
    return updateColumn(field, { visible: !def.visible });
  };

  // ===================== 列校验 =====================
  /** 列结构校验：列数上限、字段名重复、项目 / 分区列重复 */
  const validateColumns = (): FillValidationResult => {
    const errors: FillError[] = [];
    if (defs.value.length > MAX_FILL_COLUMNS) {
      errors.push({
        rowId: '',
        fieldId: '',
        message: `列数 ${defs.value.length} 超出上限 ${MAX_FILL_COLUMNS}`,
      });
    }
    const seen = new Set<string>();
    defs.value.forEach((d) => {
      if (seen.has(d.field)) {
        errors.push({ rowId: '', fieldId: d.field, message: `物理字段名「${d.field}」重复` });
      }
      seen.add(d.field);
    });
    (['project', 'projectZone'] as ColType[]).forEach((type) => {
      const cols = defs.value.filter((d) => d.type === type);
      if (cols.length > 1) {
        errors.push({ rowId: '', fieldId: cols[1].field, message: `${typeLabel[type]}列只能有一列` });
      }
    });
    return { valid: errors.length === 0, errors, firstError: errors[0] ?? null };
  };

  return {
    appendRows,
    insertRowsAbove,
    insertRowsBelow,
    deleteSelectedRows,
    addColumn,
    insertColumnAt,
    nextColumnField,
    updateColumn,
    removeColumn,
    toggleColumnVisible,
    validateColumns,
  };
};

export type FillOps = ReturnType<typeof useFillOps>;
