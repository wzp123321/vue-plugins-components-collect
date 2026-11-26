// Univer BI 数据录入台 —— 列元信息与示例数据（数据契约层）
// ============================================================================
// 本文件职责：
//   1. 定义录入台唯一的列模型 ColDef（类型/必填/校验规则/跨列规则/下拉选项/列宽/可见性）；
//   2. 定义"表头行 + 数据行"到 Univer 网格行号的换算常量与工具；
//   3. 提供示例数据生成器与值归一化工具（写入前/读取后统一口径）。
//
// 在整体架构中的角色：对应 vxe 版 excel-data-entry-vxe/types.ts。
//   Univer 自身持有单元格数据（画布表格是唯一真相源），本文件只描述"每列是什么"，
//   校验、条件格式、数据验证、导入导出、列设置抽屉全部依赖这里的模型。
//
// 与 vxe 版的差异：
//   - vxe 行对象带 __id / __dirty，靠行对象追踪脏标记；
//     Univer 没有行对象，脏标记改为"与基线快照逐格比对"，故这里不再有 Row 类型。
//   - 列顺序 == 网格列顺序（A、B、C…），列增删移位会整体重写表头与数据。
// ============================================================================

/* ⚠️ 列类型 / 校验规则 / 空值判定 / 跨列规则这些「三套共用」的定义统一放在
   utils/bi-entry.ts：这里 import 进来再用，同时原样转发给上层，
   保证三套 schema 对外暴露的类型名和语义一致，改口径只改一处。 */
import {
  DEFAULT_DATE_FORMAT,
  cloneRows,
  crossError,
  emptyValueFor,
  formatDate,
  isBlank,
  isMetaField,
  isRealDate,
  normalizeDate,
  normalizePercentInput,
  numOf,
  pad2,
  percentNumber,
  renderDate,
  round2,
  sigValueOf,
  tsName,
  type BiColLike,
  type ColRule,
  type ColType,
  type CrossKind,
  type CrossRule,
} from '@/utils/bi-entry';
/* 院区数据被 vxe / vtable 两套录入台直接引用，按设计留在原路径不动，组件反向引用 */
import { findRegionByName, isRegionValue } from '@/pages/data-platform/univer-entry/region-data';
import {
  PICKER_META,
  findPickerLeafByName,
  isPickerValue,
  pickerNameOf,
  pickerPlain,
  type PickerType,
} from './project-data';
import type { FillColumn, FillNumberFormat, FillOption } from '../types';

export type { ColRule, ColType, CrossKind, CrossRule };
export {
  DEFAULT_DATE_FORMAT,
  cloneRows,
  crossError,
  emptyValueFor,
  formatDate,
  isBlank,
  isMetaField,
  isRealDate,
  normalizeDate,
  normalizePercentInput,
  numOf,
  pad2,
  percentNumber,
  renderDate,
  round2,
  sigValueOf,
  tsName,
};

/**
 * 单列定义（录入台列结构的原子单元）。
 * 继承 BiColLike：三套录入台的列模型共享同一套字段名与语义，
 * 共用函数（跨列规则 / 空值 / 日期归一）才能直接吃进来。
 */
export interface ColDef extends Omit<BiColLike, 'options'> {
  /** 下拉选项：展示名称 + 提交编码（覆盖三套共用的 string[] 口径，仅本组件使用） */
  options?: FillOption[];
  /** 基准列宽（px） */
  width: number;
  /** 是否在网格中可见（隐藏列保留数据，只 hideColumn） */
  visible: boolean;
  /** 默认值（仅作列配置记录；新增行不按默认值预填） */
  defaultValue?: unknown;
}

/** 一条录入记录：字段 → 值。字段名与 ColDef.field 一一对应 */
export type EntryRecord = Record<string, unknown>;

/** 表头所在网格行（0-based），数据从下一行开始 */
export const HEADER_ROW = 0;
/** 新建表单的默认数据行数：空行只占位，校验 / 提交时跳过 */
export const DEFAULT_DATA_ROWS = 100;
/**
 * 表头底色：**恒为亮色值**。Univer 的暗色是反色实现的（CanvasColorService 按 darkMode 反转），
 * 表头底色写进单元格后同样参与反转，所以暗黑下不要另写深色，否则会被翻成亮色、表头反而发白。
 * 取值与全局 --bi-head-bg（亚灰 #f7f8fa）一致，保证三套录入台表头同色。
 */
export const HEADER_BG_LIGHT = '#f7f8fa';
/** 数据行下标（0-based）→ 网格行号 */
export const toSheetRow = (dataIndex: number): number => dataIndex + HEADER_ROW + 1;
/** 网格行号 → 数据行下标（表头行返回 -1） */
export const toDataIndex = (sheetRow: number): number => sheetRow - HEADER_ROW - 1;

export const typeLabel: Record<ColType, string> = { text: '文本', number: '数字', select: '下拉', date: '日期', region: '院区', percent: '百分比', project: '项目', projectZone: '项目分区' };

/** 网格最大行数（建表时一次性给足，避免边录边扩行触发重排） */
export const SHEET_ROW_COUNT = 20000;
/** 网格最大列数（业务列上限 100，见 bfg 的 validateColumns） */
export const SHEET_COLUMN_COUNT = 100;

/**
 * 网格密度：与另两套录入台对齐（vxe 行高 36 / 字号 12.5，vtable-sheet 行高 36 / 字号 12）。
 * Univer 默认 20px 行高 + 11pt 字号偏挤，三页并排时密度差最扎眼。
 */
export const ENTRY_ROW_HEIGHT = 36;
/** 表头行高：比数据行再高一档，列名与数据区有明确分界 */
export const HEADER_ROW_HEIGHT = 40;
/** 单元格字号（Univer 的 fs 按 pt 数值直接渲染，12.5 ≈ 12.5px） */
export const ENTRY_FONT_SIZE = 12.5;
/** 表头下边框色：数据区与表头之间的一条实线分隔 */
export const HEADER_BORDER_COLOR = '#e3e6ec';

// 压测/示例数据字典（与 vxe 版保持一致，便于横向对比两种实现的性能表现）
export const DEPARTMENTS = ['研发', '市场', '财务', '人事', '运营'];
export const STATUSES = ['在职', '试用期', '离职'];
export const SURNAMES = ['王', '李', '张', '刘', '陈', '杨', '赵', '黄', '周', '吴', '徐', '孙', '胡', '朱', '高', '林', '何', '郭', '马', '罗'];
export const GIVEN = ['伟', '芳', '娜', '秀英', '敏', '静', '丽', '强', '磊', '军', '洋', '勇', '艳', '杰', '娟', '涛', '明', '超', '霞', '平', '刚', '燕'];
export const CITIES = ['北京', '上海', '广州', '深圳', '杭州', '成都', '武汉', '南京', '西安', '苏州'];

/** 日期列存储口径：一律 YYYY-MM-DD（显示与校验都以此为准） */
export const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/** 列类型分组：「带选项」类型只有普通下拉（走单元格内下拉、按选项校验） */
export const isOptionType = (type: ColType): boolean => type === 'select';

/** 下拉选项约束：最多 50 项；编码 1~20 位字母 / 数字 / 下划线 */
export const MAX_OPTION_COUNT = 50;
export const OPTION_CODE_PATTERN = /^[A-Za-z0-9_]{1,20}$/;

/** 下拉列表展示值（名称） */
export const optionNames = (d: ColDef): string[] => (d.options ?? []).map((o) => o.name);
/** 下拉列表提交值（编码） */
export const optionCodes = (d: ColDef): string[] => (d.options ?? []).map((o) => o.code);
/** 单元格里存名称，getData 出口换成编码 */
export const optionCodeOfName = (d: ColDef, value: unknown): string | undefined =>
  (d.options ?? []).find((o) => o.name === String(value))?.code;
/** setData 收到编码时还原成显示名称 */
export const optionNameOfCode = (d: ColDef, value: unknown): string | undefined =>
  (d.options ?? []).find((o) => o.code === String(value))?.name;
/** 手填名称或编码都算合法；下拉候选本身只给名称 */
export const isOptionValue = (d: ColDef, value: unknown): boolean => {
  const text = String(value);
  return optionNames(d).includes(text) || optionCodes(d).includes(text);
};

/** 列类型分组：「弹框选择」类型（项目 / 项目分区，点单元格弹树选择框） */
export const isPickerType = (type: ColType): type is 'project' | 'projectZone' =>
  type === 'project' || type === 'projectZone';

// ===================== 记录 ↔ 列：扁平行结构读写 =====================
/*
 * 提交 / 导入 / readRecords 出口的行是**后端扁平结构**：
 *   { col_1, col_2, col_3, project__id, project__code, project__name,
 *     project_zone_id, project_zone_code, project_zone_name }
 * 项目 / 项目分区列在列定义里的 field 只是「列标识」（project_id / project_zone_id），
 * 不直接对应行上的键 —— 它们的值由三个平铺字段组成，必须走下面这组助手，
 * 不能再用 row[d.field] 直接取（否则整列恒为空，判空 / 去重 / 导出全部失真）。
 */
/** 从扁平行取某一列的业务值：项目 / 分区还原成 { 业务字段 } 对象，其余直接取 field */
export const recordValueOf = (d: ColDef, rec: EntryRecord): unknown => {
  if (isPickerType(d.type)) {
    const meta = PICKER_META[d.type];
    const id = rec[meta.idKey] ?? '';
    const code = rec[meta.codeKey] ?? '';
    const name = rec[meta.nameKey] ?? '';
    if (isBlank(id) && isBlank(code) && isBlank(name)) return '';
    return { [meta.idKey]: String(id), [meta.codeKey]: String(code), [meta.nameKey]: String(name) };
  }
  return rec[d.field];
};

/** 把某一列的业务值写进扁平行：项目 / 分区平铺成三个业务字段，其余写 field */
export const setRecordValue = (rec: EntryRecord, d: ColDef, value: unknown): void => {
  if (isPickerType(d.type)) {
    const meta = PICKER_META[d.type];
    const plain = pickerPlain(value);
    const name = plain[meta.nameKey] ?? (typeof value === 'string' ? String(value).trim() : '');
    rec[meta.idKey] = plain[meta.idKey] ?? '';
    rec[meta.codeKey] = plain[meta.codeKey] ?? '';
    rec[meta.nameKey] = name;
    return;
  }
  rec[d.field] = value;
};

/** 从扁平行里删掉某一列（删列用）：项目 / 分区要删三个业务字段 */
export const removeRecordValue = (rec: EntryRecord, d: ColDef): void => {
  if (isPickerType(d.type)) {
    const meta = PICKER_META[d.type];
    delete rec[meta.idKey];
    delete rec[meta.codeKey];
    delete rec[meta.nameKey];
    return;
  }
  delete rec[d.field];
};

/** 整行是否全空（按列定义走 recordValueOf，项目 / 分区看三个平铺字段） */
export const recordIsEmpty = (defs: ColDef[], rec: EntryRecord): boolean =>
  defs.every((d) => isBlank(recordValueOf(d, rec)));

/** 行签名（去重 / 脏行比对用；项目 / 分区按三个业务字段参与） */
export const recordSignature = (defs: ColDef[], rec: EntryRecord): string =>
  defs.map((d) => sigValueOf(recordValueOf(d, rec))).join('\u0001');

/** 按列结构造一条空记录 */
export const makeEmptyRecord = (defs: ColDef[]): EntryRecord => {
  const rec: EntryRecord = {};
  defs.forEach((d) => {
    setRecordValue(rec, d, emptyValueFor(d));
  });
  return rec;
};

/** 默认列结构：项目 / 项目分区 两个内置类型列 + 三个普通文本列，全部非必填 */
export const DEFAULT_COLS: ColDef[] = [
  { field: 'project_id', label: '项目', type: 'project', width: 160, visible: true },
  { field: 'project_zone_id', label: '项目分区', type: 'projectZone', width: 160, visible: true },
  { field: 'col_1', label: '列1', type: 'text', width: 120, visible: true },
  { field: 'col_2', label: '列2', type: 'text', width: 120, visible: true },
  { field: 'col_3', label: '列3', type: 'text', width: 120, visible: true },
];

/**
 * 生成 n 条真实感示例记录。
 * 离职员工才填离职日期，给"入职 ≤ 离职"这条跨列规则提供真实数据面。
 */
export const genSampleRecords = (n: number, defs: ColDef[] = DEFAULT_COLS): EntryRecord[] => {
  const list: EntryRecord[] = new Array(n);
  for (let i = 0; i < n; i++) {
    const name = SURNAMES[i % SURNAMES.length] + GIVEN[(i * 3) % GIVEN.length];
    const age = 22 + (i % 40);
    const department = DEPARTMENTS[i % DEPARTMENTS.length];
    const year = 2018 + (i % 8);
    const month = 1 + (i % 12);
    const day = 1 + ((i * 5) % 27);
    const joinDate = `${year}-${pad2(month)}-${pad2(day)}`;
    const status = STATUSES[i % STATUSES.length];
    const leaveDate = status === '离职' ? `${year + 2}-${pad2(month)}-${pad2(day)}` : '';
    const raw: EntryRecord = {
      name,
      age,
      completion: `${(i * 7) % 101}%`,
      department,
      joinDate,
      leaveDate,
      status,
      remark: CITIES[i % CITIES.length],
    };
    const rec = makeEmptyRecord(defs);
    defs.forEach((d) => {
      setRecordValue(rec, d, d.field in raw ? raw[d.field] : emptyValueFor(d));
    });
    list[i] = rec;
  }
  return list;
};



// ===================== 单元格值契约 =====================
/**
 * 院区列在网格里存的是 ICellData：
 *   { v: 院区名称, custom: { name, id, code } }
 * `v` 是字符串 → 走 Univer 原生文本渲染（暗色反色 / 字体 / 筛选 / 排序 / 复制粘贴
 * 全部自动兼容）；`custom` 是官方字段，mergeCellData 会保留并深拷贝 → 存 id / code。
 * 不把对象塞进 `v`：对象会被判成 FORCE_STRING，画布上显示 "[object Object]"。
 * FRange.setValues 逐格调 covertCellValue，混合「标量 + ICellData」矩阵是官方支持的。
 */
export type CellWriteValue =
  | string
  | number
  | { v: string; t?: number; s?: unknown; custom?: Record<string, unknown> | null };

/** FRange.getCellDatas() 返回的原始单元格，只取本页用到的两个字段 */
export interface RawCellData {
  v?: unknown;
  custom?: Record<string, unknown> | null;
}

export const isRawCellData = (v: unknown): v is RawCellData =>
  !!v && typeof v === 'object' && !Array.isArray(v) && ('v' in v || 'custom' in v);

/* ===================== 共用判定与转换（校验 / 粘贴 / 网格读写单点） ===================== */

/** 正则缓存：逐列校验与粘贴校验共用同一份编译结果 */
const reCache = new Map<string, RegExp | null>();
export const reOf = (src: string): RegExp | null => {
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

/** 数值位宽硬限制（保存级规则）：整数 ≤10 位、小数 ≤4 位 */
export const MAX_INT_DIGITS = 10;
export const MAX_DECIMAL_DIGITS = 4;

const stripNumberText = (raw: string): string => raw.replace(/[,\s%]/g, '').replace(/^\+/, '');

/** 展开科学计数法并归一前导零，返回普通十进制文本（识别失败时原样返回） */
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

/** 位宽判定：返回空串表示通过 */
export const precisionReason = (raw: unknown): string => {
  const text = normalizeNumberText(String(raw)).replace(/^-/, '');
  if (!/^\d+(\.\d+)?$/.test(text)) return '';
  const [intRaw, fracRaw = ''] = text.split('.');
  const intLen = intRaw.replace(/^0+/, '').length;
  const fracLen = fracRaw.replace(/0+$/, '').length;
  if (intLen > MAX_INT_DIGITS) return `整数位最多 ${MAX_INT_DIGITS} 位`;
  if (fracLen > MAX_DECIMAL_DIGITS) return `小数位最多 ${MAX_DECIMAL_DIGITS} 位`;
  return '';
};

/**
 * 单格数值/格式校验的裸原因（不含列名）：逐列校验与粘贴校验共用。
 * strict 档才判数值位宽（保存级）；looseDate 档额外接受 2024/3/1 这类写法（粘贴宽进口径）。
 */
export const cellReason = (
  d: ColDef,
  value: unknown,
  options: { strict?: boolean; looseDate?: boolean } = {},
): string => {
  const text = String(value);
  if (d.type === 'number') {
    const n = Number(value);
    if (Number.isNaN(n)) return '需为数值';
    if (d.rules?.integer && !Number.isInteger(n)) return '需为整数';
    if (d.rules?.min !== undefined && n < d.rules.min) return `不能小于 ${d.rules.min}`;
    if (d.rules?.max !== undefined && n > d.rules.max) return `不能大于 ${d.rules.max}`;
    return options.strict ? precisionReason(value) : '';
  }
  if (d.type === 'percent') {
    const n = percentNumber(value);
    if (n === null) return '需为百分比（如 12%）';
    if (d.rules?.min !== undefined && n < d.rules.min) return `不能小于 ${d.rules.min}%`;
    if (d.rules?.max !== undefined && n > d.rules.max) return `不能大于 ${d.rules.max}%`;
    return options.strict ? precisionReason(value) : '';
  }
  if (d.type === 'date') {
    if (DATE_PATTERN.test(text)) return '';
    if (options.looseDate && normalizeDate(text)) return '';
    return '格式应为 YYYY-MM-DD';
  }
  if (isOptionType(d.type) && d.options?.length && !isOptionValue(d, value)) return `「${text}」不在可选项中`;
  if (d.rules?.minLen !== undefined && text.length < d.rules.minLen) return `至少 ${d.rules.minLen} 个字符`;
  if (d.rules?.maxLen !== undefined && text.length > d.rules.maxLen) return `最多 ${d.rules.maxLen} 个字符`;
  if (d.rules?.pattern) {
    const re = reOf(d.rules.pattern);
    if (re && !re.test(text)) return d.rules.patternMsg || '格式不正确';
  }
  return '';
};

/** 项目/分区单元格写入：名称进 v（原生渲染），业务对象进 custom */
export const pickerCellValue = (type: PickerType, v: unknown): CellWriteValue => {
  const picked = isPickerValue(type, v) ? v : findPickerLeafByName(type, v);
  return picked ? { v: pickerNameOf(type, picked), custom: pickerPlain(picked) } : { v: '', custom: null };
};

/** 项目/分区单元格读取：只有 custom 名称与显示文字一致才认 custom，避免「新名字 + 旧 id/code」 */
export const pickerValueFromCell = (type: PickerType, v: unknown): unknown => {
  const cell = isRawCellData(v) ? v : null;
  const raw = cell ? cell.v : v;
  const custom = cell?.custom;
  const nameKey = PICKER_META[type].nameKey;
  const shown = String(raw ?? '').trim();
  const customName = isPickerValue(type, custom) ? pickerPlain(custom)[nameKey] ?? '' : '';
  const source = customName && customName === shown ? custom : raw;
  if (isPickerValue(type, source)) return pickerPlain(source);
  const hit = findPickerLeafByName(type, source);
  if (hit) return pickerPlain(hit);
  // 反查不到时保留原文交给校验报错，不能静默清空（否则必填/完整性校验被绕过）
  return shown ? { [nameKey]: shown } : '';
};

/** 院区值 → 展示名：导出 Excel / CSV、错误清单、状态栏一律只输出 name */
export const regionNameOf = (v: unknown): string => {
  if (isRegionValue(v)) return v.name;
  return isBlank(v) ? '' : String(v);
};

/** 按列类型取展示文本（院区 / 项目 / 项目分区取名称，其余原样转字符串） */
export const displayTextOf = (d: { type: ColType }, v: unknown): string => {
  if (d.type === 'region') return regionNameOf(v);
  if (isPickerType(d.type)) return pickerNameOf(d.type, v);
  return isBlank(v) ? '' : String(v);
};

/**
 * Excel 日期序列号 → YYYY-MM-DD。
 *
 * 为什么需要：写入 "2018-01-01" 这类字符串时，Univer 会**自动识别成日期单元格**
 * （单元格变成 `{ v: 43101, t: 2, s: <日期格式样式> }`，画布上仍显示 2018-01-01）。
 * 读回来 `v` 是序列号，按字符串比 DATE_PATTERN 必然不匹配 → 整列被误判「格式应为 YYYY-MM-DD」标红。
 * 反算基准取 1899-12-30（Excel 1900 日期系统，含 1900 闰年兼容偏移）。
 */
export const dateSerialToYmd = (serial: number): string => {
  const days = Math.floor(serial);
  if (!Number.isFinite(days) || days < 1) return '';
  const d = new Date(days * 86400000 + Date.UTC(1899, 11, 30));
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
};

/** 写入网格前的出参归一化：数字转 number（空→空串），院区转 ICellData，日期写成字符串单元格，其余转字符串 */
export const toCellValue = (d: ColDef, v: unknown): CellWriteValue => {
  if (d.type === 'number') {
    if (isBlank(v)) return '';
    const n = Number(v);
    return Number.isNaN(n) ? '' : n;
  }
  if (d.type === 'date') {
    if (isBlank(v)) return '';
    /*
     * 日期写成**字符串单元格**（t: 1 = STRING），不能直接传字符串。
     * 直接传 "2018-01-01" 时 Univer 的 covertCellValue 会走 numfmt 解析，把它存成
     * 「序列号 + 日期格式」（v=43101, s={n:{pattern:'yyyy-mm-dd'}}）；此后这一列每格都带日期格式，
     * 于是用户随手敲的 123 也会被渲染成 1900-05-02 —— 校验看到的是一个"合法日期"，自然通过。
     * 传 ICellData 则原样入库（covertCellValue 里 `isICellData(value) return value`），
     * 单元格保持文本、没有日期格式，敲什么就显示什么，格式错能被校验抓住。
     */
    return { v: normalizeDate(String(v)) ?? String(v), t: 4, s: { n: { pattern: '@' } } };
  }
  if (d.type === 'percent') {
    /*
     * 百分比列存的就是「xxx%」文本：画布显示是它，再次进入编辑框也是它。
     * 必须写成 t:4 文本格 + pattern '@'，否则 Univer 的 covertCellValue 会把 "1200%"
     * 识别成百分比数值（v=12 + numfmt），编辑框里就变成 12 —— 与「基于 xxx% 编辑」冲突。
     * normalizePercentInput 幂等：已带 % 的值原样返回，故列结构重建时读回再写入不会二次 ×100。
     */
    return { v: normalizePercentInput(v), t: 4, s: { n: { pattern: '@' } } };
  }
  if (d.type === 'region') {
    // 业务侧可能传 RegionValue 对象，也可能传名称（导入 / 批量填充按名称反查）
    const region = isRegionValue(v) ? v : findRegionByName(v);
    if (!region) return { v: '', custom: null };
    return {
      v: region.name,
      custom: { name: region.name, id: region.id, code: region.code },
    };
  }
  if (isPickerType(d.type)) return pickerCellValue(d.type, v);
  return isBlank(v) ? '' : String(v);
};

/**
 * 从网格读回后的入参归一化。
 * 同时兼容两种入参：readRecords 传原始 ICellData（含 custom），导入 / 其它调用方传标量。
 * 院区列优先取 custom；手写文本导致 custom 丢失时按名称反查，查不到视为未选。
 *
 * @param display 该格在画布上**显示出来的文字**（getDisplayValues 的结果）。
 *   只对日期列生效，理由见下面日期分支的注释 —— 这是区分"真日期"与"随手敲的数字"的唯一可靠信号。
 */
export const fromCellValue = (d: ColDef, v: unknown, display?: string): unknown => {
  const cell = isRawCellData(v) ? v : null;
  const raw = cell ? cell.v : v;
  if (d.type === 'number') {
    if (isBlank(raw)) return null;
    const n = Number(raw);
    return Number.isNaN(n) ? raw : n;
  }
  if (d.type === 'percent') {
    // 百分比列业务值就是「xxx%」字符串（与单元格展示、编辑框一致），幂等归一：
    // 已带 % 原样返回；列结构重建读回再写入不会二次 ×100。
    if (isBlank(raw)) return '';
    return normalizePercentInput(raw);
  }
  if (d.type === 'region') {
    // 三种入参都要吃：网格原始 ICellData、业务侧 RegionValue、导入/批量填充的名称
    const custom = cell?.custom;
    const source = isRegionValue(custom) ? custom : raw;
    if (isRegionValue(source)) {
      return { name: source.name, id: source.id, code: source.code };
    }
    const hit = findRegionByName(source);
    return hit ? { ...hit } : '';
  }
  if (isPickerType(d.type)) return pickerValueFromCell(d.type, v);
  if (d.type === 'date') {
    if (isBlank(raw)) return '';
    /*
     * 【校验口径】以「画布上显示的文字」为准，而不是 cell.v。
     *
     * cell.v 不可信的根因：单元格里有没有日期格式，v 都只是一个数字。
     *   - 用户输入 2024-03-01 → Univer 识别为日期，套上日期格式，v=45352，显示 "2024-03-01"；
     *   - 用户随手敲 123      → Univer 当成普通数值，没有日期格式，v=123，显示 "123"。
     * 早期实现只按 v 走「Excel 序列号 → 日期」换算，于是 123 被算成 1900-05-02，
     * 任何数字都能通过日期校验（用户实测反馈的"输几个数字也通过"就是这个）。
     * 加上 display 后：显示值不像日期就直接把原样文本交出去，由校验报"格式应为 YYYY-MM-DD"。
     */
    const shown = (display ?? '').trim();
    if (shown) {
      if (DATE_PATTERN.test(shown)) return shown;
      // 输入 2024/3/1、2024年3月1日 这类写法时，Univer 的显示值就是原文本，这里归一成标准格式
      return normalizeDate(shown) ?? shown;
    }
    // 没有显示值（导入 / 批量写入等不经画布的调用方）：沿用旧的宽松口径
    const s = String(raw).trim();
    if (DATE_PATTERN.test(s)) return s;
    const n = Number(s);
    if (Number.isFinite(n) && n > 0 && n < 2958466) return dateSerialToYmd(n);
    return normalizeDate(s) ?? s;
  }
  return isBlank(raw) ? '' : String(raw);
};

// ===================== 公共契约 ↔ 内部列模型 =====================
/**
 * FillColumn → ColDef：
 *   - number + dataFormat='percent' → 内部 percent（存「xxx%」文本，比值换算交给宿主）
 *   - number + dataFormat='integer' → 内部 number + rules.integer
 *   - region / percent 等扩展类型原样透传（内部兼容，不进列设置的类型可选项）
 *   - 空列名、已停用列直接过滤，不渲染
 */
/** 项目类列的物理字段固定：project → project_id、projectZone → project_zone_id */
const fixedFieldOf = (type: ColType, field: string): string => {
  if (type === 'project') return PICKER_META.project.idKey;
  if (type === 'projectZone') return PICKER_META.projectZone.idKey;
  return field;
};

/**
 * 公共 dataFormat → 内部列类型 + 规则。
 * schema 导入、抽屉新增列、抽屉改列三处共用，避免同一换算抄三份后口径漂移。
 * decimal 分支保留传入 rules（是否清 integer 由改列调用方决定）。
 */
export const resolveDataFormat = (
  type: ColType,
  dataFormat: FillNumberFormat | undefined,
  rules?: ColRule,
): { type: ColType; rules?: ColRule } => {
  if (type === 'number' && dataFormat === 'percent') return { type: 'percent', rules };
  if (type === 'number' && dataFormat === 'integer') {
    return { type: 'number', rules: { ...(rules ?? {}), integer: true } };
  }
  return { type, rules };
};

export const toColDefs = (columns: FillColumn[]): ColDef[] =>
  columns
    .filter((c) => (!!c.field || c.type === 'project' || c.type === 'projectZone') && !!String(c.label ?? '').trim() && !c.disabled)
    .map((c) => {
      const { type, rules } = resolveDataFormat(c.type, c.dataFormat, c.rules);
      return {
        field: fixedFieldOf(type, c.field),
        label: c.label,
        type,
        width: c.width ?? 120,
        visible: c.visible !== false,
        options: c.options,
        required: c.required ?? false,
        rules,
        cross: c.cross,
        dateFormat: c.type === 'date' ? c.dateFormat : undefined,
        defaultValue: c.defaultValue,
      };
    });

/** ColDef 的数值格式 → 公共 dataFormat（非数值列返回 undefined） */
const numberFormatOf = (d: ColDef): FillColumn['dataFormat'] => {
  if (d.type === 'percent') return 'percent';
  if (d.type !== 'number') return undefined;
  return d.rules?.integer ? 'integer' : 'decimal';
};

/** ColDef → FillColumn：回传宿主时还原公共口径（percent 仍以 number + dataFormat 表示） */
export const toFillColumn = (d: ColDef): FillColumn => ({
  field: d.field,
  label: d.label,
  type: (d.type === 'percent' ? 'number' : d.type) as FillColumn['type'],
  dataFormat: numberFormatOf(d),
  required: d.required ?? false,
  options: d.options,
  dateFormat: d.dateFormat,
  width: d.width,
  visible: d.visible,
  rules: d.rules,
  cross: d.cross,
  defaultValue: d.defaultValue,
});

export const toFillColumns = (defs: ColDef[]): FillColumn[] => defs.map(toFillColumn);
