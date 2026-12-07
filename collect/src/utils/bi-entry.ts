/**
 * BI 数据录入 —— 三套录入台（vxe / vtable-sheet / Univer）共用的纯函数
 *
 * 背景：三套实现各自复制了一份「空值判定 / 数值转换 / 日期归一 / 行签名 / 跨列规则」。
 * 同一条口径要在三个目录里改三遍，极易漂移——「数字列空值到底是 null 还是空串」
 * 这类差异就是这么产生的。这里集中定义一次，三套只引用、不再自造。
 *
 * 与本目录其它文件的分工：这里只放**录入台业务语义**的纯函数，
 * 通用日期 / 数值格式化仍走 `utils/date.ts` / `utils/number.ts`。
 *
 * ⚠️ 约定（与三套 schema 一致，改这里等于改三套）：
 *   - 行元信息 rowId / selected / changed / rowNo 不参与校验、导出、统计；
 *   - 日期列**存储恒为 YYYY-MM-DD**，格式串只影响展示；
 *   - 数字列的空值是 null，其余列是空串。
 */

/**
 * 列类型：决定单元格显示与编辑器。三套对齐（vxe 侧尚未实现 percent，仅 Univer 开放）。
 * project / projectZone 是「项目 / 项目分区」内置类型：单元格存名称，同时带 id / code 业务字段；
 * 目前仅在 Univer 录入台的列设置里开放。
 */
export type ColType = 'text' | 'number' | 'select' | 'date' | 'region' | 'percent' | 'project' | 'projectZone';

/** 单列校验规则（声明式）。空值一律跳过，必填由 required 单独判定 */
export interface ColRule {
  /** 数字下限（含） */
  min?: number;
  /** 数字上限（含） */
  max?: number;
  /** 必须为整数 */
  integer?: boolean;
  /** 文本最小长度 */
  minLen?: number;
  /** 文本最大长度 */
  maxLen?: number;
  /** 正则源（不带斜杠），配合 patternMsg 给可读提示 */
  pattern?: string;
  patternMsg?: string;
  /** 值在整列内唯一（工号 / 邮箱等）；空值不参与 */
  unique?: boolean;
}

/** 跨列规则：只做最常用的四种，覆盖「结束日期 ≥ 开始日期」这类需求 */
export type CrossKind = 'gte' | 'lte' | 'eq' | 'requiredIf';

export interface CrossRule {
  kind: CrossKind;
  /** 参照列 field */
  other: string;
  msg?: string;
}

/** 列定义的最小结构：三套各自的列类型都是它的超集，可直接传入 */
export interface BiColLike {
  field: string;
  label: string;
  type: ColType;
  options?: string[];
  required?: boolean;
  rules?: ColRule;
  cross?: CrossRule[];
  visible?: boolean;
  frozen?: boolean;
  width?: number;
  dateFormat?: string;
  group?: string;
}

/** 行数据：元信息 + 任意业务字段 */
export type BiRowLike = Record<string, unknown>;

/** 行元信息字段：不参与校验 / 导出 / 查询 / 统计 */
export const META_FIELDS = ['rowId', 'selected', 'changed', 'rowNo'] as const;

export const isMetaField = (field: string): boolean =>
  (META_FIELDS as readonly string[]).includes(field);

/**
 * 裁剪规则对象：删掉空值项，全空则返回 undefined。
 * 列定义里不留 `rules: {}` 这种空壳——否则「已配置校验规则」的高亮判定会误报，
 * 导出/存模板也会多出一堆无意义字段。三套录入台的列配置抽屉统一走这里。
 */
export const compactRules = (r?: ColRule): ColRule | undefined => {
  if (!r) {
    return undefined;
  }
  const out: ColRule = {};
  if (r.min !== undefined && r.min !== null) {
    out.min = r.min;
  }
  if (r.max !== undefined && r.max !== null) {
    out.max = r.max;
  }
  if (r.integer) {
    out.integer = true;
  }
  if (r.minLen !== undefined && r.minLen !== null) {
    out.minLen = r.minLen;
  }
  if (r.maxLen !== undefined && r.maxLen !== null) {
    out.maxLen = r.maxLen;
  }
  if (r.pattern) {
    out.pattern = r.pattern;
  }
  if (r.patternMsg) {
    out.patternMsg = r.patternMsg;
  }
  if (r.unique) {
    out.unique = true;
  }
  return Object.keys(out).length ? out : undefined;
};

export const DEFAULT_DATE_FORMAT = 'YYYY-MM-DD';

/**
 * 日期格式白名单：列配置只允许这三档（口径对齐 hlms 数据填报），精度依次为 日 / 月 / 年。
 * 存储一律保留该档的标准写法（YYYY-MM-DD / YYYY-MM / YYYY），不做时区或序列号换算。
 *
 * ⚠️ 三套录入台共用这一份：以前 Univer 自己定义、vxe 只有 YYYY-MM-DD 硬编码、
 * vtable 用共享抽屉的五档自由文本 —— 同一条「日期列接受什么写法」在三个页面有三种答案。
 */
export const DATE_FORMATS = ['YYYY-MM-DD', 'YYYY-MM', 'YYYY'] as const;
export type DateFormat = (typeof DATE_FORMATS)[number];

export const DATE_FORMAT_PATTERN: Record<DateFormat, RegExp> = {
  'YYYY-MM-DD': /^\d{4}-\d{2}-\d{2}$/,
  'YYYY-MM': /^\d{4}-\d{2}$/,
  YYYY: /^\d{4}$/,
};

/** 默认档位（年-月-日）的正则；历史上以 DATE_PATTERN 暴露，保留别名避免调用方失效 */
export const DATE_PATTERN = DATE_FORMAT_PATTERN['YYYY-MM-DD'];

/** 是否为白名单内档位 */
export const isDateFormat = (fmt: unknown): fmt is DateFormat =>
  typeof fmt === 'string' && (DATE_FORMATS as readonly string[]).includes(fmt);

/** 取列的有效日期档位：非法 / 未配置一律回退默认档（配置非法由列校验单独报错） */
export const dateFormatOf = (d: { dateFormat?: string }): DateFormat =>
  isDateFormat(d.dateFormat) ? d.dateFormat : 'YYYY-MM-DD';

/** 取列对应的日期正则 */
export const datePatternOf = (d: { dateFormat?: string }): RegExp => DATE_FORMAT_PATTERN[dateFormatOf(d)];

/** 文本单元格硬上限（口径对齐 hlms 数据填报）：与可选的 rules.maxLen 并存，取更严的一侧 */
export const MAX_TEXT_LENGTH = 512;

/** 下拉选项约束：最多 50 项；编码 1~20 位字母 / 数字 / 下划线 */
export const MAX_OPTION_COUNT = 50;
export const OPTION_CODE_PATTERN = /^[A-Za-z0-9_]{1,20}$/;

export const pad2 = (n: number): string => String(n).padStart(2, '0');

/** Date → YYYY-MM-DD（取本地年月日：xlsx 的 cellDates 用本地时区构造 Date） */
export const formatDate = (d: Date): string =>
  `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;

/** 年月日是否真实存在（挡掉 2026-02-30 这类） */
const isRealYmd = (y: number, mo: number, d: number): boolean => {
  if (mo < 1 || mo > 12 || d < 1 || d > 31) {
    return false;
  }
  const dt = new Date(y, mo - 1, d);
  return dt.getFullYear() === y && dt.getMonth() === mo - 1 && dt.getDate() === d;
};

/** 严格校验：YYYY-MM-DD 且真实存在 */
export const isRealDate = (s: string): boolean => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s ?? ''));
  if (!m) {
    return false;
  }
  return isRealYmd(Number(m[1]), Number(m[2]), Number(m[3]));
};

/**
 * 宽松日期归一化：接受 2024-01-05 / 2024/1/5 / 2024年1月5日，统一为 YYYY-MM-DD。
 * 含闰年与月份天数校验，无法解析返回 null（由调用方跳过并提示）。
 */
export const normalizeDate = (raw: string): string | null => {
  const m = /^(\d{4})[-/年](\d{1,2})[-/月](\d{1,2})日?$/.exec(raw);
  if (!m) {
    return null;
  }
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  return isRealYmd(y, mo, d) ? `${y}-${pad2(mo)}-${pad2(d)}` : null;
};

/**
 * 按列档位归一日期文本：识别成功返回该档标准写法，失败返回 null。
 * 与 normalizeDate 的区别：后者恒产出 YYYY-MM-DD，
 * 这里要按列配置保留精度（年 / 年月 / 年月日），否则「YYYY」档会被补成 1 月 1 日。
 */
export const normalizeDateByFormat = (raw: string, d: { dateFormat?: string }): string | null => {
  const fmt = dateFormatOf(d);
  const text = String(raw ?? '').trim();
  if (DATE_FORMAT_PATTERN[fmt].test(text)) {
    return text;
  }
  if (fmt === 'YYYY') {
    const m = /^(\d{4})年?$/.exec(text);
    return m ? m[1] : null;
  }
  if (fmt === 'YYYY-MM') {
    const m = /^(\d{4})[-/年](\d{1,2})月?$/.exec(text);
    return m ? `${m[1]}-${pad2(Number(m[2]))}` : null;
  }
  return normalizeDate(text);
};

/** 按格式串渲染日期（只替换 YYYY / MM / DD 令牌，非规范值原样返回） */
export const renderDate = (value: unknown, fmt?: string): string => {
  const s = String(value ?? '');
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) {
    return s;
  }
  return (fmt || DEFAULT_DATE_FORMAT).replace(/YYYY/g, m[1]).replace(/MM/g, m[2]).replace(/DD/g, m[3]);
};

export const round2 = (n: number): number => Number(n.toFixed(2));

/** 时间戳名（导出文件名用）：YYYYMMDD_HHMMSS */
export const tsName = (): string => {
  const d = new Date();
  const p = (v: number): string => String(v).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
};

/** 取有效数值：空值与不可转数的值返回 null */
export const numOf = (v: unknown): number | null => {
  if (v === null || v === undefined || v === '') {
    return null;
  }
  const n = Number(v);
  return Number.isNaN(n) ? null : n;
};

/** 空值判定：null / undefined / 空串都算「没填」 */
export const isBlank = (v: unknown): boolean => v === null || v === undefined || v === '';

/**
 * 百分比列输入归一：单元格里存的就是展示文本 `xxx%`（所见即所得，再次编辑也是基于它）。
 *   - 带 % → 去首尾空格原样保留；
 *   - 不带 % 且是数值 → ×100 后拼 %（输入 12 → 1200%，输入 0.12 → 12%）；
 *   - 不带 % 又不是数值 → 原样交出去，由校验报「需为百分比」。
 */
export const normalizePercentInput = (raw: unknown): string => {
  if (isBlank(raw)) return '';
  const s = String(raw).trim();
  if (s.endsWith('%')) return s;
  const n = Number(s);
  return Number.isNaN(n) ? s : `${round2(n * 100)}%`;
};

/** 百分比列读回数值：'12%' → 12；格式不符返回 null（空值由 required 负责） */
export const percentNumber = (raw: unknown): number | null => {
  if (isBlank(raw)) return null;
  const s = String(raw).trim();
  if (!s.endsWith('%')) return null;
  const n = Number(s.slice(0, -1));
  return Number.isNaN(n) ? null : n;
};

/** 按列类型给空值：数字 → null，其余 → 空串 */
export const emptyValueFor = (col: { type: ColType }): unknown => (col.type === 'number' ? null : '');

/* ===================== 单格值校验（三套录入台共用） ===================== */
/*
 * 这里是「一个格子的值是否合格」的唯一实现：Univer 的实时标红 / 保存校验 / 粘贴校验，
 * 以及 vxe 的同一批入口，全部调它，只由调用方决定是否需要 stricter 的档位。
 * 返回**裸原因**（不含列名），列名由调用方拼 —— 错误文案的组装口径留给各引擎。
 */

/** 正则缓存：逐列校验与粘贴校验共用同一份编译结果 */
const reCache = new Map<string, RegExp | null>();
export const reOf = (src: string): RegExp | null => {
  if (reCache.has(src)) {
    return reCache.get(src) ?? null;
  }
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
  if (!matched) {
    return raw;
  }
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
  if (!/^\d+(\.\d+)?$/.test(text)) {
    return '';
  }
  const [intRaw, fracRaw = ''] = text.split('.');
  const intLen = intRaw.replace(/^0+/, '').length;
  const fracLen = fracRaw.replace(/0+$/, '').length;
  if (intLen > MAX_INT_DIGITS) {
    return `整数位最多 ${MAX_INT_DIGITS} 位`;
  }
  if (fracLen > MAX_DECIMAL_DIGITS) {
    return `小数位最多 ${MAX_DECIMAL_DIGITS} 位`;
  }
  return '';
};

/** 下拉选项（名称 ⇄ 编码）：options 为 `{ code, name }` 的引擎传它，纯字符串数组的引擎可不传 */
export interface OptionPair {
  code: string;
  name: string;
}

/** 校验所需的列信息（各引擎的列定义都是它的超集） */
export interface CellRuleLike {
  type: ColType;
  rules?: ColRule;
  /** 下拉选项：名称用于展示与比对，编码同样算合法输入 */
  options?: OptionPair[];
  /** 日期档位（白名单内） */
  dateFormat?: string;
}

/** 候选值判定：名称或编码都算合法 */
const isOptionHit = (list: OptionPair[], value: unknown): boolean => {
  const text = String(value);
  return list.some((o) => o.name === text || o.code === text);
};

/**
 * 单格值的裸校验原因（不含列名）：逐列校验与粘贴校验共用。
 *   - strict：保存级，额外判数值位宽（整数 ≤10 位 / 小数 ≤4 位）；
 *   - looseDate：粘贴宽进口径，额外接受 2024/3/1 这类写法。
 */
export const cellReasonOf = (
  d: CellRuleLike,
  value: unknown,
  options: { strict?: boolean; looseDate?: boolean } = {},
): string => {
  const text = String(value);
  if (d.type === 'number') {
    const n = Number(value);
    if (Number.isNaN(n)) {
      return '需为数值';
    }
    if (d.rules?.integer && !Number.isInteger(n)) {
      return '需为整数';
    }
    if (d.rules?.min !== undefined && n < d.rules.min) {
      return `不能小于 ${d.rules.min}`;
    }
    if (d.rules?.max !== undefined && n > d.rules.max) {
      return `不能大于 ${d.rules.max}`;
    }
    return options.strict ? precisionReason(value) : '';
  }
  if (d.type === 'percent') {
    const n = percentNumber(value);
    if (n === null) {
      return '需为百分比（如 12%）';
    }
    if (d.rules?.min !== undefined && n < d.rules.min) {
      return `不能小于 ${d.rules.min}%`;
    }
    if (d.rules?.max !== undefined && n > d.rules.max) {
      return `不能大于 ${d.rules.max}%`;
    }
    return options.strict ? precisionReason(value) : '';
  }
  if (d.type === 'date') {
    const fmt = dateFormatOf(d);
    if (DATE_FORMAT_PATTERN[fmt].test(text)) {
      return '';
    }
    if (options.looseDate && normalizeDateByFormat(text, d)) {
      return '';
    }
    return `格式应为 ${fmt}`;
  }
  if (d.type === 'select' && d.options?.length && !isOptionHit(d.options, value)) {
    return `「${text}」不在可选项中`;
  }
  if (d.type === 'text' && text.length > MAX_TEXT_LENGTH) {
    return `最多 ${MAX_TEXT_LENGTH} 个字符`;
  }
  if (d.rules?.minLen !== undefined && text.length < d.rules.minLen) {
    return `至少 ${d.rules.minLen} 个字符`;
  }
  if (d.rules?.maxLen !== undefined && text.length > d.rules.maxLen) {
    return `最多 ${d.rules.maxLen} 个字符`;
  }
  if (d.rules?.pattern) {
    const re = reOf(d.rules.pattern);
    if (re && !re.test(text)) {
      return d.rules.patternMsg || '格式不正确';
    }
  }
  return '';
};

/** 行拷贝（值都是标量，浅拷贝一层即够） */
export const cloneRows = <T extends BiRowLike>(rows: readonly T[]): T[] => rows.map((r) => ({ ...r }));

/**
 * 单元格值的稳定签名。
 * 院区这类列的值是结构化对象，直接 String(v) 会退化成 "[object Object]"，
 * 导致去重 / 脏行比对把不同的院区误判为同一行，故对象值统一序列化成 JSON。
 */
export const sigValueOf = (v: unknown): string => {
  if (v === null || v === undefined) return '';
  if (typeof v !== 'object') return String(v);
  try {
    return JSON.stringify(v);
  } catch {
    return String(v);
  }
};

/** 行的业务字段签名（去重 / 判空用；不含元信息）。分隔符用 \u0001 避开常见输入字符 */
export const rowSignature = (cols: readonly { field: string }[], row: BiRowLike): string =>
  cols.map((c) => sigValueOf(row[c.field])).join('\u0001');

/** 整行业务列是否全空 */
export const rowIsEmpty = (cols: readonly { field: string }[], row: BiRowLike): boolean =>
  cols.every((c) => isBlank(row[c.field]));

/**
 * 跨列规则判定：返回错误消息，空串表示通过。
 *
 * ⚠️ 空值一律跳过——空值的合法性由 required 负责，否则「两列都没填」也会弹错，
 * 用户会以为系统坏了。三种比较里数字优先按数值比，其余按字符串比
 * （YYYY-MM-DD 定长格式可直接比较，不必先转 Date）。
 */
export const crossError = (
  record: BiRowLike,
  def: { type: ColType; label: string; cross?: CrossRule[] },
  value: unknown,
  labelOf: (field: string) => string,
): string => {
  const rules = def.cross ?? [];
  for (let i = 0; i < rules.length; i += 1) {
    const c = rules[i];
    const otherVal = record[c.other];
    const otherLabel = labelOf(c.other);
    if (c.kind === 'requiredIf') {
      if (!isBlank(otherVal) && isBlank(value)) {
        return c.msg || `${def.label}为必填（${otherLabel}已填）`;
      }
    } else if (!isBlank(value) && !isBlank(otherVal)) {
      if (c.kind === 'eq') {
        if (String(value) !== String(otherVal)) {
          return c.msg || `${def.label}需与${otherLabel}一致`;
        }
      } else {
        const a = Number(value);
        const b = Number(otherVal);
        const numeric = !Number.isNaN(a) && !Number.isNaN(b)
          && String(value).trim() !== '' && String(otherVal).trim() !== '';
        const cmp = numeric ? a - b : String(value).localeCompare(String(otherVal));
        if (c.kind === 'gte' && cmp < 0) {
          return c.msg || `${def.label}不能早于/小于${otherLabel}`;
        }
        if (c.kind === 'lte' && cmp > 0) {
          return c.msg || `${def.label}不能晚于/大于${otherLabel}`;
        }
      }
    }
  }
  return '';
};
