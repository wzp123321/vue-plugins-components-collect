// BI 填报表格（bi-fill-grid）—— 行列 / 列结构操作
// ============================================================================
// 只保留组件需要的结构操作能力：
//   行：追加 / 上方插入 / 下方插入 / 删除选中行；
//   列：新增 / 指定位置插入 / 改列定义 / 删除列；
// 去掉模板、批量填充、数据质量清理、提交与本地提示（提示交给宿主）。
// 所有方法返回 OpResult，组件据此派发事件或回传原因，不弹全局消息。
// ============================================================================
import type { Ref } from 'vue';
import {
  DATE_FORMATS,
  MAX_OPTION_COUNT,
  OPTION_CODE_PATTERN,
  SHEET_COLUMN_COUNT,
  compactRules,
  emptyValueFor,
  isBlank,
  isDateFormat,
  isOptionType,
  isPickerType,
  optionNames,
  pickerFixedField,
  recordValueOf,
  removeRecordValue,
  resolveDataFormat,
  setRecordValue,
  typeLabel,
  type ColDef,
  type ColRule,
  type ColType,
  type CrossRule,
  type EntryRecord,
} from '../utils/schema';
import type { FillSheet } from './use-fill-sheet';
import type { FillError, FillNumberFormat, FillOption, FillValidationResult } from '../../types';

/** 业务列上限（与网格物理列数一致；禁止静默截断） */
export const MAX_FILL_COLUMNS = SHEET_COLUMN_COUNT;

/** 物理字段名约定：字母 / 下划线开头，只含字母数字下划线 */
const FIELD_NAME_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/;

/** 物理字段名校验（新增 / 改列共用同一份文案） */
const fieldNameError = (name: string, taken: (n: string) => boolean): string => {
  if (!FIELD_NAME_PATTERN.test(name)) return '物理字段名需以字母或下划线开头，只能包含字母、数字、下划线';
  if (taken(name)) return `物理字段名「${name}」已存在`;
  return '';
};

/** 新增列的默认宽度 */
const NEW_COL_WIDTH = 120;

/** 结构操作结果：组件不弹提示，由调用方（组件 / 宿主）决定如何呈现 */
export interface OpResult {
  ok: boolean;
  message?: string;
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
  /** 数值下限（null / undefined 表示不限制；显式传 null 会清掉旧值） */
  min?: number | null;
  /** 数值上限（同上） */
  max?: number | null;
  /** 默认值（仅作列配置记录，新增行不预填） */
  defaultValue?: unknown;
}

export interface FillOpsOptions {
  sheetApi: FillSheet;
  defs: Ref<ColDef[]>;
  /** 结构性变更后重下发（表头 / 列宽 / 验证 / 冻结 / 筛选） */
  rebuild: () => void;
  /** 已发布表单锁定列类型与物理字段名 */
  isTypeLocked: () => boolean;
}

/**
 * 把数值范围并入列规则：null / undefined 表示「不限制」，并显式删除旧值。
 * 范围走独立入参而不是塞进 rules，是为了让「清空范围」有明确的删除语义
 * （对象展开里 undefined 不会删除键，直接覆盖 rules 又会冲掉 unique / pattern 等其它规则）。
 */
const withRange = (rules: ColRule | undefined, min?: number | null, max?: number | null): ColRule | undefined => {
  const next: ColRule = { ...(rules ?? {}) };
  if (min === null || min === undefined) delete next.min;
  else next.min = min;
  if (max === null || max === undefined) delete next.max;
  else next.max = max;
  return compactRules(next);
};

/** dataFormat → 内部列类型 + 规则（number + percent 走内部 percent，integer 落到 rules.integer） */
const buildColDef = (input: ColumnInput, field: string): ColDef => {
  const { type, rules } = resolveDataFormat(input.type, input.dataFormat, withRange(input.rules, input.min, input.max));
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
  const { sheetApi, defs, rebuild } = options;
  let colSeq = defs.value.length;

  // ===================== 列操作 =====================
  /** 项目 / 项目分区列只能各有一列（扁平行里分别占三个固定业务字段，多一列会互相覆盖） */
  const pickerTaken = (type: ColType, exceptField?: string): ColDef | undefined =>
    isPickerType(type) ? defs.value.find((d) => d.type === type && d.field !== exceptField) : undefined;

  /** 下一个可用的物理字段名（新增抽屉预填用；只读不占号） */
  const nextColumnField = (): string => `col_${colSeq + 1}`;

  /** 落定物理字段名：填了就用（格式 + 唯一校验），留空按 col_N 递增生成 */
  const resolveField = (preferred?: string): { ok: true; field: string } | { ok: false; message: string } => {
    const name = (preferred ?? '').trim();
    if (name) {
      const error = fieldNameError(name, (n) => defs.value.some((d) => d.field === n));
      if (error) return { ok: false, message: error };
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

  /**
   * 新增列 / 指定下标插入列共用一条链路（index < 0 表示追加到末尾）。
   * 校验、定字段名、读写数据与重建只写一份，避免两条路径口径漂移。
   */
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
    const at = index < 0 ? defs.value.length : Math.max(0, Math.min(index, defs.value.length));
    const next = defs.value.slice();
    next.splice(at, 0, buildColDef({ ...input, label }, field.field));
    defs.value = next;
    sheetApi.writeRecords(defs.value, records);
    rebuild();
    return { ok: true, message: `已新增列「${label}」` };
  };

  /** 新增列：追加到末尾 */
  const addColumn = (input: ColumnInput): OpResult => insertColumnAt(-1, input);

  /**
   * 表头右键「插入列」：直接插一列默认文本列，不弹列设置抽屉。
   *
   * 右键是快速结构操作，列名用占位（`新列N`）即可 —— 用户随后点表头打开列设置改名 / 改类型。
   * 真实失败只剩「列数已达上限」（占位列名撞名会自动顺延，文本类型也不占项目 / 分区槽位），
   * 与删除列同一口径：调用方按 OpResult 自行处理，组件不弹全局提示。
   */
  const insertDefaultColumn = (index: number): OpResult => {
    const used = new Set(defs.value.map((d) => d.label));
    let seq = defs.value.length + 1;
    while (used.has(`新列${seq}`)) seq += 1;
    return insertColumnAt(index, { label: `新列${seq}`, type: 'text' });
  };

  /** 改列定义（名称 / 类型 / 必填 / 选项 / 可见性 / 物理字段名 / 默认值 / 数值范围）；宽度沿用原值 */
  const updateColumn = (
    field: string,
    patch: Partial<ColDef> & { dataFormat?: FillNumberFormat; min?: number | null; max?: number | null },
  ): OpResult => {
    const prev = defs.value.find((d) => d.field === field);
    if (!prev) return { ok: false, message: '列不存在' };
    const { dataFormat, min, max, ...rest } = patch;
    const wanted = rest.field?.trim() ?? '';
    const renaming = !!wanted && wanted !== field;
    // 项目 / 项目分区列的物理字段名与列类型由数据契约固定（行结构恒为固定三字段），任何状态下都不许改
    if (isPickerType(prev.type) && ((rest.type && rest.type !== prev.type) || renaming)) {
      return { ok: false, message: `${typeLabel[prev.type]}列的物理字段名与列类型固定，不可修改` };
    }
    if (options.isTypeLocked() && ((rest.type && rest.type !== prev.type) || renaming)) {
      return { ok: false, message: '表单已发布，列类型与物理字段名不可修改' };
    }
    // dataFormat / min / max 落到内部类型 / 规则上（不直接写进 ColDef）
    const nextPatch: Partial<ColDef> = { ...rest };
    const nextType = rest.type ?? prev.type;
    if (nextType === 'number' || nextType === 'percent') {
      if (dataFormat && prev.type !== 'percent') {
        const base = withRange(rest.rules ?? prev.rules, min, max);
        const resolved = resolveDataFormat('number', dataFormat, base);
        nextPatch.type = resolved.type;
        nextPatch.rules = { ...(resolved.rules ?? {}) };
        if (dataFormat === 'decimal') delete nextPatch.rules.integer;
      } else {
        nextPatch.rules = withRange(rest.rules ?? prev.rules, min, max);
      }
    }
    if (nextPatch.type && pickerTaken(nextPatch.type, field)) {
      return { ok: false, message: `已存在${typeLabel[nextPatch.type]}列，不能重复设置` };
    }
    if (renaming) {
      const error = fieldNameError(wanted, (n) => defs.value.some((d) => d.field === n));
      if (error) return { ok: false, message: error };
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

  // ===================== 列校验 =====================
  /**
   * 列结构校验（口径对齐 hlms 数据填报）：
   * 列数上限、列名非空、物理字段名格式与重复、项目类列固定字段名、
   * 项目 / 分区各最多一列、数值范围 min≤max、日期格式白名单、下拉选项编码 / 名称。
   */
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
      const label = String(d.label ?? '').trim() || d.field;
      if (!String(d.label ?? '').trim()) {
        errors.push({ rowId: '', fieldId: d.field, message: '列名不能为空' });
      }
      if (!FIELD_NAME_PATTERN.test(d.field)) {
        errors.push({
          rowId: '',
          fieldId: d.field,
          message: `${label}的物理字段名不合法（需字母或下划线开头，只含字母、数字、下划线）`,
        });
      }
      if (seen.has(d.field)) {
        errors.push({ rowId: '', fieldId: d.field, message: `物理字段名「${d.field}」重复` });
      }
      seen.add(d.field);
      // 项目 / 分区列的物理字段名由行结构固定，改了会让整列读空
      const fixed = pickerFixedField(d.type);
      if (fixed && d.field !== fixed) {
        errors.push({ rowId: '', fieldId: d.field, message: `${typeLabel[d.type]}列的物理字段名必须为 ${fixed}` });
      }
      if (d.type === 'number' || d.type === 'percent') {
        const min = d.rules?.min;
        const max = d.rules?.max;
        if (min !== undefined && max !== undefined && min > max) {
          errors.push({ rowId: '', fieldId: d.field, message: `${label}的最小值不能大于最大值` });
        }
      }
      if (d.type === 'date' && !isDateFormat(d.dateFormat)) {
        errors.push({
          rowId: '',
          fieldId: d.field,
          message: `${label}的日期格式不合法，仅支持 ${DATE_FORMATS.join(' / ')}`,
        });
      }
      if (isOptionType(d.type)) {
        const opts = d.options ?? [];
        if (opts.length > MAX_OPTION_COUNT) {
          errors.push({ rowId: '', fieldId: d.field, message: `${label}的下拉选项不能超过 ${MAX_OPTION_COUNT} 条` });
        }
        const codes = new Set<string>();
        opts.forEach((o) => {
          if (!OPTION_CODE_PATTERN.test(o.code)) {
            errors.push({
              rowId: '',
              fieldId: d.field,
              message: `${label}的选项编码「${o.code}」不合法（字母、数字、下划线，1~20 位）`,
            });
          }
          if (codes.has(o.code)) {
            errors.push({ rowId: '', fieldId: d.field, message: `${label}的选项编码「${o.code}」重复` });
          }
          if (!String(o.name ?? '').trim()) {
            errors.push({ rowId: '', fieldId: d.field, message: `${label}存在名称为空的选项` });
          }
          codes.add(o.code);
        });
      }
    });
    (['project', 'projectZone'] as ColType[]).forEach((type) => {
      const dup = pickerTaken(type);
      if (dup) errors.push({ rowId: '', fieldId: dup.field, message: `${typeLabel[type]}列只能有一列` });
    });
    return { valid: errors.length === 0, errors, firstError: errors[0] ?? null };
  };

  return {
    addColumn,
    insertColumnAt,
    insertDefaultColumn,
    nextColumnField,
    updateColumn,
    removeColumn,
    validateColumns,
  };
};
