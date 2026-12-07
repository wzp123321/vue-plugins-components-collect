// 剪贴板进出：复制 / 剪切 / 粘贴（TSV 矩阵）
// 口径对齐 Univer 录入台（bi-fill-grid）：
//   1. 复制 → 只输出展示文本（院区 / 项目 / 分区输出名称），同时**快照结构化业务对象**，
//      供随后粘贴按「类型#名称」还原 id / code（跨任务粘贴同名项也准）；
//   2. 粘贴 → 先整段校验（越界 / 项目名不存在 / 值不合规），任一格不合法就**整次拒绝**并把首错交给调用方，
//      不做部分成功（部分成功会让用户以为"粘进去了"，实际少了几格）；
//   3. 百分比列按「裸数字 ×100」归一；日期按列档位宽松识别后归一。
import { ElMessage } from 'element-plus';
import { cellReasonOf, isBlank, normalizeDateByFormat, normalizePercentInput, type ColType } from '@/utils/bi-entry';
import { rowIdOf, type GridCore } from './useGridCore';
import type { CellSelection } from './useCellSelection';
import { findRegionByName, isRegionValue } from '@/pages/data-platform/univer-entry/region-data';
import {
  findPickerLeafByName,
  isPickerValue,
  pickerNameOf,
  pickerPlain,
  type PickerType,
} from '@/components/bi-fill-grid/src/utils/project-data';
import { type ColDef, type Row } from '../types';

/**
 * 行标脏助手：__dirty 是 vxe 消费的行字段（属性名属外部约定、不可重命名），
 * 统一经 Object.assign 写入，避免直接读写下划线属性触发 no-underscore-dangle。
 */
const markDirty = (r: { __dirty: boolean }): void => {
  Object.assign(r, { __dirty: true });
};

/** 需要弹框选择的结构化列 */
const isPickerType = (type: ColType): type is PickerType => type === 'project' || type === 'projectZone';

/**
 * 结构化业务对象快照（键为 `类型#名称`）。
 * 模块级：同标签页内多个录入任务共用一个剪贴板口径，与 Univer 侧的 use-fill-paste 同一设计。
 */
// 快照存的是扁平化后的行字段（pickerPlain 产物），按 类型#名称 索引还原 id/code
let pickerSnapshot: Record<string, Record<string, string>> = {};
const pickerKey = (type: string, name: string): string => `${type}#${name}`;

/** 粘贴被拒的原因载荷（页面据此提示；组件化的 Univer 侧是把同样结构 emit 给宿主） */
export interface PasteRejected {
  reason: 'out-of-range' | 'picker' | 'invalid';
  /** 首个非法格（0-based 行列，行是 processedRows 下标） */
  row: number;
  col: number;
  field: string;
  message: string;
}

/**
 * 剪贴板进出：复制 / 剪切 / 粘贴（TSV 矩阵）。
 *
 * 在整体架构中的角色：把系统剪贴板与内部行模型双向打通。复制/粘贴的取源与落点都优先读
 * useCellSelection 的框选矩形，降级到 currentCell，与 useCopyMarquee 的蚂蚁线取源保持一致。
 *
 * @param core 核心状态实例
 * @param sel 自研选区状态机（复制/粘贴的取源与锚点来源）
 * @param onReject 粘贴被拒回调（页面弹提示；不传则静默，保持"组件不弹全局提示"的约定）
 */
export const useGridIO = (core: GridCore, sel: CellSelection, onReject?: (payload: PasteRejected) => void) => {
  const snap = () => core.pushSnapshot(core.snapshotNow());

  // ===================== 复制 =====================
  /** 单元格值转字符串：空值空串；院区 / 项目 / 分区只输出名称（与 displayTextOf 同口径） */
  const cellToStr = (v: any): string => {
    if (v === null || v === undefined) return '';
    if (isRegionValue(v)) return v.name;
    if (isPickerValue('project', v)) return pickerNameOf('project', v);
    if (isPickerValue('projectZone', v)) return pickerNameOf('projectZone', v);
    return String(v);
  };

  /** 构建复制用的 TSV 文本：优先框选区域，无选区时降级当前单格（与 markCopied 取源一致） */
  const buildCopyTsv = (): string => {
    let tsv = '';
    const rect = sel.selRect.value;
    if (rect) {
      const fields = sel.rectFields(rect);
      tsv = sel
        .rectRows(rect)
        .map((r: any) => fields.map((f: string) => cellToStr(r[f])).join('\t'))
        .join('\n');
    }
    if (!tsv && core.currentCell.value) {
      tsv = cellToStr(core.currentCell.value.row[core.currentCell.value.field]);
    }
    return tsv;
  };

  /**
   * 快照选区内的结构化业务对象（复制 / 剪切前调用）。
   * 没有这一步，粘贴只能靠内置树按名反查——一旦同名项属于不同项目，id / code 就会还原错。
   */
  const snapshotPickers = () => {
    const snapshot: Record<string, Record<string, string>> = {};
    const rect = sel.selRect.value;
    // 有选区取选区，否则退化成当前活动格（单格复制也要能还原结构化列）
    const active = core.currentCell.value;
    let rows: Row[] = [];
    let fields: string[] = [];
    if (rect) {
      rows = sel.rectRows(rect);
      fields = sel.rectFields(rect);
    } else if (active) {
      rows = [active.row];
      fields = [active.field];
    }
    rows.forEach((row: Row) => {
      fields.forEach((f: string) => {
        const d = core.columnDefs.value.find((c) => c.field === f);
        if (!d || !isPickerType(d.type)) return;
        const v = row[f];
        if (isPickerValue(d.type, v)) {
          const name = pickerNameOf(d.type, v);
          if (name) snapshot[pickerKey(d.type, name)] = pickerPlain(v);
        } else if (isRegionValue(v)) {
          snapshot[pickerKey('region', v.name)] = { name: v.name, id: v.id, code: v.code };
        }
      });
    });
    pickerSnapshot = snapshot;
  };

  /**
   * 写入系统剪贴板（供右键菜单"复制"调用，绕开键盘事件的 clipboardData）。
   * @returns 是否复制成功——调用方据此决定是否亮蚂蚁线
   */
  const copySelection = async (): Promise<boolean> => {
    const tsv = buildCopyTsv();
    if (!tsv) {
      ElMessage.info('没有可复制的内容');
      return false;
    }
    snapshotPickers();
    try {
      await navigator.clipboard.writeText(tsv);
      ElMessage.success('已复制到剪贴板');
      return true;
    } catch {
      ElMessage.warning('复制失败，请检查浏览器剪贴板权限');
      return false;
    }
  };

  // ===================== 粘贴 =====================
  /** 粘贴锚点：优先取自研框选区域左上角（与 Excel 一致），降级 currentCell → 首格 */
  const resolvePasteAnchor = (): { startIdx: number; startCol: number } => {
    const rect = sel.selRect.value;
    if (rect) return { startIdx: rect.topIdx, startCol: rect.leftIdx };
    if (core.currentCell.value) {
      const visFields = core.visibleDefs.value.map((d) => d.field);
      const idx = core.processedRows.value.findIndex((r) => rowIdOf(r) === rowIdOf(core.currentCell.value!.row));
      const col = visFields.indexOf(core.currentCell.value.field);
      return { startIdx: idx >= 0 ? idx : 0, startCol: col >= 0 ? col : 0 };
    }
    return { startIdx: 0, startCol: 0 };
  };

  /** 按名称还原结构化业务对象：复制快照 → 内置树反查（与 Univer 的 resolvePicker 同一优先级） */
  const resolveStructured = (type: ColType, raw: string): any => {
    if (isPickerType(type)) {
      const hit = pickerSnapshot[pickerKey(type, raw)];
      if (hit) return hit;
      const leaf = findPickerLeafByName(type, raw);
      return leaf ? pickerPlain(leaf) : null;
    }
    if (type === 'region') {
      const hit = pickerSnapshot[pickerKey('region', raw)];
      if (hit) return hit;
      return findRegionByName(raw) ?? null;
    }
    return null;
  };

  /** 单格写入值：结构化列还原成对象，百分比归一，其余按文本 */
  const toWriteValue = (d: ColDef | undefined, raw: string, row: number, col: number): { value: any } | PasteRejected => {
    if (!d) {
      return { reason: 'out-of-range', row, col, field: '', message: '粘贴超出列范围' };
    }
    const text = raw.trim();
    if (isBlank(text)) {
      // 空文本：结构化列必须把旧对象一起清掉，否则会留下"名字空了但 id 还在"的脏值
      if (isPickerType(d.type) || d.type === 'region') return { value: '' };
      return { value: d.type === 'number' ? null : '' };
    }
    if (isPickerType(d.type) || d.type === 'region') {
      const picked = resolveStructured(d.type, text);
      if (!picked) {
        return {
          reason: 'picker',
          row,
          col,
          field: d.field,
          message: `未找到${d.label}「${text}」，请用选择器选择`,
        };
      }
      return { value: picked };
    }
    const reason = cellReasonOf(d, text, { looseDate: true });
    if (reason) return { reason: 'invalid', row, col, field: d.field, message: `${d.label}${reason}` };
    if (d.type === 'percent') return { value: normalizePercentInput(text) };
    if (d.type === 'number') return { value: Number(text) };
    // 日期：按列档位把宽松写法（2024/3/1）转成该档标准写法；识别失败原样写出，交给校验报错
    if (d.type === 'date') {
      return { value: normalizeDateByFormat(text, d) ?? text };
    }
    return { value: text };
  };

  /**
   * 应用粘贴的 TSV 文本：整段校验 → 通过才写入；任一格不合法则整次拒绝（首个非法格回传）。
   * @param text 剪贴板文本（TSV）
   * @param rows 当前视图行（默认 processedRows；内部只在补行时用到 core.allRows）
   */
  const applyPasteText = (text: string) => {
    const rowsText = text.replace(/\r/g, '').split('\n').filter((l) => l.length);
    if (!rowsText.length) return;
    const grid = rowsText.map((r) => r.split('\t'));
    const visFields = core.visibleDefs.value.map((d) => d.field);
    const { startIdx, startCol } = resolvePasteAnchor();
    const defOf = (col: number): ColDef | undefined => {
      const f = visFields[col];
      return f ? core.columnDefs.value.find((d) => d.field === f) : undefined;
    };

    // ---- 第一步：整段校验（不写任何数据） ----
    const planned: { rowIdx: number; colIdx: number; value: any; field: string }[] = [];
    for (let i = 0; i < grid.length; i += 1) {
      for (let j = 0; j < grid[i].length; j += 1) {
        const colIdx = startCol + j;
        if (colIdx >= visFields.length) {
          const reject: PasteRejected = {
            reason: 'out-of-range',
            row: startIdx + i,
            col: colIdx,
            field: '',
            message: `粘贴超出列范围（当前共 ${visFields.length} 列）`,
          };
          onReject?.(reject);
          ElMessage.error(reject.message);
          return;
        }
        const d = defOf(colIdx);
        const res = toWriteValue(d, grid[i][j], startIdx + i, colIdx);
        if ('reason' in res) {
          onReject?.(res);
          ElMessage.error(res.message);
          return;
        }
        planned.push({ rowIdx: startIdx + i, colIdx, value: res.value, field: visFields[colIdx] });
      }
    }
    if (!planned.length) return;

    // ---- 第二步：写入（行不够就补行，列永远不补——越界在上一步已拒绝） ----
    snap();
    const viewRows = core.processedRows.value;
    const maxRowIdx = planned.reduce((m, p) => Math.max(m, p.rowIdx), 0);
    const created: Row[] = [];
    for (let i = viewRows.length; i <= maxRowIdx; i += 1) {
      const row = core.makeRow();
      core.allRows.value.push(row);
      created.push(row);
    }
    const rowAt = (idx: number): Row | undefined => core.processedRows.value[idx];
    planned.forEach((p) => {
      const row = rowAt(p.rowIdx);
      if (!row) return;
      row[p.field] = p.value;
      markDirty(row);
    });
    // 新补的行按整行校验（只校验写入格的话，必填列缺失不会标红）
    created.forEach((r) => core.validateRow(r));
    // 已有行只重校"本次写到的格"，避免整表重算
    planned.forEach((p) => {
      const row = rowAt(p.rowIdx);
      if (row) core.validateCell(row, p.field);
    });
    core.flashCells(
      planned.map((p) => {
        const row = rowAt(p.rowIdx);
        return row ? core.errKey(rowIdOf(row), p.field) : '';
      }).filter(Boolean),
      900,
    );
    core.bumpData();
    const rowCount = new Set(planned.map((p) => p.rowIdx)).size;
    ElMessage.success(`已粘贴 ${rowCount} 行 × ${grid[0].length} 列`);
  };

  const pasteFromClipboard = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text) applyPasteText(text);
      else ElMessage.info('剪贴板为空');
    } catch {
      ElMessage.warning('粘贴失败，请检查浏览器剪贴板权限');
    }
  };

  // ===================== 剪切 =====================
  /** 剪切：复制到剪贴板 + 清空选区（Excel 语义）；清空入撤销栈 */
  const cutSelection = async (): Promise<boolean> => {
    const ok = await copySelection();
    if (!ok) return false;
    const rect = sel.selRect.value;
    const active = core.currentCell.value;
    let rows: Row[] = [];
    let fields: string[] = [];
    if (rect) {
      rows = sel.rectRows(rect);
      fields = sel.rectFields(rect);
    } else if (active) {
      rows = [active.row];
      fields = [active.field];
    }
    if (!rows.length || !fields.length) return ok;
    const defOf = (f: string) => core.columnDefs.value.find((d) => d.field === f);
    snap();
    core.commitCells('剪切', rows, () => {
      rows.forEach((r) => {
        fields.forEach((f) => {
          const d = defOf(f);
          r[f] = d && d.type === 'number' ? null : '';
          markDirty(r);
        });
      });
    });
    rows.forEach((r) => fields.forEach((f) => core.validateCell(r, f)));
    return ok;
  };

  return {
    buildCopyTsv,
    snapshotPickers,
    copySelection,
    cutSelection,
    applyPasteText,
    pasteFromClipboard,
  };
};

/**
 * useGridIO 的返回类型别名：导出复制 / 剪切 / 粘贴与取源工具，供右键菜单与键盘层调用。
 */
export type GridIO = ReturnType<typeof useGridIO>;
