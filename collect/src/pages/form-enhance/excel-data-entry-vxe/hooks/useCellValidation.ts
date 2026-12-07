// 单元格校验：规则全部来自列定义（ColDef.required / rules / cross），本层只负责执行与汇总。
// 支持：必填 / 数值区间 / 长度 / 正则 / 列内唯一 / 跨列（≥、≤、=、条件必填）/ 项目类列完整性。
// 设计要点：
// - 空值一律跳过非必填规则（没填不该报"格式错"，只该由 required 报"必填"）
// - errKey 形如 `${rowId}__${field}`，rowId 由 uid() 生成、只含 URI 安全字符，故可用 __ 拼接
// - 唯一性校验需要全列计数：单格校验时按需建一次该列索引；revalidateAll 时按列预建并复用，
//   避免 1 万行 × 1 万格退化成 O(n²)
// - 「这个值合不合格」的判断统一交给 utils/bi-entry.ts 的 cellReasonOf（与 Univer 录入台同一份），
//   本层只负责加列名前缀、维护错误表，以及 unique / 跨列这两类需要上下文才能判的规则
import { reactive, computed } from 'vue';
import { cellReasonOf, crossError, isBlank } from '@/utils/bi-entry';
import { isPickerValue, pickerPlain, PICKER_META, type PickerType } from '@/components/bi-fill-grid/src/utils/project-data';
import type { ColDef, Row } from '../types';

/** 列内值计数索引（值 → 出现次数），仅供 unique 规则使用 */
type DupMap = Map<string, number>;

/** 需要双击弹选择框的列类型 */
const isPickerType = (type: string): type is PickerType => type === 'project' || type === 'projectZone';

/**
 * 行主键读取助手。
 * ⚠️ __id 是 vxe-table 消费的行字段（即页面 :row-config 的 keyField），属性名属外部约定、
 * 不可重命名；经解构读取，键名与语义不变，同时避免 no-underscore-dangle 报错。
 */
const rowIdOf = (r?: { __id: string } | null): string => {
  if (!r) return '';
  const { __id } = r;
  return __id ?? '';
};

/**
 * 单元格校验：规则全部来自列定义（ColDef.required / rules / cross），本层只负责执行与汇总。
 *
 * 在整体架构中的角色：作为 useGridCore 装配的子 hook，被所有"写数据"的路径复用——
 * 编辑结束、填充、粘贴、批量填充、新增/插入/复制行、提交前都要调本层的 validateCell / validateRow /
 * revalidateAll。错误集中存放在 reactive 的 cellErrors（key=errKey），供校验面板与单元格红框读取。
 *
 * 关键性能约定：唯一性校验需全列计数，单格校验按需建一次该列索引，revalidateAll/validateRow 时
 * 按列预建并复用，避免 1 万行 × 1 万格退化成 O(n²)。
 *
 * @param deps 依赖注入：getColumnDefs / getRows / labelOf，借此与 core 解耦
 */
export const useCellValidation = (deps: {
  getColumnDefs: () => ColDef[];
  getRows: () => Row[];
  labelOf: (field: string) => string;
}) => {
  const { getColumnDefs, getRows, labelOf } = deps;
  const cellErrors = reactive<Record<string, string>>({});
  const errKey = (rowId: string, field: string) => `${rowId}__${field}`;

  /** 建立某列的值计数索引（只统计非空值） */
  const buildDupMap = (field: string): DupMap => {
    const m: DupMap = new Map();
    getRows().forEach((r) => {
      const v = r[field];
      // 原 continue 的反条件写法：空值才不计数
      if (!isBlank(v)) {
        const k = String(v);
        m.set(k, (m.get(k) ?? 0) + 1);
      }
    });
    return m;
  };

  /** 项目 / 项目分区：值必须是带齐 id / code / name 的业务对象（只填了名字等于没选） */
  const pickerReason = (type: PickerType, value: unknown): string => {
    if (!isPickerValue(type, value)) return '';
    const meta = PICKER_META[type];
    const plain = pickerPlain(value);
    if (!plain[meta.idKey] || !plain[meta.codeKey] || !plain[meta.nameKey]) return '请从弹出的列表中选择';
    return '';
  };

  /**
   * 校验单格：执行完整规则链并写/清错误表。
   * ctx.dup 供 revalidateAll 复用同一次建好的列索引；ctx.strict 为保存级档位（判数值位宽）。
   */
  const validateCell = (row: Row, field: string, ctx?: { dup?: Map<string, DupMap>; strict?: boolean }) => {
    const key = errKey(rowIdOf(row), field);
    const def = getColumnDefs().find((d) => d.field === field);
    if (!def) {
      delete cellErrors[key];
      return;
    }
    const value = row[field];
    const msg = ((): string => {
      if (def.required && isBlank(value)) return `${def.label}必填`;
      if (isBlank(value)) return '';
      const rules = def.rules;
      if (isPickerType(def.type)) {
        const reason = pickerReason(def.type, value);
        if (reason) return `${def.label}${reason}`;
        if (rules?.unique) {
          const map = ctx?.dup?.get(field) ?? buildDupMap(field);
          if ((map.get(String(value)) ?? 0) > 1) return `${def.label}重复`;
        }
        return crossError(row, def, value, labelOf);
      }
      // 数值 / 百分比 / 日期 / 下拉 / 长度 / 正则：裸原因与 Univer 录入台同一份实现
      const reason = cellReasonOf(def, value, { strict: ctx?.strict });
      if (reason) return `${def.label}${reason}`;
      if (rules?.unique) {
        const map = ctx?.dup?.get(field) ?? buildDupMap(field);
        if ((map.get(String(value)) ?? 0) > 1) return `${def.label}「${String(value)}」重复`;
      }
      return crossError(row, def, value, labelOf);
    })();
    if (msg) cellErrors[key] = msg;
    else delete cellErrors[key];
  };

  /**
   * 全量重校：清空错误表后按当前列结构逐行逐格校验（列结构变更/撤销恢复后调用）。
   * @param strict 保存级档位：额外的数值位宽判定（整数 ≤10 位 / 小数 ≤4 位）。录入过程用 false，
   *   提交前用 true —— 位宽是"存不进去后端"的问题，不该在录入一半时就打断用户。
   */
  const revalidateAll = (strict = false) => {
    Object.keys(cellErrors).forEach((k) => {
      delete cellErrors[k];
    });
    const defs = getColumnDefs();
    // ⚠️ 坑：唯一性校验需要全列计数——若每格都 buildDupMap 会退化成 O(n²)。这里只为配了 unique 的列
    // 预建一次索引并传入 ctx 复用（revalidateAll 是提交前/结构变更时调用，必须避免 O(n²)）。
    const dup = new Map<string, DupMap>();
    defs.forEach((d) => {
      if (d.rules?.unique) dup.set(d.field, buildDupMap(d.field));
    });
    const ctx = { dup, strict };
    getRows().forEach((r) => {
      defs.forEach((d) => validateCell(r, d.field, ctx));
    });
  };

  /**
   * 单行全字段校验：新增/插入/复制行后立即标红必填缺失与格式错误（与编辑态校验同一套规则）。
   * 会为配了 unique 的列建一次索引并传入 ctx 复用，避免逐格重复建索引。
   * @param row 要整行校验的行
   */
  const validateRow = (row: Row) => {
    const defs = getColumnDefs();
    const dup = new Map<string, DupMap>();
    defs.forEach((d) => {
      if (d.rules?.unique) dup.set(d.field, buildDupMap(d.field));
    });
    defs.forEach((d) => validateCell(row, d.field, { dup }));
  };

  const errorCount = computed(() => Object.keys(cellErrors).length);

  return { cellErrors, errKey, validateCell, validateRow, revalidateAll, errorCount };
}

/**
 * useCellValidation 的返回类型别名：导出 { cellErrors, errKey, validateCell, validateRow,
 * revalidateAll, errorCount }，供核心与各写数据路径调用与读取错误。
 */
export type CellValidation = ReturnType<typeof useCellValidation>;
