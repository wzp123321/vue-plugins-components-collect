// 数据操作层：行增删复制 / 列增删移序与列设置 / 批量填充 / 数据质量清理 / 模板 / 提交
// ============================================================================
// 本文件职责：
//   1. 行级操作：新增 / 上方插入 / 删除选中行 / 复制选中行 / 清空全部；
//   2. 列级操作：新增 / 删除 / 左右移序 / 显示隐藏 / 改列定义（名称、类型、必填、规则、选项、宽度）；
//   3. 批量填充（按选取范围或全部行写同一列）、数据质量清理（空行 / 完全重复行）；
//   4. 列结构模板的保存 / 加载 / 删除（localStorage，只存列结构不存数据）；
//   5. 提交：本地全量校验 → 模拟服务端校验 → 错误回填标红并跳转。
//
// 在整体架构中的角色：对应 vxe 版的 useGridOps + useGridTemplates。
//   与 vxe 版的差别：Univer 没有行对象可原地改，结构性变更（增删列/移序/去重）统一走
//   "读整表 → 改模型 → 整块写回"，比逐格命令少几十次重绘，也让撤销栈只有一步。
// ============================================================================
import { ref } from 'vue';
import type { Ref } from 'vue';
import { ElMessage, ElMessageBox } from 'element-plus';
import { DEFAULT_COLS, HEADER_ROW, displayTextOf, emptyValueFor, isBlank, isOptionType, isPickerType, makeEmptyRecord, recordIsEmpty, recordSignature, recordValueOf, removeRecordValue, setRecordValue, toCellValue, typeLabel, type ColDef, type ColRule, type ColType, type CrossRule, type EntryRecord } from './schema';
import { findPickerLeafByName } from './project-data';
import type { EntrySheet } from './useEntrySheet';
import type { CellError, EntryRules } from './useEntryRules';

/** 模板：只有列结构，没有数据（加载时再决定数据保留与否） */
export interface ColumnTemplate {
  name: string;
  defs: ColDef[];
  ts: number;
}

const TPL_KEY = 'univer_entry_templates';

/** 新增列的默认宽度 */
const NEW_COL_WIDTH = 120;

/** 物理字段名约定：字母 / 下划线开头，只含字母数字下划线 */
const FIELD_NAME_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/;

/**
 * 数据操作层。
 * @param sheetApi 网格读写通道
 * @param defs     列定义（页面级共享，增删列直接改它）
 * @param rules    校验引擎（提交前复检、错误标红）
 * @param rebuild  结构性变更后的重建回调（重写表头/数据 + 重下发列宽/验证/冻结/条件格式）
 */
export const useEntryOps = (
  sheetApi: EntrySheet,
  defs: Ref<ColDef[]>,
  rules: EntryRules,
  rebuild: () => void,
) => {
  const submitting = ref(false);
  const templates = ref<ColumnTemplate[]>([]);
  let colSeq = DEFAULT_COLS.length;

  // ===================== 行操作 =====================
  /** 追加一行空记录（不即时校验：必填/规则统一在「保存」时结算，录入过程不打扰） */
  const addRow = () => {
    const records = sheetApi.readRecords(defs.value);
    records.push(makeEmptyRecord(defs.value));
    sheetApi.writeRecords(defs.value, records);
    ElMessage.success('已新增 1 行');
  };

  /** 在活动行上方插入一行；无活动格时退化为追加 */
  const insertRowAbove = () => {
    const origin = sheetApi.selectionOrigin();
    const records = sheetApi.readRecords(defs.value);
    const at = origin ? Math.max(0, origin.row - HEADER_ROW - 1) : records.length;
    records.splice(Math.min(at, records.length), 0, makeEmptyRecord(defs.value));
    sheetApi.writeRecords(defs.value, records);
    ElMessage.success('已插入 1 行');
  };

  /** 在活动行下方插入一行（mirror insertRowAbove，插在选中行之后）；无活动格时退化为追加到末尾 */
  const insertRowBelow = () => {
    const origin = sheetApi.selectionOrigin();
    const records = sheetApi.readRecords(defs.value);
    const at = origin ? Math.max(0, origin.row - HEADER_ROW - 1) : records.length - 1;
    records.splice(Math.min(at + 1, records.length), 0, makeEmptyRecord(defs.value));
    sheetApi.writeRecords(defs.value, records);
    ElMessage.success('已插入 1 行');
  };

  /** 删除选区覆盖的数据行（表头行永远不动） */
  const deleteSelectedRows = () => {
    const origin = sheetApi.selectionOrigin();
    if (!origin) {
      ElMessage.warning('请先框选要删除的行');
      return;
    }
    const firstData = HEADER_ROW + 1;
    const start = Math.max(origin.row, firstData);
    const end = Math.min(origin.row + origin.rows - 1, sheetApi.lastRow());
    if (end < start) {
      ElMessage.warning('选区内没有可删除的数据行');
      return;
    }
    const count = end - start + 1;
    const records = sheetApi.readRecords(defs.value);
    records.splice(start - firstData, count);
    sheetApi.writeRecords(defs.value, records);
    ElMessage.success(`已删除 ${count} 行`);
  };

  /** 复制选区覆盖的行，插到选区之后 */
  const duplicateSelectedRows = () => {
    const origin = sheetApi.selectionOrigin();
    if (!origin) {
      ElMessage.warning('请先框选要复制的行');
      return;
    }
    const firstData = HEADER_ROW + 1;
    const start = Math.max(origin.row, firstData);
    const end = Math.min(origin.row + origin.rows - 1, sheetApi.lastRow());
    if (end < start) {
      ElMessage.warning('选区内没有可复制的数据行');
      return;
    }
    const records = sheetApi.readRecords(defs.value);
    const copies = records.slice(start - firstData, end - firstData + 1).map((r) => ({ ...r }));
    records.splice(end - firstData + 1, 0, ...copies);
    sheetApi.writeRecords(defs.value, records);
    ElMessage.success(`已复制 ${copies.length} 行`);
  };

  /** 清空全部数据（保留列结构与表头） */
  const clearAll = () => {
    ElMessageBox.confirm('将清空全部数据行（列结构与表头保留，可 Ctrl+Z 撤销），是否继续？', '清空数据', {
      confirmButtonText: '清空',
      cancelButtonText: '取消',
      type: 'warning',
    })
      .then(() => {
        sheetApi.writeRecords(defs.value, []);
        ElMessage.success('已清空全部数据');
      })
      .catch(() => {});
  };

  // ===================== 数据质量 =====================
  // 空行判定走 schema 的统一口径（项目 / 分区按三个平铺业务字段判空）
  const rowIsEmpty = (rec: EntryRecord): boolean => recordIsEmpty(defs.value, rec);
  const emptyRowCount = (): number => sheetApi.readRecords(defs.value).filter(rowIsEmpty).length;

  /** 一键删除空行（所有可见列都为空） */
  const removeEmptyRows = () => {
    const records = sheetApi.readRecords(defs.value);
    const kept = records.filter((r) => !rowIsEmpty(r));
    const n = records.length - kept.length;
    if (!n) {
      ElMessage.info('没有发现空行');
      return;
    }
    sheetApi.writeRecords(defs.value, kept);
    ElMessage.success(`已删除 ${n} 个空行`);
  };

  /** 一键去重：整行完全相同只保留首行 */
  const removeDuplicateRows = () => {
    const records = sheetApi.readRecords(defs.value);
    const seen = new Set<string>();
    const kept: EntryRecord[] = [];
    let extra = 0;
    records.forEach((r) => {
      if (rowIsEmpty(r)) {
        kept.push(r);
        return;
      }
      // 项目 / 分区值是三个平铺字段，按 recordSignature 统一参与去重
      const sig = recordSignature(defs.value, r);
      if (seen.has(sig)) extra++;
      else {
        seen.add(sig);
        kept.push(r);
      }
    });
    if (!extra) {
      ElMessage.info('没有发现完全重复的行');
      return;
    }
    ElMessageBox.confirm(`发现 ${extra} 行与前面完全相同，将删除（每组保留首行），是否继续？`, '去重', {
      confirmButtonText: '删除重复行',
      cancelButtonText: '取消',
      type: 'warning',
    })
      .then(() => {
        sheetApi.writeRecords(defs.value, kept);
        ElMessage.success(`已删除 ${extra} 个重复行`);
      })
      .catch(() => {});
  };

  // ===================== 列操作 =====================
  /**
   * 项目 / 项目分区列只能各有一列：扁平行里它们分别占固定的三个业务字段
   * （project__id/__code/__name、project_zone_id/_code/_name），多出一列会互相覆盖。
   */
  const pickerTaken = (type: ColType, exceptField?: string): ColDef | undefined =>
    isPickerType(type) ? defs.value.find((d) => d.type === type && d.field !== exceptField) : undefined;

  /** 下一个可用的物理字段名（新增抽屉预填用；只读不占号，删列不回收编号） */
  const nextColumnField = (): string => `col_${colSeq + 1}`;

  /**
   * 落定物理字段名：用户填了就用（校验格式 + 全表唯一，并推进递增号），
   * 留空则按 col_N 递增生成；删除列不回退 colSeq，保证编号单调递增。
   * 返回 null 表示校验不通过（已提示），调用方直接中断。
   */
  const resolveField = (preferred?: string): string | null => {
    const name = (preferred ?? '').trim();
    if (name) {
      if (!FIELD_NAME_PATTERN.test(name)) {
        ElMessage.warning('物理字段名需以字母或下划线开头，只能包含字母、数字、下划线');
        return null;
      }
      if (defs.value.some((d) => d.field === name)) {
        ElMessage.warning(`物理字段名「${name}」已存在`);
        return null;
      }
      const m = /^col_(\d+)$/.exec(name);
      if (m) colSeq = Math.max(colSeq, Number(m[1]));
      return name;
    }
    let candidate = `col_${colSeq + 1}`;
    const taken = new Set(defs.value.map((d) => d.field));
    while (taken.has(candidate)) {
      colSeq += 1;
      candidate = `col_${colSeq + 1}`;
    }
    colSeq += 1;
    return candidate;
  };

  /** 新增列：插到末尾，回填空值（不预选首项），立即重下发验证与列宽 */
  const addColumn = (input: {
    field?: string;
    label: string;
    type: ColType;
    required?: boolean;
    visible?: boolean;
    options?: string[];
    rules?: ColRule;
    cross?: CrossRule[];
    width?: number;
    dateFormat?: string;
  }) => {
    const label = input.label.trim();
    if (!label) {
      ElMessage.warning('请输入列名');
      return;
    }
    if (pickerTaken(input.type)) {
      ElMessage.warning(`已存在${typeLabel[input.type]}列，不能重复添加`);
      return;
    }
    const field = resolveField(input.field);
    if (!field) return;
    defs.value = [
      ...defs.value,
      {
        field,
        label,
        type: input.type,
        options: isOptionType(input.type) ? input.options : undefined,
        required: input.required ?? false,
        visible: input.visible !== false,
        width: input.width ?? NEW_COL_WIDTH,
        rules: input.rules,
        cross: input.cross,
        dateFormat: input.type === 'date' ? input.dateFormat : undefined,
      },
    ];
    const records = sheetApi.readRecords(defs.value);
    sheetApi.writeRecords(defs.value, records);
    rebuild();
    ElMessage.success(`已新增列「${label}」`);
  };

  /**
   * 在指定下标插入一列（表头右键「在左侧 / 右侧插入列」走这里）。
   * index 由网格层按选区算出，钳制到 [0, defs.length]；数据整体右移、原位留空。
   * ⚠️ 必须先按旧 defs 读出数据：readRecords 按列下标取格，defs 一插列下标映射就失效。
   */
  const insertColumnAt = (
    index: number,
    input: {
      field?: string;
      label: string;
      type: ColType;
      required?: boolean;
      visible?: boolean;
      options?: string[];
      rules?: ColRule;
      cross?: CrossRule[];
      width?: number;
      dateFormat?: string;
    },
  ) => {
    const label = input.label.trim();
    if (!label) {
      ElMessage.warning('请输入列名');
      return;
    }
    if (pickerTaken(input.type)) {
      ElMessage.warning(`已存在${typeLabel[input.type]}列，不能重复添加`);
      return;
    }
    const field = resolveField(input.field);
    if (!field) return;
    const at = Math.max(0, Math.min(index, defs.value.length));
    const records = sheetApi.readRecords(defs.value);
    const next = defs.value.slice();
    next.splice(at, 0, {
      field,
      label,
      type: input.type,
      options: isOptionType(input.type) ? input.options : undefined,
      required: input.required ?? false,
      visible: input.visible !== false,
      width: input.width ?? NEW_COL_WIDTH,
      rules: input.rules,
      cross: input.cross,
      dateFormat: input.type === 'date' ? input.dateFormat : undefined,
    });
    defs.value = next;
    sheetApi.writeRecords(defs.value, records);
    rebuild();
    ElMessage.success(`已新增列「${label}」`);
  };

  /** 改列定义（字段名/名称/类型/必填/规则/选项/宽度/可见性）：定义变了就要重写表头与验证 */
  const updateColumn = (field: string, patch: Partial<ColDef>) => {
    const prev = defs.value.find((d) => d.field === field);
    if (!prev) return;
    if (patch.type && pickerTaken(patch.type, field)) {
      ElMessage.warning(`已存在${typeLabel[patch.type]}列，不能重复设置`);
      return;
    }
    const wanted = patch.field?.trim() ?? '';
    const renaming = !!wanted && wanted !== field;
    if (renaming) {
      if (!FIELD_NAME_PATTERN.test(wanted)) {
        ElMessage.warning('物理字段名需以字母或下划线开头，只能包含字母、数字、下划线');
        return;
      }
      if (defs.value.some((d) => d.field === wanted)) {
        ElMessage.warning(`物理字段名「${wanted}」已存在`);
        return;
      }
    }
    const nextDef: ColDef = { ...prev, ...patch, field: renaming ? wanted : field };
    // 改字段名必须先按旧结构与旧列读一遍，改完 defs 再迁移，否则这一列的值会读丢
    const oldRecords = renaming ? sheetApi.readRecords(defs.value) : null;
    defs.value = defs.value.map((d) => (d.field === field ? nextDef : d));
    // 类型变化会让旧值不再合法（如数字列改成下拉），重写一遍让值按新类型归一化
    const records = sheetApi.readRecords(defs.value);
    if (oldRecords) {
      records.forEach((r, i) => {
        const old = oldRecords[i];
        if (old) setRecordValue(r, nextDef, recordValueOf(prev, old));
      });
    }
    /*
     * 下拉选项被删掉后，已填报单元格里不能留「已不存在的选项」：
     * 按最新选项集合过滤，不在集合内的值直接清空。
     * 只在选项集合真的变了才做：改列宽 / 必填等无关配置不该顺手清掉已填值。
     */
    const optionsChanged = JSON.stringify(prev.options ?? []) !== JSON.stringify(nextDef.options ?? []);
    if (optionsChanged && isOptionType(nextDef.type)) {
      const allowed = new Set((nextDef.options ?? []).map((o) => String(o)));
      records.forEach((r) => {
        const v = recordValueOf(nextDef, r);
        if (isBlank(v)) return;
        if (!allowed.has(String(v))) setRecordValue(r, nextDef, emptyValueFor(nextDef));
      });
    }
    sheetApi.writeRecords(defs.value, records);
    rebuild();
  };

  /** 删除列：直接删网格列（数据整体左移），再同步列定义 */
  const removeColumn = (field: string) => {
    const idx = defs.value.findIndex((d) => d.field === field);
    if (idx < 0) return;
    const removed = defs.value[idx];
    const ws = sheetApi.sheet.value;
    const records = sheetApi.readRecords(defs.value).map((r) => {
      const next = { ...r };
      removeRecordValue(next, removed);
      return next;
    });
    defs.value = defs.value.filter((d) => d.field !== field);
    ws?.deleteColumn(idx);
    sheetApi.writeRecords(defs.value, records);
    rebuild();
    ElMessage.success('已删除该列');
  };

  /** 左右移序：列定义换位后整表重写（Univer 的列移动会影响筛选/验证挂载，重写更稳） */
  const moveColumn = (index: number, dir: -1 | 1) => {
    const target = index + dir;
    if (target < 0 || target >= defs.value.length) return;
    // 必须先按旧 defs 读出数据：readRecords 按列下标取格，defs 一换位下标映射就失效，
    // 后读会把每格当成新列的类型重新解析（文本列的数字解析成空、数字列的文本解析成文本）
    const records = sheetApi.readRecords(defs.value);
    const next = defs.value.slice();
    [next[index], next[target]] = [next[target], next[index]];
    defs.value = next;
    sheetApi.writeRecords(defs.value, records);
    rebuild();
  };

  /** 显示 / 隐藏列（隐藏列保留数据） */
  const toggleColumnVisible = (field: string) => {
    const def = defs.value.find((d) => d.field === field);
    if (!def) return;
    updateColumn(field, { visible: !def.visible });
  };

  /** 复制列（克隆列）：深拷贝除 field 外的列定义插到原列右侧，并把源列数据整列拷过来；再整块重写 + 重下发校验 */
  const duplicateColumn = (field: string) => {
    const idx = defs.value.findIndex((d) => d.field === field);
    if (idx < 0) return;
    const src = defs.value[idx];
    // 项目 / 分区列占用固定的三个业务字段，复制出来会与原列互相覆盖，不予复制
    if (isPickerType(src.type)) {
      ElMessage.warning(`${src.label}列不能复制`);
      return;
    }
    // 先按旧结构读出数据（列插入会让 defs 错位，必须在改 defs 前读）
    const records = sheetApi.readRecords(defs.value);
    const newField = resolveField();
    if (!newField) return;
    const clone: ColDef = JSON.parse(JSON.stringify(src));
    clone.field = newField;
    clone.label = `${src.label}副本`;
    // 源列数据逐行拷到新列（项目 / 分区按三个业务字段整体拷贝）
    records.forEach((r) => {
      setRecordValue(r, clone, recordValueOf(src, r));
    });
    // 结构：插到原列右侧
    const next = defs.value.slice();
    next.splice(idx + 1, 0, clone);
    defs.value = next;
    // 整块重写表头 + 数据 + 重下发验证/列宽/冻结等
    sheetApi.writeRecords(defs.value, records);
    rebuild();
    ElMessage.success(`已复制列「${src.label}」`);
  };

  // ===================== 批量填充 =====================
  /**
   * 批量填充指定列：范围可为选区或全部数据行。
   * 数字列做数值合法性校验（拒绝 NaN），其余按字符串写入。
   */
  const batchFill = (field: string, rawValue: string, scope: 'selection' | 'all') => {
    const def = defs.value.find((d) => d.field === field);
    const ws = sheetApi.sheet.value;
    if (!def || !ws) return;
    let value: unknown = rawValue;
    if (def.type === 'number') {
      if (rawValue === '') value = null;
      else {
        const n = Number(rawValue);
        if (Number.isNaN(n)) {
          ElMessage.warning('数字列只能填入数值');
          return;
        }
        value = n;
      }
    }
    if (isPickerType(def.type)) {
      // 项目 / 项目分区按名称反查，保证写进去的单元格同时带上 id / code
      const hit = rawValue ? findPickerLeafByName(def.type, rawValue) : null;
      if (rawValue && !hit) {
        ElMessage.warning(`${def.label}名称不存在，请核对后重试`);
        return;
      }
      value = hit;
    }
    const colIndex = defs.value.findIndex((d) => d.field === field);
    const total = sheetApi.dataRowCount();
    if (total <= 0) {
      ElMessage.warning('没有可填充的数据');
      return;
    }
    let start = HEADER_ROW + 1;
    let count = total;
    if (scope === 'selection') {
      const origin = sheetApi.selectionOrigin();
      if (!origin) {
        ElMessage.warning('请先框选要填充的行');
        return;
      }
      start = Math.max(origin.row, HEADER_ROW + 1);
      const end = Math.min(origin.row + origin.rows - 1, sheetApi.lastRow());
      if (end < start) {
        ElMessage.warning('选区落在表头行上，没有可填充的数据');
        return;
      }
      count = end - start + 1;
    }
    const matrix = Array.from({ length: count }, () => [toCellValue(def, value)]);
    ws.getRange(start, colIndex, count, 1).setValues(matrix);
    ElMessage.success(`已填充 ${count} 行`);
  };

  /** 批量清空指定列（按范围） */
  const batchClear = (field: string, scope: 'selection' | 'all') => {
    batchFill(field, '', scope);
  };

  // ===================== 模板（localStorage） =====================
  const loadTemplates = () => {
    try {
      templates.value = JSON.parse(localStorage.getItem(TPL_KEY) || '[]') as ColumnTemplate[];
    } catch {
      templates.value = [];
    }
  };

  const saveTemplate = () => {
    ElMessageBox.prompt('模板只保存列结构（列名/类型/必填/规则），不保存数据', '保存列模板', {
      confirmButtonText: '保存',
      cancelButtonText: '取消',
      inputPlaceholder: '模板名称',
    })
      .then(({ value }) => {
        const name = value.trim();
        if (!name) {
          ElMessage.warning('请输入模板名称');
          return;
        }
        templates.value = templates.value.filter((t) => t.name !== name);
        templates.value.push({ name, defs: JSON.parse(JSON.stringify(defs.value)) as ColDef[], ts: Date.now() });
        localStorage.setItem(TPL_KEY, JSON.stringify(templates.value));
        ElMessage.success(`已保存模板「${name}」`);
      })
      .catch(() => {});
  };

  const applyTemplate = (t: ColumnTemplate, keepData: boolean) => {
    const nextDefs = JSON.parse(JSON.stringify(t.defs)) as ColDef[];
    const prevDefs = new Map(defs.value.map((d) => [d.field, d]));
    let records: EntryRecord[] = [];
    if (keepData) {
      records = sheetApi.readRecords(defs.value).map((r) => {
        const next: EntryRecord = {};
        nextDefs.forEach((d) => {
          const src = prevDefs.get(d.field);
          setRecordValue(next, d, src ? recordValueOf(src, r) : emptyValueFor(d));
        });
        return next;
      });
    }
    defs.value = nextDefs;
    sheetApi.writeRecords(nextDefs, records);
    rebuild();
    ElMessage.success(`已加载模板「${t.name}」`);
  };

  /** 加载模板：整体替换列结构，数据可选择保留（按新字段裁剪/补齐）或清空 */
  const loadTemplate = (name: string) => {
    const t = templates.value.find((x) => x.name === name);
    if (!t) return;
    ElMessageBox.confirm(`加载模板「${name}」会替换当前列结构，现有数据是否保留？`, '加载模板', {
      confirmButtonText: '保留数据',
      cancelButtonText: '清空数据',
      distinguishCancelAndClose: true,
      type: 'warning',
    })
      .then(() => applyTemplate(t, true))
      .catch((action: string) => {
        if (action === 'cancel') applyTemplate(t, false);
      });
  };

  const deleteTemplate = (name: string) => {
    templates.value = templates.value.filter((t) => t.name !== name);
    localStorage.setItem(TPL_KEY, JSON.stringify(templates.value));
    ElMessage.success('已删除模板');
  };

  // ===================== 提交 =====================
  /**
   * 模拟服务端校验：真实项目替换成接口调用即可。
   * 故意只放"前端不该知道"的规则，用来演示前后端两段校验合并回同一张错误表。
   */
  const serverValidate = async (payload: Array<{ rec: EntryRecord; dataIndex: number }>): Promise<CellError[]> => {
    await new Promise<void>((resolve) => {
      setTimeout(resolve, 300);
    });
    const out: CellError[] = [];
    payload.forEach(({ rec, dataIndex }) => {
      const push = (field: string, msg: string) => {
        const colIndex = defs.value.findIndex((d) => d.field === field);
        out.push({
          dataIndex,
          sheetRow: HEADER_ROW + 1 + dataIndex,
          field,
          colIndex,
          label: defs.value[colIndex]?.label ?? field,
          rowLabel: defs.value[0] ? displayTextOf(defs.value[0], recordValueOf(defs.value[0], rec)) : '',
          msg,
        });
      };
      if (Number(rec.age) > 62 && !String(rec.remark ?? '').trim()) push('remark', '服务端：年龄超 62 岁须在备注中说明');
      if (/^test|测试/i.test(String(rec.name ?? '').trim())) push('name', '服务端：姓名疑似测试数据，请修正');
    });
    return out;
  };

  const submit = async (): Promise<boolean> => {
    // 1) 空行只从提交数据里剔除，不动表格：带 dataIndex 保留真实行号，服务端错误才能落回原行
    const records = sheetApi.readRecords(defs.value);
    const kept = records
      .map((rec, dataIndex) => ({ rec, dataIndex }))
      .filter(({ rec }) => !rowIsEmpty(rec));
    if (!kept.length) {
      ElMessage.warning('没有可提交的数据');
      return false;
    }
    const local = rules.validateAndMark(defs.value);
    if (local.length) {
      ElMessage.error(`有 ${local.length} 处校验未通过，请先修正标红单元格`);
      return false;
    }
    submitting.value = true;
    try {
      const serverErrs = await serverValidate(kept);
      if (serverErrs.length) {
        rules.markErrors(serverErrs);
        rules.errors.value = serverErrs;
        const first = serverErrs[0];
        if (first) rules.jumpTo(first);
        ElMessage.error(`服务端校验未通过 ${serverErrs.length} 处，已在表格标红`);
        return false;
      }
      ElMessage.success(`已提交 ${kept.length} 条记录（mock）`);
      return true;
    } finally {
      submitting.value = false;
    }
  };

  return {
    submitting,
    templates,
    addRow,
    insertRowAbove,
    insertRowBelow,
    deleteSelectedRows,
    duplicateSelectedRows,
    clearAll,
    emptyRowCount,
    removeEmptyRows,
    removeDuplicateRows,
    addColumn,
    insertColumnAt,
    nextColumnField,
    updateColumn,
    removeColumn,
    moveColumn,
    toggleColumnVisible,
    duplicateColumn,
    batchFill,
    batchClear,
    loadTemplates,
    saveTemplate,
    loadTemplate,
    deleteTemplate,
    submit,
  };
};

export type EntryOps = ReturnType<typeof useEntryOps>;
