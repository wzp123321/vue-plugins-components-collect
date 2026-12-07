// BI 填报表格（bi-fill-grid）—— 粘贴链路
// ============================================================================
// 口径对齐 hlms 数据填报：粘贴是**可用能力**，不是一律拒绝。
//   1. 越界 / 覆盖表头 / 含非法值 → 整次拒绝，并把首个非法格回传宿主（不做部分成功）；
//   2. 项目 / 项目分区列 → **允许粘贴**：按「类型#名称」还原 id / code 业务对象，
//      优先用复制时快照（跨任务粘贴同名项也准），其次按内置项目树按名称反查，都找不到才拒绝；
//   3. 单格与多格走同一条链路（编辑框内的文本粘贴仍交回原生）。
//
// 实现口径：
//   - 用 DOM 捕获阶段的 paste 事件取剪贴板 text/plain，命中即 preventDefault + 停止冒泡，
//     由本模块自己写网格（项目列要写 ICellData.custom，原生粘贴会把它丢掉）；
//   - Ctrl+V 的原生命令由 univer-menu 的 beforeCommandExecuted 取消，避免写两遍；
//   - 组件不弹任何全局提示，拒绝原因通过 onReject 回调交给宿主自行展示。
// ============================================================================
import { onBeforeUnmount, type Ref } from 'vue';
import {
  HEADER_ROW,
  cellReason,
  isPickerType,
  normalizePercentInput,
  pickerValueFromCell,
  type CellWriteValue,
  type ColDef,
} from '../utils/schema';
import { findPickerLeafByName, pickerNameOf, pickerPlain } from '../utils/project-data';
import type { FillSheet } from './use-fill-sheet';
import type { FillPasteRejectedPayload } from '../../types';

/** 项目类业务对象快照（键为 `类型#名称`）：模块级，同标签页内多个填报任务共用一个剪贴板口径 */
type PickerSnapshot = Record<string, Record<string, unknown>>;
let lastSnapshot: PickerSnapshot = {};

/** 快照键：类型 + 显示名称 */
const pickerKey = (type: string, name: string): string => `${type}#${name}`;

export interface FillPasteOptions {
  sheetApi: FillSheet;
  defs: Ref<ColDef[]>;
  /** 当前是否允许录入（非填报态直接放行，交给只读守卫处理） */
  canEdit: () => boolean;
  /** 拒绝回调：宿主自行决定提示方式 */
  onReject: (payload: FillPasteRejectedPayload) => void;
}

/** 剪贴板文本 → 二维矩阵（Excel / WPS 复制出的文本是 TSV；末尾空行去掉） */
const parseMatrix = (text: string): string[][] => {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  while (lines.length && lines[lines.length - 1] === '') lines.pop();
  return lines.map((line) => line.split('\t'));
};

/** 是否为 Univer 隐藏的 doc 选区输入框：Grid 的复制 / 粘贴事件实际打到它 */
const isHiddenDocEditor = (target: HTMLElement | null): boolean =>
  !!target && (target.dataset?.uComp === 'editor' || target.id?.startsWith('__editor_'));

/** 是否应交给原生输入控件处理（单元格编辑框、公式栏等），隐藏 doc 编辑器除外 */
const shouldSkipNativeInput = (target: HTMLElement | null): boolean =>
  !isHiddenDocEditor(target) && !!target?.closest('input, textarea, [contenteditable="true"]');

export const useFillPaste = (options: FillPasteOptions) => {
  const { sheetApi, defs, canEdit, onReject } = options;
  let host: HTMLElement | null = null;

  const rejectOf = (base: Omit<FillPasteRejectedPayload, 'message'>, reasonText: string): FillPasteRejectedPayload => ({
    ...base,
    message: `第 ${base.row - HEADER_ROW} 行${base.fieldId ? ` ${defs.value[base.col]?.label ?? ''}` : ''}：${reasonText}`,
  });

  /**
   * 按名称还原项目类业务对象：复制快照 → 内置项目树反查。
   * 快照优先的理由：同名项目在不同任务里可能是不同 id，剪贴板同批次复制的内容才是用户所指的那条。
   */
  const resolvePicker = (type: ColDef['type'], name: string): Record<string, unknown> | null => {
    if (!isPickerType(type)) return null;
    const fromSnapshot = lastSnapshot[pickerKey(type, name)];
    if (fromSnapshot) return fromSnapshot;
    const hit = findPickerLeafByName(type, name);
    return hit ? pickerPlain(hit) : null;
  };

  /** 快照当前选区内的项目类业务对象（Ctrl+C / Ctrl+X 与右键复制前调用） */
  const snapshotSelection = () => {
    const origin = sheetApi.selectionOrigin();
    const ws = sheetApi.sheet.value;
    if (!origin || !ws) {
      lastSnapshot = {};
      return;
    }
    const snapshot: PickerSnapshot = {};
    for (let r = 0; r < origin.rows; r += 1) {
      for (let c = 0; c < origin.cols; c += 1) {
        const d = defs.value[origin.col + c];
        if (d && isPickerType(d.type)) {
          const cell = ws.getRange(origin.row + r, origin.col + c).getCellDatas()[0]?.[0] ?? null;
          const picked = pickerValueFromCell(d.type, cell);
          if (picked) {
            const name = pickerNameOf(d.type, picked);
            if (name) snapshot[pickerKey(d.type, name)] = pickerPlain(picked);
          }
        }
      }
    }
    lastSnapshot = snapshot;
  };

  /** 解析粘贴区域：逐格校验并算出项目列的业务对象，非法时返回拒绝原因 */
  const resolveRegion = (
    matrix: string[][],
    startRow: number,
    startCol: number,
  ): { customs: Record<string, Record<string, unknown>> } | FillPasteRejectedPayload => {
    const list = defs.value;
    const ws = sheetApi.sheet.value;
    const maxRow = ws?.getMaxRows() ?? 0;
    const customs: Record<string, Record<string, unknown>> = {};
    for (let r = 0; r < matrix.length; r += 1) {
      const row = startRow + r;
      if (row <= HEADER_ROW) {
        return rejectOf({ reason: 'header', row, col: startCol, fieldId: '' }, '粘贴区域覆盖表头，不能粘贴');
      }
      if (maxRow && row >= maxRow) {
        return rejectOf(
          { reason: 'out-of-range', row, col: startCol, fieldId: '' },
          `粘贴超出可填写行范围（共 ${maxRow - HEADER_ROW - 1} 行）`,
        );
      }
      for (let c = 0; c < matrix[r].length; c += 1) {
        const col = startCol + c;
        if (col >= list.length) {
          return rejectOf({ reason: 'out-of-range', row, col, fieldId: '' }, `粘贴超出列范围（当前共 ${list.length} 列）`);
        }
        const d = list[col];
        const text = matrix[r][c].trim();
        if (text && isPickerType(d.type)) {
          // 项目 / 分区列按名称还原业务对象（快照 → 内置项目树），找不到才拒绝
          const picked = resolvePicker(d.type, text);
          if (!picked) {
            return rejectOf(
              { reason: 'picker', row, col, fieldId: d.field },
              `未找到${d.label}「${text}」，请用选择器选择`,
            );
          }
          customs[`${r}:${c}`] = picked;
        } else if (text) {
          const reason = cellReason(d, text, { looseDate: true });
          if (reason) return rejectOf({ reason: 'invalid', row, col, fieldId: d.field }, reason);
        }
      }
    }
    return { customs };
  };

  /** 写入粘贴区域：项目列写 ICellData（v 存名称、custom 存业务对象），其余按文本写 */
  const writeRegion = (
    matrix: string[][],
    startRow: number,
    startCol: number,
    customs: Record<string, Record<string, unknown>>,
  ) => {
    const ws = sheetApi.sheet.value;
    if (!ws) return;
    const list = defs.value;
    matrix.forEach((rowValues, r) => {
      if (!rowValues.length) return;
      const values = rowValues.map<CellWriteValue>((raw, c) => {
        const d = list[startCol + c];
        const text = raw.trim();
        if (d && isPickerType(d.type)) {
          // 项目列：v 存名称走原生渲染，custom 存业务对象（快照优先，已由 resolveRegion 解析好）
          // 空文本必须同时把 custom 置空，否则下次读回会拿到旧的 id / code
          return text ? { v: text, custom: customs[`${r}:${c}`] ?? null } : { v: '', custom: null };
        }
        if (d?.type === 'percent') {
          // 百分比列写回前先归一（裸数字按数值语义 ×100），避免 revision 回扫时二次处理
          return normalizePercentInput(text);
        }
        return text;
      });
      ws.getRange(startRow + r, startCol, 1, values.length).setValues([values]);
    });
  };

  const onPaste = (e: ClipboardEvent) => {
    if (!canEdit()) return;
    if (shouldSkipNativeInput(e.target as HTMLElement | null)) return;
    const origin = sheetApi.selectionOrigin();
    if (!origin || !defs.value.length) return;
    const text = e.clipboardData?.getData('text/plain') ?? '';
    if (!text) return;
    const matrix = parseMatrix(text);
    if (!matrix.length) return;
    // 无论能否粘贴都由组件接管：原生粘贴会把项目列的 custom 丢掉
    e.preventDefault();
    e.stopPropagation();
    const resolved = resolveRegion(matrix, origin.row, origin.col);
    if ('reason' in resolved) {
      onReject(resolved);
      return;
    }
    writeRegion(matrix, origin.row, origin.col, resolved.customs);
  };

  /**
   * 右键菜单粘贴入口：与 Ctrl+V 走同一条校验 / 写入链路。
   * 粘贴被拒的提示口径与键盘粘贴一致，都交给宿主展示。
   */
  const applyText = (text: string | null) => {
    if (text === null) {
      onReject({
        reason: 'invalid',
        row: HEADER_ROW + 1,
        col: 0,
        fieldId: '',
        message: '无法读取剪贴板，请使用 Ctrl+V 粘贴',
      });
      return;
    }
    if (!text.trim()) return;
    const origin = sheetApi.selectionOrigin();
    if (!origin) return;
    const matrix = parseMatrix(text);
    if (!matrix.length) return;
    const resolved = resolveRegion(matrix, origin.row, origin.col);
    if ('reason' in resolved) {
      onReject(resolved);
      return;
    }
    writeRegion(matrix, origin.row, origin.col, resolved.customs);
  };

  const detach = () => {
    if (!host) return;
    host.removeEventListener('paste', onPaste, true);
    host = null;
  };

  const attach = (el: HTMLElement) => {
    detach();
    host = el;
    // 捕获阶段先于 Univer 自身的 paste 处理，才能拦住整次粘贴
    el.addEventListener('paste', onPaste, true);
  };

  onBeforeUnmount(detach);

  return { attach, detach, snapshotSelection, applyText };
};
