// BI 填报表格（bi-fill-grid）—— 粘贴约束
// ============================================================================
// 职责：在编辑态拦截「多单元格」剪贴板粘贴，四类情况整次拒绝并把首个非法格回传宿主：
//   1. 超出列范围（右侧没有对应列）；
//   2. 覆盖表头行；
//   3. 含项目 / 项目分区列（这两类只能弹框手选，粘贴会把 custom 里的 id/code 弄丢）；
//   4. 含非法值（按列类型与 rules 本地判定：数值 / 百分比 / 日期 / 选项 / 长度 / 正则 / 区间）。
//
// 实现口径：
//   - 用 DOM 捕获阶段的 paste 事件取剪贴板 text/plain，命中拒绝时 preventDefault + 停止冒泡，
//     Univer 的原生粘贴就不会执行（整次拒绝，不做部分成功 / 静默截断）；
//   - 单格粘贴一律放行（保留原生行为，编辑框内粘贴片段不应被拦）；
//   - 组件不弹任何全局提示，拒绝原因通过 onReject 回调交给宿主自行展示。
// ============================================================================
import { onBeforeUnmount, type Ref } from 'vue';
import {
  DATE_PATTERN,
  HEADER_ROW,
  isOptionType,
  isOptionValue,
  isPickerType,
  normalizeDate,
  percentNumber,
  type ColDef,
} from './schema';
import type { FillSheet } from './use-fill-sheet';
import type { FillPasteRejectedPayload } from '../types';

export interface FillPasteOptions {
  sheetApi: FillSheet;
  defs: Ref<ColDef[]>;
  /** 当前是否允许录入（非填报态直接放行，交给只读守卫处理） */
  canEdit: () => boolean;
  /** 拒绝回调：宿主自行决定提示方式 */
  onReject: (payload: FillPasteRejectedPayload) => void;
}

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

/** 剪贴板文本 → 二维矩阵（Excel / WPS 复制出的文本是 TSV；末尾空行去掉） */
const parseMatrix = (text: string): string[][] => {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  while (lines.length && lines[lines.length - 1] === '') lines.pop();
  return lines.map((line) => line.split('\t'));
};

/** 单格取值是否合法：返回空串表示通过，否则返回可读原因 */
const invalidReason = (d: ColDef, raw: string): string => {
  const value = raw.trim();
  // 空格子视为清空，交给必填校验，粘贴阶段不拦
  if (!value) return '';
  if (d.type === 'number') {
    const n = Number(value);
    if (Number.isNaN(n)) return '需为数值';
    if (d.rules?.integer && !Number.isInteger(n)) return '需为整数';
    if (d.rules?.min !== undefined && n < d.rules.min) return `不能小于 ${d.rules.min}`;
    if (d.rules?.max !== undefined && n > d.rules.max) return `不能大于 ${d.rules.max}`;
    return '';
  }
  if (d.type === 'percent') {
    const n = percentNumber(value);
    if (n === null) return '需为百分比（如 12%）';
    if (d.rules?.min !== undefined && n < d.rules.min) return `不能小于 ${d.rules.min}%`;
    if (d.rules?.max !== undefined && n > d.rules.max) return `不能大于 ${d.rules.max}%`;
    return '';
  }
  if (d.type === 'date') {
    if (DATE_PATTERN.test(value)) return '';
    return normalizeDate(value) ? '' : '格式应为 YYYY-MM-DD';
  }
  if (isOptionType(d.type) && d.options?.length && !isOptionValue(d, value)) return '不在可选项中';
  if (d.rules?.minLen !== undefined && value.length < d.rules.minLen) return `至少 ${d.rules.minLen} 个字符`;
  if (d.rules?.maxLen !== undefined && value.length > d.rules.maxLen) return `最多 ${d.rules.maxLen} 个字符`;
  if (d.rules?.pattern) {
    const re = reOf(d.rules.pattern);
    if (re && !re.test(value)) return d.rules.patternMsg || '格式不正确';
  }
  return '';
};

export const useFillPaste = (options: FillPasteOptions) => {
  const { sheetApi, defs, canEdit, onReject } = options;
  let host: HTMLElement | null = null;

  const rejectOf = (base: Omit<FillPasteRejectedPayload, 'message'>, reasonText: string): FillPasteRejectedPayload => ({
    ...base,
    message: `第 ${base.row - HEADER_ROW} 行${base.fieldId ? ` ${defs.value[base.col]?.label ?? ''}` : ''}：${reasonText}`,
  });

  /** 逐格检查，返回首个非法格；全部通过返回 null */
  const findFirstBad = (matrix: string[][], startRow: number, startCol: number): FillPasteRejectedPayload | null => {
    const list = defs.value;
    for (let r = 0; r < matrix.length; r += 1) {
      const row = startRow + r;
      if (row <= HEADER_ROW) {
        return rejectOf({ reason: 'header', row, col: startCol, fieldId: '' }, '粘贴区域覆盖表头，不能粘贴');
      }
      for (let c = 0; c < matrix[r].length; c += 1) {
        const col = startCol + c;
        if (col >= list.length) {
          return rejectOf({ reason: 'out-of-range', row, col, fieldId: '' }, `粘贴超出列范围（当前共 ${list.length} 列）`);
        }
        const d = list[col];
        if (isPickerType(d.type)) {
          return rejectOf({ reason: 'picker', row, col, fieldId: d.field }, '项目/项目分区列仅支持手动选择');
        }
        const reason = invalidReason(d, matrix[r][c]);
        if (reason) return rejectOf({ reason: 'invalid', row, col, fieldId: d.field }, reason);
      }
    }
    return null;
  };

  const onPaste = (e: ClipboardEvent) => {
    if (!canEdit()) return;
    const text = e.clipboardData?.getData('text/plain') ?? '';
    if (!text) return;
    const matrix = parseMatrix(text);
    const cellCount = matrix.reduce((n, line) => n + line.length, 0);
    // 单格粘贴保持原生行为（编辑框内粘贴片段不应被拦）
    if (cellCount <= 1) return;
    const origin = sheetApi.selectionOrigin();
    if (!origin) return;
    if (!defs.value.length) return;
    const bad = findFirstBad(matrix, origin.row, origin.col);
    if (!bad) return;
    // 整次拒绝：拦下原生粘贴并回报宿主
    e.preventDefault();
    e.stopPropagation();
    onReject(bad);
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

  return { attach, detach };
};
