// BI 填报表格（bi-fill-grid）—— 对外公共契约
// ============================================================================
// 本文件只描述"宿主能看到什么"：列定义、行数据、错误、权限、选区、方法与事件载荷。
// 内部实现（ColDef / Univer 装配 / 校验引擎）不下发到这里，避免宿主依赖内部细节。
// ============================================================================
import type { ColRule, CrossRule } from '@/utils/bi-entry';

/** 列类型公共契约：六类（region / percent 仅为内部兼容保留，不在列设置里出现） */
export type FillColumnType = 'text' | 'number' | 'date' | 'select' | 'project' | 'projectZone';

/** 数值列展示格式：整数 / 普通数值 / 百分比（百分比由宿主换算比值） */
export type FillNumberFormat = 'integer' | 'decimal' | 'percent';

/** 下拉选项：名称用于展示，编码用于对外提交；编码必填唯一，限 50 项 */
export interface FillOption {
  code: string;
  name: string;
}

/** 列定义：完全按宿主传入渲染，组件不补列、不重排 */
export interface FillColumn {
  /** 物理字段名（数据键） */
  field: string;
  /** 列名（展示） */
  label: string;
  type: FillColumnType;
  /** 数值列格式；缺省按普通数值处理 */
  dataFormat?: FillNumberFormat;
  /** 是否必填（等价于 rules.required 的便捷写法） */
  required?: boolean;
  /** 下拉列选项（展示名称 + 提交编码） */
  options?: FillOption[];
  /** 日期列展示格式 */
  dateFormat?: string;
  /** 列宽（px），缺省 120 */
  width?: number;
  /** 是否可见（隐藏列保留数据） */
  visible?: boolean;
  /** 已停用列：不渲染 */
  disabled?: boolean;
  /** 默认值（仅列配置回显用，新增行不预填） */
  defaultValue?: unknown;
  rules?: ColRule;
  cross?: CrossRule[];
}

/** 一条填报行：业务字段平铺 + 稳定行标识 */
export type FillRow = Record<string, unknown> & { rowId: string };

/** getData 入参：validOnly=true 只取有效行（提交），false 取全量（草稿） */
export interface FillGetDataOptions {
  validOnly?: boolean;
}

/** 统一错误结构：组件内部按 rowId ⇄ 行号换算定位 */
export interface FillError {
  rowId: string;
  fieldId: string;
  message: string;
}

/** 校验结果：valid 为 false 时 firstError 必不为空 */
export interface FillValidationResult {
  valid: boolean;
  errors: FillError[];
  firstError: FillError | null;
}

/**
 * 形态（四态模型，口径对齐 hlms 数据填报）。
 * 每个形态对应唯一的可编辑组合，权限由形态派生，不再让宿主自行组合开关：
 *   - create：设计表单，列可增删改（含类型与物理字段名），单元格不可录入；
 *   - edit：编辑已发布表单，列可增删，已有列的类型与物理字段名由 lockColumnType 锁定，单元格不可录入；
 *   - fill：填报，单元格可录入、可增删行，不可打开列设置；
 *   - view：预览 / 详情，全只读。
 * 需要「既能录入又能改结构」这类非常规组合时，用下方 editable / structureEditable 显式覆盖。
 */
export type FillGridMode = 'create' | 'edit' | 'fill' | 'view';

export interface FillPermissions {
  editable?: boolean;
  structureEditable?: boolean;
  /** 已发布表单锁定列类型与物理字段名 */
  lockColumnType?: boolean;
}

/**
 * 形态 → 权限的派生规则（供宿主与组件共用同一份口径）。
 * 显式开关（FillPermissions 的 editable / structureEditable）优先于这里的结果。
 */
export const modePermissions = (mode: FillGridMode): Required<Omit<FillPermissions, 'lockColumnType'>> => ({
  editable: mode === 'fill',
  structureEditable: mode === 'create' || mode === 'edit',
});

/** 选区快照 */
export interface FillSelection {
  a1: string;
  rows: number;
  cols: number;
  values: unknown[][];
}

/** 双击单元格载荷 */
export interface FillCellDblClickPayload {
  row: number;
  col: number;
  column: FillColumn | null;
}

/** 粘贴被拒载荷（组件不弹提示，由宿主决定展示方式） */
export interface FillPasteRejectedPayload {
  reason: 'out-of-range' | 'header' | 'picker' | 'invalid';
  /** 首个非法格（0-based，含表头偏移） */
  row: number;
  col: number;
  fieldId: string;
  message: string;
}

/** 对外方法契约（能力随实现阶段逐步补齐，签名一次定清） */
export interface FillGridApi {
  getColumns(): FillColumn[];
  getData(options?: FillGetDataOptions): FillRow[];
  setColumns(columns: FillColumn[]): void;
  setData(rows: FillRow[], options?: { resetRowId?: boolean }): void;
  validateRows(): FillValidationResult;
  validateColumns(): FillValidationResult;
  setErrors(errors: FillError[]): void;
  clearErrors(): void;
  getErrors(): FillError[];
  setMode(mode: FillGridMode): void;
  setPermissions(permissions: FillPermissions): void;
  focusCell(row: number, col: number): void;
  getSelection(): FillSelection | null;
  /**
   * 结束单元格编辑并提交当前输入。
   * 宿主在保存 / 提交前必须先 await 它再 getData()，否则「编辑框仍聚焦时点保存」会取到上一次的值。
   */
  endEditing(): Promise<void>;
  /**
   * 打开「新增列」列设置抽屉。
   * @param insertAt 插入下标（0 起，对应列定义顺序）；缺省追加到末尾
   *
   * 表头右键「插入列」走的是直接落一列默认文本列的快路径，不弹抽屉；
   * 需要在新增时就配好列名 / 类型 / 选项时调这个。
   */
  openAddColumn(insertAt?: number | null): void;
  reset(): void;
  destroy(): void;
}
