// 数据操作：行（追加 / 上方插入 / 下方插入 / 删除选中）/ 列（新增 / 插入 / 默认列 / 删除）/
// 列结构校验 / 提交保存（结束编辑 → 全量复校验 → 红框 + 跳首个错误）
// 与 Univer 录入台对齐：结构操作的入口口径（右键菜单 + 工具栏）与拒绝原因一致。
import { ref, computed, nextTick } from 'vue';
import type { Ref } from 'vue';
import { ElMessage } from 'element-plus';
import type { GridCore } from './useGridCore';
import type { GridScroll } from './useGridScroll';
import type { CellSelection } from './useCellSelection';
import {
  DATE_FORMATS,
  MAX_OPTION_COUNT,
  OPTION_CODE_PATTERN,
  compactRules,
  emptyValueFor,
  isDateFormat,
  type ColType,
  type ColRule,
} from '@/utils/bi-entry';
import { type ColDef, type FillOption, typeLabel, toOptions } from '../types';
import { aggregateCells } from './aggregate';

/**
 * 行主键 / 脏标记访问助手。
 * ⚠️ __id / __dirty 是 vxe-table 消费的行字段（__id 即页面 :row-config 的 keyField），
 * 属性名属外部约定、不可重命名；经解构读取、Object.assign 写入，键名与语义不变，
 * 同时避免 no-underscore-dangle 报错。
 */
const rowIdOf = (r?: { __id: string } | null): string => {
  if (!r) return '';
  const { __id } = r;
  return __id ?? '';
};
const markDirty = (r: { __dirty: boolean }): void => {
  Object.assign(r, { __dirty: true });
};
const clearDirty = (r: { __dirty: boolean }): void => {
  Object.assign(r, { __dirty: false });
};

/** 业务列上限：与 Univer 录入台一致（100 列），禁止静默截断 */
export const MAX_FILL_COLUMNS = 100;

/** 新增列的默认宽度 */
const NEW_COL_WIDTH = 120;

/** 列配置草稿（列设置抽屉回传） */
export interface ColumnInput {
  label: string;
  type: ColType;
  required?: boolean;
  visible?: boolean;
  options?: FillOption[];
  rules?: ColRule;
  dateFormat?: string;
  frozen?: boolean;
  group?: string;
}

/** 结构操作结果：调用方据此提示，操作层不弹全局消息 */
export interface OpResult {
  ok: boolean;
  message?: string;
}

/** 结构校验结果（与单元格校验的错误结构分开：这里没有行） */
export interface ColumnIssue {
  field: string;
  message: string;
}

/**
 * 把数值范围并入列规则：null / undefined 表示「不限制」，并显式删除旧值。
 * 范围走独立入参而不是塞进 rules，是为了让「清空范围」有明确的删除语义
 * （对象展开里 undefined 不会删除键，直接覆盖 rules 又会冲掉 unique / pattern 等其它规则）。
 */
export const withRange = (rules: ColRule | undefined, min?: number | null, max?: number | null): ColRule | undefined => {
  const next: ColRule = { ...(rules ?? {}) };
  if (min === null || min === undefined) delete next.min;
  else next.min = min;
  if (max === null || max === undefined) delete next.max;
  else next.max = max;
  return compactRules(next);
};

/**
 * 数据操作层：行 / 列结构操作 + 列结构校验 + 提交。
 *
 * 在整体架构中的角色：所有"批量作用域"收敛到 useCellSelection 的框选矩形
 * （selectionCount / selectionStats），本层是框选区域的消费方。写数据前统一
 * `snap()` 入撤销栈，并负责把"列结构变更 / 数据变动"后的全量重校（revalidateAll）串起来。
 *
 * @param core  核心状态实例
 * @param tableRef vxe 实例（scrollToRow 定位 / clearEdit 结束编辑）
 * @param scroll 滚动定位实例（scrollToCell 供校验跳转）
 * @param sel   自研选区状态机（框选用作域来源）
 */
export const useGridOps = (
  core: GridCore,
  tableRef: Ref<any>,
  scroll: GridScroll,
  sel: CellSelection,
) => {
  const snap = () => core.pushSnapshot(core.snapshotNow());

  // ===================== 框选选区统计 =====================
  /** 选区单元格总数（行跨度 × 列跨度）：工具条批量按钮禁用态判据 */
  const selectionCount = computed(() => {
    const rect = sel.selRect.value;
    return rect ? (rect.bottomIdx - rect.topIdx + 1) * (rect.rightIdx - rect.leftIdx + 1) : 0;
  });
  /** 选区覆盖的行数：插入 / 删除行的数量基准 */
  const selectedRowCount = computed(() => {
    const rect = sel.selRect.value;
    return rect ? rect.bottomIdx - rect.topIdx + 1 : 1;
  });
  // 状态栏统计：选区内数字格聚合（count/sum/avg/min/max）。仅统计数字列，无数值格时返回 null。
  const selectionStats = computed(() => {
    const rect = sel.selRect.value;
    if (!rect) return null;
    const numFields = new Set(core.columnDefs.value.filter((d) => d.type === 'number').map((d) => d.field));
    const fields = sel.rectFields(rect).filter((f) => numFields.has(f));
    if (!fields.length) return null;
    return aggregateCells(sel.rectRows(rect), fields);
  });

  // ===================== 行定位 =====================
  // ⚠️ 坑：定位到指定行——scrollToRow 依赖 vxe 内部行高偏移（oTop），数据变更当轮该偏移尚未重算、拿到 0 会静默失败，
  // 且其自带的 350ms 兜底重滚在 show-overflow（isAllOverflow）下会被跳过——故在此短周期重试直至生效
  // （行已可见后再调是无害的空操作；若行被查询条件过滤掉，重试自然全部落空）
  const locateRow = (row: any) => {
    const locate = (tries = 0) => {
      tableRef.value?.scrollToRow?.(row);
      if (tries < 10) setTimeout(() => locate(tries + 1), 50);
    };
    nextTick(locate);
  };

  // ===================== 行操作 =====================
  /** 追加一行并滚入可视区；返回新行（键盘层 Tab 到末行末尾时用它续录） */
  const addRow = () => {
    snap();
    const row = core.makeRow();
    markDirty(row);
    core.validateRow(row);
    core.allRows.value.push(row);
    core.bumpData();
    locateRow(row);
    return row;
  };

  /**
   * 在选区上方 / 下方插入行：数量跟随选区行数（Excel 语义：选中几行就插几行）。
   * 无选区时按 1 行处理，插到末尾。
   * @param where 'above' 插到选区顶行之前；'below' 插到最后一行之后
   */
  const insertRows = (where: 'above' | 'below'): number => {
    const rect = sel.selRect.value;
    const rows = core.processedRows.value;
    const count = Math.max(1, rect ? rect.bottomIdx - rect.topIdx + 1 : 1);
    // 锚定在「全部行」里的物理下标：选区下标是 processedRows 的，插入要落到 allRows
    const anchorRow = rect ? rows[where === 'above' ? rect.topIdx : rect.bottomIdx] : rows[rows.length - 1];
    const anchorId = rowIdOf(anchorRow);
    const allIdx = anchorId ? core.allRows.value.findIndex((r) => rowIdOf(r) === anchorId) : -1;
    let at = core.allRows.value.length;
    if (allIdx >= 0) at = where === 'above' ? allIdx : allIdx + 1;
    snap();
    const created = Array.from({ length: count }, () => {
      const row = core.makeRow();
      markDirty(row);
      return row;
    });
    core.allRows.value.splice(at, 0, ...created);
    created.forEach((r) => core.validateRow(r));
    core.bumpData();
    locateRow(created[0]);
    return count;
  };

  /** 删除选区覆盖的所有行（按 rowId 定位，避免下标漂移）；返回删除条数 */
  const deleteSelectedRows = (): number => {
    const rect = sel.selRect.value;
    if (!rect) {
      // 没有框选时删当前单元格所在行（右键菜单会先把当前格设为锚点）
      const cur = core.currentCell.value;
      if (!cur) return 0;
      const id = rowIdOf(cur.row);
      snap();
      core.allRows.value = core.allRows.value.filter((r) => rowIdOf(r) !== id);
      core.bumpData();
      return 1;
    }
    const ids = new Set(sel.rectRows(rect).map((r: any) => rowIdOf(r)));
    snap();
    const before = core.allRows.value.length;
    core.allRows.value = core.allRows.value.filter((r) => !ids.has(rowIdOf(r)));
    core.bumpData();
    return before - core.allRows.value.length;
  };

  // ===================== 列操作 =====================
  const columnDrawerVisible = ref(false);
  /** 抽屉形态：新增（insertAt 有值/undefined）还是改某一列 */
  const columnDrawerField = ref('');
  const columnDrawerAdd = ref(false);
  const columnInsertAt = ref<number | null>(null);
  /** 新增模式预填的物理字段名（vxe 的 field 由系统按 col_N 生成，不给用户填） */
  const columnNextField = ref('');

  /** 下一个可用的物理字段名（vxe 的 field 只作数据键，不对外暴露） */
  const nextFieldName = (): string => {
    const taken = new Set(core.columnDefs.value.map((d) => d.field));
    let n = core.columnDefs.value.length + 1;
    while (taken.has(`col_${n}`)) n += 1;
    return `col_${n}`;
  };

  /** 打开「改这一列」的抽屉 */
  const openColumnConfig = (field: string) => {
    columnDrawerAdd.value = false;
    columnDrawerField.value = field;
    columnInsertAt.value = null;
    columnNextField.value = '';
    columnDrawerVisible.value = true;
  };

  /**
   * 打开「新增列」抽屉。
   * @param insertAt 插入下标（可见列下标，0 起）；缺省追加到末尾
   */
  const openAddColumn = (insertAt?: number | null) => {
    columnDrawerAdd.value = true;
    columnDrawerField.value = '';
    columnInsertAt.value = insertAt ?? null;
    columnNextField.value = nextFieldName();
    columnDrawerVisible.value = true;
  };

  /** 按草稿造一个列定义 */
  const buildColDef = (input: ColumnInput, field: string, prev?: ColDef): ColDef => {
    const def: ColDef = {
      field,
      label: input.label.trim(),
      type: input.type,
      required: input.required ?? false,
      visible: input.visible !== false,
      width: prev?.width ?? NEW_COL_WIDTH,
      frozen: input.frozen ?? prev?.frozen ?? false,
      group: input.group,
      options: input.type === 'select' ? input.options : undefined,
      rules: input.type === 'date' ? input.rules : withRange(input.rules),
      dateFormat: input.type === 'date' ? input.dateFormat : undefined,
    };
    return def;
  };

  /**
   * 插入一列（新增 / 右键快速插入共用一条链路）。
   * @param index 可见列下标（0 起）；< 0 或超出范围表示追加到末尾
   */
  const insertColumnAt = (index: number, input: ColumnInput): OpResult => {
    const label = input.label.trim();
    if (!label) return { ok: false, message: '请输入列名' };
    if (core.columnDefs.value.length >= MAX_FILL_COLUMNS) {
      return { ok: false, message: `列数已达上限 ${MAX_FILL_COLUMNS}，无法继续新增` };
    }
    if ((input.type === 'project' || input.type === 'projectZone')
      && core.columnDefs.value.some((d) => d.type === input.type)) {
      return { ok: false, message: `已存在${typeLabel[input.type]}列，不能重复添加` };
    }
    snap();
    const vis = core.columnDefs.value.filter((d) => d.visible);
    // 可见列下标 → 全量列下标（隐藏列也参与排序，插完仍是用户看到的位置）
    const anchor = vis[Math.max(0, Math.min(index, vis.length - 1))];
    const allIdx = anchor ? core.columnDefs.value.findIndex((d) => d.field === anchor.field) : -1;
    let at = core.columnDefs.value.length;
    if (index >= 0 && allIdx >= 0) at = index >= vis.length ? allIdx + 1 : allIdx;
    const field = nextFieldName();
    const def = buildColDef(input, field);
    const next = core.columnDefs.value.slice();
    next.splice(at, 0, def);
    core.columnDefs.value = next;
    // 回填空值而非预选首项：与 emptyValueFor / 新增行语义一致（预选会掩盖"未填写"）
    core.allRows.value.forEach((r) => {
      r[field] = emptyValueFor(def);
      if (def.required) core.validateCell(r, field);
    });
    core.bumpData();
    return { ok: true, message: `已新增列「${label}」` };
  };

  /** 新增列：追加到末尾 */
  const addColumn = (input: ColumnInput): OpResult => insertColumnAt(-1, input);

  /**
   * 表头右键「插入列」：直接插一列默认文本列，不弹列设置抽屉。
   *
   * 右键是快速结构操作，列名用占位（`新列N`）即可 —— 用户随后点表头打开列设置改名 / 改类型。
   * 真实失败只剩「列数已达上限」（占位列名撞名会自动顺延，文本类型也不占项目 / 分区槽位）。
   */
  const insertDefaultColumn = (index: number): OpResult => {
    const used = new Set(core.columnDefs.value.map((d) => d.label));
    let seq = core.columnDefs.value.length + 1;
    while (used.has(`新列${seq}`)) seq += 1;
    return insertColumnAt(index, { label: `新列${seq}`, type: 'text' });
  };

  /**
   * 改列定义（名称 / 类型 / 必填 / 选项 / 可见性 / 冻结 / 分组 / 日期档）。宽度沿用原值。
   * 改类型时需要把旧值按新类型归一，否则整列会留着一堆"旧类型格式"的脏值。
   */
  const updateColumn = (field: string, input: ColumnInput): OpResult => {
    const prev = core.columnDefs.value.find((d) => d.field === field);
    if (!prev) return { ok: false, message: '列不存在' };
    if ((input.type === 'project' || input.type === 'projectZone') && input.type !== prev.type
      && core.columnDefs.value.some((d) => d.type === input.type)) {
      return { ok: false, message: `已存在${typeLabel[input.type]}列，不能重复设置` };
    }
    snap();
    const nextDef = buildColDef(input, field, prev);
    // 类型变了：旧值不再符合新类型，按新列的空值重置（与 Univer 改列口径一致）
    const typeChanged = nextDef.type !== prev.type;
    core.columnDefs.value = core.columnDefs.value.map((d) => (d.field === field ? nextDef : d));
    if (typeChanged) {
      core.allRows.value.forEach((r) => {
        r[field] = emptyValueFor(nextDef);
      });
    }
    // 下拉选项被删掉后，已填值不能留「已不存在的选项」；只在选项集合真的变了才清理
    const prevNames = (prev.options ?? []).map((o) => o.name);
    const nextNames = (nextDef.options ?? []).map((o) => o.name);
    if (nextDef.type === 'select' && JSON.stringify(prevNames) !== JSON.stringify(nextNames)) {
      const allowed = new Set(nextNames);
      core.allRows.value.forEach((r) => {
        const v = r[field];
        if (v !== '' && v !== null && v !== undefined && !allowed.has(String(v))) {
          r[field] = '';
        }
      });
    }
    core.revalidateAll();
    core.bumpData();
    return { ok: true, message: `已更新列「${nextDef.label}」` };
  };

  /**
   * 删除一列：从 columnDefs 移除定义、从所有行删除该字段、清除相关错误标记与筛选状态。
   * @param field 要删除的字段
   */
  const removeCol = (field: string): OpResult => {
    const def = core.columnDefs.value.find((d) => d.field === field);
    if (!def) return { ok: false, message: '列不存在' };
    snap();
    core.columnDefs.value = core.columnDefs.value.filter((c) => c.field !== field);
    core.allRows.value.forEach((r) => {
      delete r[field];
    });
    Object.keys(core.cellErrors).forEach((k) => {
      if (k.endsWith(`__${field}`)) delete core.cellErrors[k];
    });
    core.removeColumnFilter(field);
    core.removeFieldSort(field);
    core.bumpData();
    return { ok: true, message: '已删除该列' };
  };

  // ===================== 列结构校验 =====================
  /**
   * 列结构校验（口径对齐 Univer 录入台 / hlms 数据填报）：
   * 列数上限、列名非空、数值范围 min≤max、日期档位白名单、下拉选项上限 / 空名 / 重复、
   * 项目 / 分区各最多一列。
   * vxe 的物理字段名由系统生成（col_N），不对外开放，故没有「字段名格式 / 重复」这一项。
   */
  const validateColumns = (): { valid: boolean; errors: ColumnIssue[] } => {
    const errors: ColumnIssue[] = [];
    const defs = core.columnDefs.value;
    if (defs.length > MAX_FILL_COLUMNS) {
      errors.push({ field: '', message: `列数 ${defs.length} 超出上限 ${MAX_FILL_COLUMNS}` });
    }
    defs.forEach((d) => {
      const label = String(d.label ?? '').trim() || d.field;
      if (!String(d.label ?? '').trim()) errors.push({ field: d.field, message: '列名不能为空' });
      if (d.type === 'number' || d.type === 'percent') {
        const min = d.rules?.min;
        const max = d.rules?.max;
        if (min !== undefined && max !== undefined && min > max) {
          errors.push({ field: d.field, message: `${label}的最小值不能大于最大值` });
        }
      }
      if (d.type === 'date' && !isDateFormat(d.dateFormat)) {
        errors.push({
          field: d.field,
          message: `${label}的日期格式不合法，仅支持 ${DATE_FORMATS.join(' / ')}`,
        });
      }
      if (d.type === 'select') {
        const opts = d.options ?? [];
        if (opts.length > MAX_OPTION_COUNT) {
          errors.push({ field: d.field, message: `${label}的下拉选项不能超过 ${MAX_OPTION_COUNT} 条` });
        }
        const codes = new Set<string>();
        const names = new Set<string>();
        opts.forEach((o) => {
          if (!OPTION_CODE_PATTERN.test(o.code)) {
            errors.push({
              field: d.field,
              message: `${label}的选项编码「${o.code}」不合法（字母、数字、下划线，1~20 位）`,
            });
          }
          if (codes.has(o.code)) errors.push({ field: d.field, message: `${label}的选项编码「${o.code}」重复` });
          if (!String(o.name ?? '').trim()) errors.push({ field: d.field, message: `${label}存在名称为空的选项` });
          if (names.has(o.name)) errors.push({ field: d.field, message: `${label}的选项名称「${o.name}」重复` });
          codes.add(o.code);
          names.add(o.name);
        });
      }
    });
    (['project', 'projectZone'] as ColType[]).forEach((type) => {
      const list = defs.filter((d) => d.type === type);
      if (list.length > 1) errors.push({ field: list[1].field, message: `${typeLabel[type]}列只能有一列` });
    });
    return { valid: errors.length === 0, errors };
  };

  // ===================== 结束编辑 =====================
  /**
   * 结束当前单元格编辑并等待提交完成。
   * 宿主在保存 / 提交前必须先 await 它再取数，否则「编辑框仍聚焦时点保存」会拿到上一次的值。
   * vxe 的编辑值在 input 时已实时写进 row，这里主要是让 edit-closed 的校验 / 撤销记录跑完。
   */
  const endEditing = async (): Promise<void> => {
    const t = tableRef.value;
    const editing = t?.getEditCell?.();
    if (editing) {
      try {
        await t.clearEdit?.(editing.row);
      } catch {
        // 编辑未被激活等情况下 clearEdit 会 reject，属于正常路径
      }
    }
    await new Promise<void>((resolve) => {
      window.setTimeout(resolve, 0);
    });
    await new Promise<void>((resolve) => {
      window.setTimeout(resolve, 0);
    });
  };

  // ===================== 提交保存 =====================
  const submitting = ref(false);
  /**
   * 保存：结束编辑 → 列结构校验 → 全量复校验（保存级档位）→ 有错则红框 + 跳首个错误。
   * 与 Univer 的 onSave 语义一致：错误清单与单元格红框同源，宿主只需展示。
   */
  const submit = async () => {
    await endEditing();
    if (!core.allRows.value.length) {
      ElMessage.warning('没有可提交的数据');
      return;
    }
    const colResult = validateColumns();
    if (!colResult.valid) {
      ElMessage.error(`列配置有 ${colResult.errors.length} 处问题：${colResult.errors[0].message}`);
      return;
    }
    // 保存级档位：数值位宽（整数 ≤10 位 / 小数 ≤4 位）只在这一步判定
    core.revalidateAll(true);
    if (core.errorCount.value > 0) {
      const firstKey = Object.keys(core.cellErrors)[0];
      if (firstKey) {
        const [rowId, field] = firstKey.split('__');
        const row = core.allRows.value.find((r) => rowIdOf(r) === rowId);
        if (row) {
          scroll.scrollToCell(row, field);
          core.flashCell(rowId, field);
        }
      }
      ElMessage.error(`有 ${core.errorCount.value} 处校验未通过，已标红，请修正后再保存`);
      return;
    }
    submitting.value = true;
    try {
      // 真实项目替换成接口调用；此处打印 mock 数据（结构对齐 Univer 的「打印 mock」）
      console.log('[mock] 提交数据', core.allRows.value.map((r) => {
        const o: Record<string, any> = {};
        core.columnDefs.value.forEach((d) => {
          // 下拉列对外提交编码（单元格里存的是名称）
          if (d.type === 'select') {
            const hit = (d.options ?? []).find((op) => op.name === r[d.field]);
            o[d.field] = hit ? hit.code : r[d.field];
            return;
          }
          o[d.field] = r[d.field];
        });
        return o;
      }));
      core.allRows.value.forEach((r) => {
        clearDirty(r);
      });
      ElMessage.success(`已提交 ${core.allRows.value.length} 条记录（mock）`);
    } finally {
      submitting.value = false;
    }
  };

  return {
    // 框选选区统计（头部 pill 与状态栏共用）
    selectionCount,
    selectionStats,
    selectedRowCount,
    // 行操作
    addRow,
    insertRows,
    deleteSelectedRows,
    locateRow,
    // 列操作
    columnDrawerVisible,
    columnDrawerField,
    columnDrawerAdd,
    columnInsertAt,
    columnNextField,
    openColumnConfig,
    openAddColumn,
    insertColumnAt,
    addColumn,
    insertDefaultColumn,
    updateColumn,
    removeCol,
    validateColumns,
    // 提交 / 编辑态
    endEditing,
    submitting,
    submit,
  };
};

/**
 * useGridOps 的返回类型别名：导出选区统计、行 / 列操作、列结构校验、提交与结束编辑，
 * 供工具栏、右键菜单与页面装配层调用。
 */
export type GridOps = ReturnType<typeof useGridOps>;

/** 选项名称 + 编码 → FillOption[]（列抽屉回传两数组，这里合成一个） */
export const mergeOptions = (names?: string[], codes?: string[]): FillOption[] | undefined => {
  if (!names?.length) return undefined;
  const used = new Set<string>();
  return names.map((name, i) => {
    let code = (codes?.[i] ?? '').trim();
    if (!code) {
      let n = i + 1;
      code = `opt_${n}`;
      while (used.has(code)) {
        n += 1;
        code = `opt_${n}`;
      }
    }
    used.add(code);
    return { code, name };
  });
};

/** 名称列表 → FillOption[]（快速录入"逗号分隔"用，编码自动生成） */
export const namesToOptions = (names: string[]): FillOption[] => toOptions(names);
