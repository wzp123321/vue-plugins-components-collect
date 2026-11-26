// BI 填报表格（bi-fill-grid）—— 单元格校验引擎
// ============================================================================
// 从页面侧 useEntryRules 抽取后新增三件事：
//   1. 错误统一带 rowId（对外契约 { rowId, fieldId, message }），内部再换算成网格坐标标红；
//   2. setErrors / clearErrors / getErrors 支持后端错误回填与读回；
//   3. 行数阈值：≤3000 行走实时增量标红，>3000 行不在录入过程标红（由组件控制是否调用）。
// 校验口径保持原样：整行非停用列全空跳过，任一格有值则逐列校验。
// 位宽（整数 ≤10 位 / 小数 ≤4 位）属于「保存级规则」：只在 strict 档（validateRows）判定，
// 实时标红与粘贴校验不参与，避免录入到一半就被打断。
// ============================================================================
import { computed, ref, type Ref } from 'vue';
import {
  HEADER_ROW,
  DATE_PATTERN,
  displayTextOf,
  isBlank,
  isOptionType,
  isPickerType,
  isOptionValue,
  percentNumber,
  recordIsEmpty,
  recordValueOf,
  sigValueOf,
  type ColDef,
  type CrossRule,
  type EntryRecord,
} from './schema';
import type { FillSheet } from './use-fill-sheet';
import { PICKER_META, pickerPlain } from './project-data';
import type { FillError, FillValidationResult } from '../types';

/** 实时标红行数上限：超过后关闭录入过程校验，改由宿主提交时显式校验 */
export const LIVE_VALIDATE_LIMIT = 3000;

/**
 * 数值位宽硬限制（与后端定长数值列对齐）：整数部分 ≤10 位、小数部分 ≤4 位。
 * ⚠️ 位宽属于「保存级规则」：只在 validateRows()（strict 档）判定；
 *    实时标红与粘贴校验不参与，避免用户输入到一半就被打断。
 */
export const MAX_INT_DIGITS = 10;
export const MAX_DECIMAL_DIGITS = 4;

/** 去掉千分位、空格、百分号与正号，便于后续按字符串判位 */
const stripNumberText = (raw: string): string => raw.replace(/[,\s%]/g, '').replace(/^\+/, '');

/**
 * 展开科学计数法并归一前导零，返回普通十进制文本（识别失败时原样返回）。
 * 例：`1e5` → `100000`、`1.2e-3` → `0.0012`。
 */
export const normalizeNumberText = (raw: string): string => {
  const s = stripNumberText(raw);
  const matched = /^(\d*)(?:\.(\d*))?(?:e([+-]?\d+))?$/i.exec(s);
  if (!matched) return raw;
  const intPart = matched[1] || '0';
  const fracPart = matched[2] ?? '';
  const exp = matched[3] ? Number(matched[3]) : 0;
  const digits = intPart + fracPart;
  const pointAt = intPart.length + exp;
  let int = '';
  let frac = '';
  if (pointAt <= 0) {
    int = '0';
    frac = '0'.repeat(-pointAt) + digits;
  } else if (pointAt >= digits.length) {
    int = digits + '0'.repeat(pointAt - digits.length);
  } else {
    int = digits.slice(0, pointAt);
    frac = digits.slice(pointAt);
  }
  int = int.replace(/^0+/, '') || '0';
  return frac ? `${int}.${frac}` : int;
};

/**
 * 位宽判定：按归一后的十进制文本计数（不用 Number，避免 16 位以上丢精度）。
 * 返回空串表示通过，否则返回可直接展示的原因。
 */
export const precisionReason = (raw: unknown, label: string): string => {
  const text = normalizeNumberText(String(raw)).replace(/^-/, '');
  if (!/^\d+(\.\d+)?$/.test(text)) return '';
  const [intRaw, fracRaw = ''] = text.split('.');
  const intLen = intRaw.replace(/^0+/, '').length;
  const fracLen = fracRaw.replace(/0+$/, '').length;
  if (intLen > MAX_INT_DIGITS) return `${label}整数位最多 ${MAX_INT_DIGITS} 位`;
  if (fracLen > MAX_DECIMAL_DIGITS) return `${label}小数位最多 ${MAX_DECIMAL_DIGITS} 位`;
  return '';
};

/** 内部错误（带网格坐标，供标红 / 跳转） */
export interface CellError {
  rowId: string;
  /** 数据行下标（0-based，非网格行号） */
  dataIndex: number;
  /** 网格行号（含表头偏移） */
  sheetRow: number;
  field: string;
  /** 网格列号 */
  colIndex: number;
  label: string;
  msg: string;
}

/**
 * 错误格视觉：红框 + 淡红底（文字保持默认色）。
 * 只描边会被当前选区的高亮层盖掉，底色在覆盖层之下仍可辨认；暗色主题是整层反色，保持默认字色最稳。
 */
const ERR_BORDER_COLOR = '#f56c6c';
const ERR_FILL = '#fff1f0';
const BORDER_MEDIUM = 2;

const reCache = new Map<string, RegExp | null>();
const reOf = (src: string): RegExp | null => {
  if (reCache.has(src)) return reCache.get(src) ?? null;
  let re: RegExp | null = null;
  try {
    re = new RegExp(src);
  } catch {
    re = null;
  }
  reCache.set(src, re);
  return re;
};

/** 跨列规则判定：返回错误消息（空串表示通过） */
const checkCross = (rec: EntryRecord, def: ColDef, value: unknown, labelOf: (f: string) => string): string => {
  const rules = def.cross;
  if (!rules?.length) return '';
  for (let i = 0; i < rules.length; i++) {
    const c: CrossRule = rules[i];
    const otherVal = rec[c.other];
    const otherLabel = labelOf(c.other);
    if (c.kind === 'requiredIf') {
      if (!isBlank(otherVal) && isBlank(value)) return c.msg || `${def.label}为必填（${otherLabel}已填）`;
    } else if (!isBlank(value) && !isBlank(otherVal)) {
      if (c.kind === 'eq') {
        if (String(value) !== String(otherVal)) return c.msg || `${def.label}需与${otherLabel}一致`;
      } else {
        const a = Number(value);
        const b = Number(otherVal);
        const numeric = !Number.isNaN(a) && !Number.isNaN(b) && String(value).trim() !== '' && String(otherVal).trim() !== '';
        const cmp = numeric ? a - b : String(value).localeCompare(String(otherVal));
        if (c.kind === 'gte' && cmp < 0) return c.msg || `${def.label}不能早于/小于${otherLabel}`;
        if (c.kind === 'lte' && cmp > 0) return c.msg || `${def.label}不能晚于/大于${otherLabel}`;
      }
    }
  }
  return '';
};

type DupMaps = Map<string, Map<string, number>>;

export interface FillRulesOptions {
  sheetApi: FillSheet;
  defs: Ref<ColDef[]>;
  /** 数据行下标 → rowId（组件维护的映射） */
  rowIdAt: (dataIndex: number) => string;
  /** rowId → 数据行下标（找不到返回 -1） */
  dataIndexOf: (rowId: string) => number;
}

export const useFillRules = (options: FillRulesOptions) => {
  const { sheetApi, defs, rowIdAt, dataIndexOf } = options;

  const errors = ref<CellError[]>([]);
  /** 网格行号 → 该行已描红的单元格 A1 地址（行级校验时只复原这一行） */
  const markedByRow = new Map<number, string[]>();
  const errorCount = computed(() => errors.value.length);

  const toPublic = (e: CellError): FillError => ({ rowId: e.rowId, fieldId: e.field, message: e.msg });
  const resultOf = (list: CellError[]): FillValidationResult => ({
    valid: list.length === 0,
    errors: list.map(toPublic),
    firstError: list.length ? toPublic(list[0]) : null,
  });

  const labelOf = (defs: ColDef[], field: string): string => defs.find((d) => d.field === field)?.label ?? field;

  const buildDupMaps = (defs: ColDef[], records: EntryRecord[]): DupMaps => {
    const dupMaps: DupMaps = new Map();
    defs.forEach((d) => {
      if (!d.rules?.unique) return;
      const m = new Map<string, number>();
      records.forEach((rec) => {
        const v = recordValueOf(d, rec);
        if (!isBlank(v)) {
          const k = sigValueOf(v);
          m.set(k, (m.get(k) ?? 0) + 1);
        }
      });
      dupMaps.set(d.field, m);
    });
    return dupMaps;
  };

  /** 单行逐列校验（纯计算，不碰网格）；strict 档才判数值位宽（保存级） */
  const checkRow = (defs: ColDef[], rec: EntryRecord, dataIndex: number, dupMaps: DupMaps, strict = false): CellError[] => {
    const list: CellError[] = [];
    const rowId = rowIdAt(dataIndex);
    defs.forEach((d, colIndex) => {
      const value = recordValueOf(d, rec);
      let msg = '';
      if (d.required && isBlank(value)) msg = `${d.label}必填`;
      else if (!isBlank(value) && isPickerType(d.type)) {
        const meta = PICKER_META[d.type];
        const plain = pickerPlain(value);
        if (!plain[meta.idKey] || !plain[meta.codeKey] || !plain[meta.nameKey]) {
          msg = `${d.label}请从弹出的列表中选择`;
        } else if (d.rules?.unique) {
          const hit = dupMaps.get(d.field)?.get(sigValueOf(value)) ?? 0;
          if (hit > 1) msg = `${d.label}「${displayTextOf(d, value)}」重复`;
        }
      } else if (!isBlank(value)) {
        if (d.type === 'number') {
          const n = Number(value);
          if (Number.isNaN(n)) msg = `${d.label}需为数值`;
          else if (d.rules?.integer && !Number.isInteger(n)) msg = `${d.label}需为整数`;
          else if (d.rules?.min !== undefined && n < d.rules.min) msg = `${d.label}不能小于 ${d.rules.min}`;
          else if (d.rules?.max !== undefined && n > d.rules.max) msg = `${d.label}不能大于 ${d.rules.max}`;
          else if (strict) msg = precisionReason(value, d.label);
        }
        if (d.type === 'percent') {
          const n = percentNumber(value);
          if (n === null) msg = `${d.label}需为百分比（如 12%）`;
          else if (d.rules?.min !== undefined && n < d.rules.min) msg = `${d.label}不能小于 ${d.rules.min}%`;
          else if (d.rules?.max !== undefined && n > d.rules.max) msg = `${d.label}不能大于 ${d.rules.max}%`;
          // 百分比按「显示文本」判位（12.3456% = 2 位整数 + 4 位小数），不按底层比值
          else if (strict) msg = precisionReason(value, d.label);
        }
        if (!msg && d.type === 'date' && !DATE_PATTERN.test(String(value))) msg = `${d.label}格式应为 YYYY-MM-DD`;
        if (!msg && isOptionType(d.type) && d.options?.length && !isOptionValue(d, value)) {
          msg = `${d.label}「${String(value)}」不在可选项中`;
        }
        const s = String(value);
        if (!msg && d.rules?.minLen !== undefined && s.length < d.rules.minLen) msg = `${d.label}至少 ${d.rules.minLen} 个字符`;
        if (!msg && d.rules?.maxLen !== undefined && s.length > d.rules.maxLen) msg = `${d.label}最多 ${d.rules.maxLen} 个字符`;
        if (!msg && d.rules?.pattern) {
          const re = reOf(d.rules.pattern);
          if (re && !re.test(s)) msg = d.rules.patternMsg || `${d.label}格式不正确`;
        }
        if (!msg && d.rules?.unique) {
          const hit = dupMaps.get(d.field)?.get(s) ?? 0;
          if (hit > 1) msg = `${d.label}「${s}」重复`;
        }
        if (!msg) msg = checkCross(rec, d, value, (f) => labelOf(defs, f));
      }
      if (msg) {
        list.push({
          rowId,
          dataIndex,
          sheetRow: HEADER_ROW + 1 + dataIndex,
          field: d.field,
          colIndex,
          label: d.label,
          msg,
        });
      }
    });
    return list;
  };

  /** 清除某一行的红框/红底（只动 markedByRow 里记过的格） */
  const clearRowMarks = (sheetRow: number) => {
    const list = markedByRow.get(sheetRow);
    if (!list?.length) {
      markedByRow.delete(sheetRow);
      return;
    }
    const ws = sheetApi.sheet.value;
    if (ws) {
      list.forEach((a1) => {
        const r = ws.getRange(a1);
        r.setBorder('none', 0).setBackground(null);
      });
    }
    markedByRow.delete(sheetRow);
  };

  /** 清除所有错误边框（不改变错误清单） */
  const clearMarks = () => {
    [...markedByRow.keys()].forEach(clearRowMarks);
    markedByRow.clear();
  };

  /** 把错误逐格标成「红框 + 淡红底」并登记到 markedByRow */
  const paint = (list: CellError[]) => {
    const ws = sheetApi.sheet.value;
    if (!ws) return;
    list.forEach((e) => {
      const range = ws.getRange(e.sheetRow, e.colIndex);
      range.setBorder('all', BORDER_MEDIUM, ERR_BORDER_COLOR);
      range.setBackground(ERR_FILL);
      const arr = markedByRow.get(e.sheetRow) ?? [];
      arr.push(range.getA1Notation());
      markedByRow.set(e.sheetRow, arr);
    });
  };

  /** 整表校验：返回内部错误清单并写入响应式状态（不负责画到网格）；整行为空的行跳过 */
  const validateAll = (defs: ColDef[], strict = false): CellError[] => {
    const records = sheetApi.readRecords(defs);
    const dupMaps = buildDupMaps(defs, records);
    const list: CellError[] = [];
    records.forEach((rec, dataIndex) => {
      if (recordIsEmpty(defs, rec)) return;
      list.push(...checkRow(defs, rec, dataIndex, dupMaps, strict));
    });
    errors.value = list;
    return list;
  };

  const markErrors = (list: CellError[]) => {
    clearMarks();
    paint(list);
  };

  /** 显式整表校验（宿主提交前调用 / 组件 validateRows）：计算 + 标红 + 返回公共结果；位宽在此档判定 */
  const validateRows = (): FillValidationResult => {
    const list = validateAll(defs.value, true);
    markErrors(list);
    return resultOf(list);
  };

  /**
   * 行级增量校验（录入手势后由组件调用）：只重算传入的数据行，红框也只动这些行。
   * 行内没有任何值时清掉该行残留红框，不产出错误。
   */
  const revalidateRows = (dataIndexes: number[]): CellError[] => {
    if (!dataIndexes.length) return [];
    const currentDefs = defs.value;
    const records = sheetApi.readRecords(currentDefs);
    const dupMaps = buildDupMaps(currentDefs, records);
    const touched = new Set(dataIndexes);
    const next: CellError[] = [];
    dataIndexes.forEach((i) => {
      const rec = records[i];
      if (!rec || recordIsEmpty(currentDefs, rec)) return;
      next.push(...checkRow(currentDefs, rec, i, dupMaps));
    });
    errors.value = errors.value.filter((e) => !touched.has(e.dataIndex)).concat(next);
    dataIndexes.forEach((i) => clearRowMarks(HEADER_ROW + 1 + i));
    paint(next);
    return next;
  };

  /** 后端错误回填：按 rowId + fieldId 定位单元格并标红，未知 rowId / fieldId 忽略 */
  const setErrors = (list: FillError[]) => {
    const currentDefs = defs.value;
    const internal: CellError[] = [];
    list.forEach((e) => {
      const dataIndex = dataIndexOf(e.rowId);
      if (dataIndex < 0) return;
      const colIndex = currentDefs.findIndex((d) => d.field === e.fieldId);
      if (colIndex < 0) return;
      const def = currentDefs[colIndex];
      internal.push({
        rowId: e.rowId,
        dataIndex,
        sheetRow: HEADER_ROW + 1 + dataIndex,
        field: e.fieldId,
        colIndex,
        label: def.label,
        msg: e.message,
      });
    });
    errors.value = internal;
    markErrors(internal);
  };

  const clearErrors = () => {
    errors.value = [];
    clearMarks();
  };

  const getErrors = (): FillError[] => errors.value.map(toPublic);

  /** 跳转定位（组件内部用；对外不暴露） */
  const focusFirst = (): boolean => {
    const first = errors.value[0];
    if (!first) return false;
    sheetApi.sheet.value?.getRange(first.sheetRow, first.colIndex).activate();
    return true;
  };

  return {
    errors,
    errorCount,
    validateRows,
    revalidateRows,
    setErrors,
    clearErrors,
    getErrors,
    clearMarks,
    focusFirst,
  };
};

export type FillRules = ReturnType<typeof useFillRules>;
