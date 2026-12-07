// 列配置抽屉（三套录入台共用）—— 类型契约
// ============================================================================
// 为什么要有这个共享层：
//   三套录入台（vxe / vtable-sheet / Univer）的「点列头配这一列」此前各写了一份 UI：
//   vxe 是 440px 右侧抽屉 + 草稿确定，vtable-sheet 是 640px 居中弹窗 + 保存，
//   Univer 干脆打开全量列列表再滚动定位。同一个动作三种观感、三种提交语义。
//   本目录提供唯一一份抽屉，三套只做「列定义 ⇄ 草稿」的映射。
//
// 契约：
//   - 入参列定义直接用 utils/bi-entry.ts 的 BiColLike（已是三套列模型的公共超集）；
//   - 出参是一份已裁剪（空规则不落盘）的草稿，各引擎整体回写即可；
//   - 引擎能力差异（冻结 / 表头分组 / 列宽）由 caps 控制显隐，
//     不做「按钮在、点了没反应」的假统一。
import type { BiColLike, ColRule, ColType, CrossRule } from '@/utils/bi-entry';

/** 引擎能力开关：决定抽屉里哪些配置项出现 */
export interface ColumnCaps {
  /** 支持冻结列 */
  frozen?: boolean;
  /** 支持多级表头（表头分组） */
  group?: boolean;
  /** 支持手填列宽（px 直生效；按容器等比换算的引擎不要开） */
  width?: boolean;
  /** 支持百分比列（目前仅 Univer 实现；其余引擎不显示该类型 chip） */
  percent?: boolean;
  /** 支持「项目 / 项目分区」内置类型（目前仅 Univer 实现） */
  project?: boolean;
  /** 支持院区类型（默认支持；显式 false 用于已移除院区的引擎，如 Univer） */
  region?: boolean;
  /** 支持编辑物理字段名（默认不显示；Univer 需要直接对接后端字段） */
  field?: boolean;
  /** 是否显示校验规则分区（长度 / 正则 / 整列唯一），默认显示 */
  rules?: boolean;
  /** 是否显示跨列规则分区，默认显示 */
  cross?: boolean;
  /** 是否显示底部「删除该列」区，默认显示 */
  remove?: boolean;
  /** 是否显示「显示」开关，默认显示 */
  visible?: boolean;
  /**
   * 下拉选项是否带「编码」列（名称 ⇄ 编码双列）。
   * 目前只有 vxe 打开：它按 Univer 口径存 `{ code, name }`，单元格存名称、提交换编码；
   * vtable 仍是纯名称数组，不打开即可保持原样。
   */
  optionCode?: boolean;
}

/** 抽屉确认后交给各引擎回写的草稿（空值已裁掉） */
export interface ColumnDraft extends Omit<BiColLike, 'options'> {
  label: string;
  type: ColType;
  required: boolean;
  visible: boolean;
  /** 选项名称（单元格里存的就是它；与 optionCodes 按下标一一对应） */
  options?: string[];
  /** 选项编码（仅 optionCode 能力打开时有值；缺省时各引擎自行生成） */
  optionCodes?: string[];
  rules?: ColRule;
  cross?: CrossRule[];
}

/** 抽屉内部草稿：options / rules / cross 定为必填形态，省去逐处判空 */
export interface DraftState extends ColumnDraft {
  /** 物理字段名草稿（编辑模式初值取原 field；改名由父级按它迁移数据） */
  fieldName: string;
  options: string[];
  optionCodes: string[];
  rules: ColRule;
  cross: CrossRule[];
}

/** 新增模式回传：物理字段名可留空，由引擎按 col_N 规则生成 */
export type ColumnAddDraft = Omit<ColumnDraft, 'field'> & { field?: string };

/** 编辑模式回传：field 是**改名后的**物理字段名，originalField 用于定位原列 */
export type ColumnEditDraft = ColumnDraft & { originalField: string };
