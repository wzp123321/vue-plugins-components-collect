// 鼠标/剪贴板交互协调层：右键上下文菜单 / 复制粘贴 / 网格高度自适应 / window 级事件生命周期
// 三个子状态机已抽出：useFillHandle（填充手柄）、useCopyMarquee（复制蚂蚁线）、useGridKeys（键盘导航），
// 本 hook 负责装配三者、协调跨状态机动作（如 Esc 同时关菜单 + 消蚂蚁线）并统一管理监听生命周期。
//
// 右键菜单口径对齐 Univer 录入台：按**位置**（单元格 / 表头 / 行头）与**形态**给不同的项，
// 查看态一处都不弹；右键不再触发列设置抽屉（点表头才是配置入口）。
import { reactive, ref, onMounted, onBeforeUnmount } from 'vue';
import type { Ref } from 'vue';
import { ElMessage } from 'element-plus';
import type { GridCore } from './useGridCore';
import type { GridIO } from './useGridIO';
import type { GridFindReplace } from './useGridFindReplace';
import type { GridOps } from './useGridOps';
import type { CellSelection } from './useCellSelection';
import type { Row } from '../types';
import { useFillHandle } from './useFillHandle';
import { useCopyMarquee } from './useCopyMarquee';
import { useGridKeys } from './useGridKeys';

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

/** 右键落点区域：单元格 / 表头 / 行头（序号列） */
export type MenuZone = 'cell' | 'header' | 'rowhead';

/**
 * 鼠标 / 剪贴板交互协调层：右键上下文菜单 + 复制粘贴 + 网格高度自适应 + window 级事件生命周期。
 *
 * 在整体架构中的角色：本层是"装配中枢"——它实例化两个子状态机（useFillHandle 填充手柄、
 * useCopyMarquee 复制蚂蚁线）与 useGridKeys 键盘层，并负责协调跨状态机动作
 * （如 Esc 同时关菜单 + 消蚂蚁线）以及统一管理所有 window 级监听的挂载/卸载。
 * 关键约定：copy/paste/contextmenu 等事件必须挂 window（派发在 activeElement / 顶层 fixed 菜单上，
 * 挂在 gridWrapper 收不到），并用 gridActive 标志判作用域、输入框 target 豁免。
 *
 * @param core 核心状态实例
 * @param tableRef vxe 实例
 * @param deps 协调依赖：gridBox/gridWrapper 容器、io 剪贴板、find 查找、ops 数据操作、sel 选区、权限访问器
 */
export const useGridMouse = (
  core: GridCore,
  tableRef: Ref<any>,
  deps: {
    gridBox: Ref<HTMLElement | undefined>;
    gridWrapper: Ref<HTMLElement | undefined>;
    io: GridIO;
    find: GridFindReplace;
    ops: GridOps;
    sel: CellSelection;
    /** 单元格可录入（由形态派生） */
    canEditCell: () => boolean;
    /** 结构可编辑（由形态派生）：表头右键才有列操作 */
    canEditStructure: () => boolean;
    /** 查看态：不弹菜单、不接管剪贴板、不显示填充手柄 */
    isViewMode: () => boolean;
  },
) => {
  const { gridBox, gridWrapper, io, find, ops, sel, canEditCell, canEditStructure, isViewMode } = deps;

  // ===================== 子状态机装配 =====================
  const fill = useFillHandle(core, tableRef, sel, gridBox, canEditCell);
  const marquee = useCopyMarquee(core, tableRef, sel, gridBox);

  // ===================== 网格高度自适应 =====================
  const gridHeight = ref(560);
  let gridRO: ResizeObserver | null = null;
  const syncGridHeight = () => {
    const hgt = gridBox.value?.clientHeight ?? 0;
    if (hgt > 0) gridHeight.value = hgt;
  };

  // ===================== 右键上下文菜单 =====================
  const menu = reactive({
    show: false,
    zone: 'cell' as MenuZone,
    style: { top: '0px', left: '0px' },
    rowId: '',
    field: '',
    /** 表头所在可见列下标（插列位置用） */
    colIndex: -1,
    /** 当前选区覆盖的行数（行操作文案与数量基准） */
    rowCount: 1,
  });

  /**
   * 右键取格：坐标 → 表头 / 行头 / 数据格。
   * ⚠️ 坑：不能依赖 vxe 的 getActiveCell（非 OSS 方法、会拿到过期值），一律用坐标 →
   * .vxe-header--column / .vxe-body--row@rowid + .vxe-body--column@colid 降级解析。
   * 菜单（fixed 定位）打开时会遮住其它单元格，直接 elementFromPoint 会拿到菜单自身——
   * 故先将菜单临时隐身再取点，保证"菜单开着也能右键别处"。
   */
  const zoneFromPoint = (
    x: number,
    y: number,
  ): { zone: MenuZone; rowId: string; field: string; colIndex: number } | null => {
    const menuEl = document.querySelector('.dt-menu') as HTMLElement | null;
    const prevVis = menuEl?.style.visibility;
    if (menuEl) menuEl.style.visibility = 'hidden';
    const el = document.elementFromPoint(x, y) as HTMLElement | null;
    if (menuEl) menuEl.style.visibility = prevVis || '';
    if (!el) return null;

    const colIndexOf = (field: string): number => core.visibleDefs.value.findIndex((d) => d.field === field);

    // 表头：右键给"插入 / 删除列"
    const headerEl = el.closest('.vxe-header--column') as HTMLElement | null;
    if (headerEl) {
      const colid = headerEl.getAttribute('colid');
      const col = colid ? tableRef.value?.getColumnById?.(colid) : null;
      const field = col?.field ?? '';
      if (!field) return null;
      return { zone: 'header', rowId: '', field, colIndex: colIndexOf(field) };
    }

    // 数据区：行头（序号列）与普通单元格区分开——行头给"整行"语义
    const tr = el.closest('.vxe-body--row') as HTMLElement | null;
    const rowid = tr?.getAttribute('rowid');
    if (!rowid) return null;
    const td = el.closest('.vxe-body--column') as HTMLElement | null;
    const colid = td?.getAttribute('colid');
    const col = colid ? tableRef.value?.getColumnById?.(colid) : null;
    if (col?.type === 'seq') return { zone: 'rowhead', rowId: rowid, field: '', colIndex: -1 };
    const field = col?.field ?? '';
    if (!field) return null;
    return { zone: 'cell', rowId: rowid, field, colIndex: colIndexOf(field) };
  };

  /** 关闭右键菜单（点击空白 / 执行菜单项后调用） */
  const closeMenu = () => {
    menu.show = false;
  };

  // ⚠️ 坑：contextmenu 监听必须挂 window——菜单（fixed 定位）打开时会成为事件的 target，
  // 挂在 gridWrapper 上收不到"被菜单遮住的单元格"的右键；网格外右键则关菜单并放行原生菜单。
  const onContextMenu = (e: MouseEvent) => {
    const hit = zoneFromPoint(e.clientX, e.clientY);
    if (!hit) {
      menu.show = false;
      return;
    }
    // 查看态没有任何右键入口：连浏览器原生菜单一起挡掉，避免用户在只读页面上"看起来能做点什么"
    if (isViewMode()) {
      e.preventDefault();
      menu.show = false;
      return;
    }
    // 表头：结构不可编（填报态）时不给列操作入口 —— 与 Univer 的"表头只有列操作"口径一致
    if (hit.zone === 'header' && !canEditStructure()) {
      e.preventDefault();
      menu.show = false;
      return;
    }
    e.preventDefault();
    menu.zone = hit.zone;
    menu.field = hit.field;
    menu.colIndex = hit.colIndex;
    if (hit.rowId) {
      const row = core.allRows.value.find((r) => rowIdOf(r) === hit.rowId);
      if (!row) {
        menu.show = false;
        return;
      }
      menu.rowId = rowIdOf(row);
      // 右键落在已有选区内时保留框选（Excel 中选区内右键不清选区）；落在选区外则正常塌缩为单击格
      if (hit.field && sel.isCellSelected(rowIdOf(row), hit.field)) {
        sel.setCurrentKeepSel(row, hit.field);
      } else {
        core.currentCell.value = { row, field: hit.field || core.visibleDefs.value[0]?.field || '' };
        if (hit.field) sel.collapseTo(rowIdOf(row), hit.field);
      }
    } else {
      menu.rowId = '';
    }
    const rect = sel.selRect.value;
    menu.rowCount = rect ? rect.bottomIdx - rect.topIdx + 1 : 1;
    menu.style.top = `${e.clientY}px`;
    menu.style.left = `${e.clientX}px`;
    menu.show = true;
  };

  /**
   * 执行右键菜单动作。清单与 Univer 录入台一致：
   *   单元格（填报态）：复制 / 剪切 / 粘贴 / 清空内容 / 上方插入 N 行 / 下方插入 N 行 / 删除 N 行
   *   单元格（设计态）：仅行操作（单元格不可录入，不提供剪贴板入口）
   *   表头（结构可编）：在左侧插入列 / 在右侧插入列 / 删除选中列
   *   行头：与单元格同（整行语义由选区承载）
   * @param act 菜单动作标识
   */
  const menuAct = (act: string) => {
    const { rowId, field, colIndex } = menu;
    menu.show = false;
    const row = rowId ? core.allRows.value.find((r) => rowIdOf(r) === rowId) : null;
    const cellActs = ['copy', 'cut', 'paste', 'clear'];
    if (cellActs.includes(act) && (!canEditCell() || !row || !field)) return;
    const resultOf = (res: { ok: boolean; message?: string }) => {
      if (res.ok) ElMessage.success(res.message ?? '已完成');
      else ElMessage.warning(res.message ?? '操作失败');
    };
    switch (act) {
      case 'copy':
        io.copySelection().then((ok) => {
          if (ok) marquee.markCopied();
        });
        return;
      case 'cut':
        io.cutSelection().then((ok) => {
          if (ok) marquee.clearCopied();
        });
        return;
      case 'paste':
        io.pasteFromClipboard().then(() => marquee.clearCopied());
        return;
      case 'clear': {
        const rect = sel.selRect.value;
        // 有选区按选区清，否则只清右键落点格（不再用嵌套三目，读起来更容易核对）
        let targets: Row[] = [];
        if (rect) targets = sel.rectRows(rect);
        else if (row) targets = [row];
        const targetsFields = rect ? sel.rectFields(rect) : [field];
        if (!targets.length || !targetsFields.length) return;
        core.commitCells('清空内容', targets, () => {
          targets.forEach((r) => {
            targetsFields.forEach((f) => {
              const d = core.columnDefs.value.find((x) => x.field === f);
              r[f] = d && d.type === 'number' ? null : '';
              Object.assign(r, { __dirty: true });
            });
          });
        });
        targets.forEach((r) => targetsFields.forEach((f) => core.validateCell(r, f)));
        ElMessage.success('已清空');
        return;
      }
      case 'insert-row-above':
      case 'insert-row-below':
        resultOf({ ok: true, message: `已插入 ${ops.insertRows(act === 'insert-row-above' ? 'above' : 'below')} 行` });
        return;
      case 'delete-rows':
        ElMessage.success(`已删除 ${ops.deleteSelectedRows()} 行`);
        return;
      case 'insert-col-left':
      case 'insert-col-right':
        resultOf(ops.insertDefaultColumn(act === 'insert-col-left' ? colIndex : colIndex + 1));
        return;
      case 'delete-col':
        if (colIndex >= 0) resultOf(ops.removeCol(core.visibleDefs.value[colIndex]?.field ?? ''));
        break;
      default:
        break;
    }
  };

  // ===================== 键盘（子 hook） =====================
  const keys = useGridKeys(core, tableRef, sel, find, {
    gridBox,
    gridWrapper,
    // Esc 同时协调两个状态机：关右键菜单 + 取消复制蚂蚁线（Excel 中 Esc 即取消复制）
    onEscape: () => {
      closeMenu();
      marquee.clearCopied();
    },
    // Tab 到末行末尾自动续行：转调数据操作层的 addRow（返回新行供键盘层定位）
    appendRow: () => (canEditCell() ? ops.addRow() : null),
    // Ctrl+X 剪切需要剪贴板桥取选区 TSV
    io,
    canEditCell,
  });

  // ===================== 剪贴板 =====================
  const isFieldTarget = (t: EventTarget | null) => {
    const tag = (t as HTMLElement | null)?.tagName?.toLowerCase();
    return tag === 'input' || tag === 'textarea' || tag === 'select';
  };
  const onCopy = (e: ClipboardEvent) => {
    // 工具栏/查找条输入框内的复制放行原生行为，避免劫持用户复制文本
    if (isFieldTarget(e.target)) return;
    // 查看态不接管剪贴板：与 Univer「view 态取消 copy/cut/paste 命令」同一口径
    if (isViewMode()) {
      if (keys.gridActive.value) {
        e.preventDefault();
      }
      return;
    }
    // ⚠️ 坑：copy/paste 监听必须挂 window——剪贴板事件派发在 document.activeElement 上（点击单元格后
    // vxe 不做 DOM 聚焦，activeElement 仍是 body），挂在 gridWrapper 上不在事件路径上、永远收不到；
    // 用 gridActive 标志判作用域（输入框 target 已在前方豁免）。
    if (!keys.gridActive.value) return;
    const tsv = io.buildCopyTsv();
    if (tsv) {
      e.preventDefault();
      e.clipboardData?.setData('text/plain', tsv);
      // 复制成功即亮蚂蚁线（Excel 的标志性复制反馈），直到再次复制 / 粘贴 / Esc
      io.snapshotPickers();
      marquee.markCopied();
    }
  };
  const onPaste = (e: ClipboardEvent) => {
    if (isFieldTarget(e.target)) return;
    if (!keys.gridActive.value) return;
    // 不可录入 / 查看态：拦掉原生粘贴，避免把文本糊进只读表格（数据其实不会变，但视觉上会跳）
    if (!canEditCell()) {
      e.preventDefault();
      return;
    }
    const text = e.clipboardData?.getData('text');
    if (text) {
      e.preventDefault();
      io.applyPasteText(text);
      // Excel 语义：粘贴后源区域蚂蚁线消失（内容已落位，改为闪烁高亮目标区）
      marquee.clearCopied();
    }
  };

  // ===================== DOM 事件生命周期 =====================
  let bodyScrollEl: HTMLElement | null = null;
  // ⚠️ 坑：真正滚动的是 .vxe-table--body-inner-wrapper；外层 .vxe-table--body-wrapper 是 overflow:hidden 的定位壳
  // （绑滚动监听别绑错）。滚动时隐藏填充手柄（虚拟滚动下坐标会偏移）并重定位复制蚂蚁线（蚂蚁线随区域一起滚动）。
  const onBodyScroll = () => {
    fill.hideFillHandle();
    marquee.refreshCopyMarquee();
  };
  onMounted(() => {
    if (typeof ResizeObserver !== 'undefined' && gridBox.value) {
      gridRO = new ResizeObserver(() => syncGridHeight());
      gridRO.observe(gridBox.value);
    }
    window.addEventListener('copy', onCopy);
    window.addEventListener('paste', onPaste);
    window.addEventListener('contextmenu', onContextMenu);
    window.addEventListener('keydown', keys.onKeydown);
    window.addEventListener('mousedown', keys.onWinMouseDown);
    window.addEventListener('blur', keys.onWinBlur);
    window.addEventListener('click', closeMenu);
    bodyScrollEl = gridBox.value?.querySelector('.vxe-table--body-inner-wrapper') ?? null;
    bodyScrollEl?.addEventListener('scroll', onBodyScroll);
  });
  onBeforeUnmount(() => {
    gridRO?.disconnect();
    gridRO = null;
    window.removeEventListener('copy', onCopy);
    window.removeEventListener('paste', onPaste);
    window.removeEventListener('contextmenu', onContextMenu);
    window.removeEventListener('keydown', keys.onKeydown);
    window.removeEventListener('mousedown', keys.onWinMouseDown);
    window.removeEventListener('blur', keys.onWinBlur);
    window.removeEventListener('click', closeMenu);
    bodyScrollEl?.removeEventListener('scroll', onBodyScroll);
    bodyScrollEl = null;
  });

  return {
    // 网格高度
    gridHeight,
    syncGridHeight,
    // 填充手柄（子 hook 透出）
    ...fill,
    // 复制蚂蚁线（子 hook 透出）
    ...marquee,
    // 快捷键帮助（F1，来自键盘子 hook）
    helpVisible: keys.helpVisible,
    // 右键菜单
    menu,
    closeMenu,
    onContextMenu,
    menuAct,
  };
};

/**
 * useGridMouse 的返回类型别名：透出网格高度（gridHeight/syncGridHeight）、填充手柄、复制蚂蚁线、
 * 快捷键帮助（helpVisible）、右键菜单（menu/closeMenu/onContextMenu/menuAct）等供模板与事件绑定。
 */
export type GridMouse = ReturnType<typeof useGridMouse>;
