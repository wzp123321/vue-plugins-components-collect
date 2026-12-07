// 输入守卫：在画布容器捕获层拦下「会改数据或弹菜单」的输入。
// 从 bi-fill-grid.vue 拆出，两种场景共用一套监听，handler 内按当前格判断：
//   1. 查看态：拦 dblclick / cut / paste / contextmenu / 可打印键与删除键，选区与滚动仍可用；
//   2. 非录入态（含设计态）的项目 / 分区列：只拦键盘改字与 cut（单格粘贴由 use-fill-paste 拦截），
//      dblclick 与右键必须放行——前者打开选择器，后者要能插入 / 删除行、也要能弹列操作菜单。
// 依赖通过 getter 传入，不持有响应式引用；监听在 attach 时一次性装上、detach 时移除。
// ============================================================================
const READONLY_BLOCKED_KEYS = new Set(['Delete', 'Backspace', 'Enter', 'F2']);

interface InputGuardsOptions {
  /** 画布容器（挂载后才有值） */
  getContainer: () => HTMLElement | undefined;
  /** 当前是否允许改单元格 */
  canEditCell: () => boolean;
  /** 是否查看态：只有查看态才拦「弹菜单 / 复制粘贴」这类不改数据的交互 */
  isViewMode: () => boolean;
  /** 当前活动格是否为项目 / 项目分区列（这两类只能由选择器写入） */
  isPickerCell: () => boolean;
}

export const useInputGuards = ({ getContainer, canEditCell, isViewMode, isPickerCell }: InputGuardsOptions) => {
  let guardedEl: HTMLElement | null = null;

  const blockEvent = (e: Event) => {
    e.preventDefault();
    e.stopPropagation();
  };

  const onCanvasKeydown = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (canEditCell() && !isPickerCell()) return;
    if (e.key.length === 1 || READONLY_BLOCKED_KEYS.has(e.key)) blockEvent(e);
  };
  const onCanvasCut = (e: Event) => {
    if (!canEditCell() || isPickerCell()) blockEvent(e);
  };
  /**
   * 查看态才拦右键 / 双击 / 粘贴。
   * ⚠️ 不能按「不可录入」判断：设计态单元格同样不可录入，但必须能右键弹列操作菜单、
   *    双击打开项目选择器，按 canEditCell 判会把设计态的菜单一起挡掉。
   */
  const blockIfReadOnly = (e: Event) => {
    if (isViewMode()) blockEvent(e);
  };

  /**
   * 查看态：在 window 捕获阶段整次拦掉右键。
   * 只挂容器不够——实测容器捕获阶段拦下后，表头那一路仍会弹出（早先"查看态没有表头菜单"
   * 其实是靠把菜单树裁空换来的，代价是切回设计态后插入列 / 删除列永久不可达）。
   * window 捕获一定早于任何 document / 元素上的监听器，拦在这里最干净，也不必动菜单树。
   */
  const blockViewMenuOpen = (e: MouseEvent) => {
    if (!isViewMode()) return;
    // 只拦右键（pointerdown / mousedown 的 button === 2）；左键点击、拖选照常
    if (e.type !== 'contextmenu' && e.button !== 2) return;
    const el = getContainer();
    if (!el || !(e.target instanceof Node) || !el.contains(e.target)) return;
    e.preventDefault();
    // 必须 stopImmediatePropagation：Univer 的菜单和我们一样挂在捕获阶段，
    // 只 stopPropagation 的话同层后续监听器照样会跑，菜单还是会弹出来
    e.stopImmediatePropagation();
  };

  const attach = () => {
    const el = getContainer();
    if (!el || guardedEl) return;
    el.addEventListener('keydown', onCanvasKeydown, true);
    el.addEventListener('cut', onCanvasCut, true);
    el.addEventListener('dblclick', blockIfReadOnly, true);
    el.addEventListener('paste', blockIfReadOnly, true);
    el.addEventListener('contextmenu', blockIfReadOnly, true);
    window.addEventListener('contextmenu', blockViewMenuOpen, true);
    window.addEventListener('pointerdown', blockViewMenuOpen, true);
    guardedEl = el;
  };
  const detach = () => {
    if (!guardedEl) return;
    guardedEl.removeEventListener('keydown', onCanvasKeydown, true);
    guardedEl.removeEventListener('cut', onCanvasCut, true);
    guardedEl.removeEventListener('dblclick', blockIfReadOnly, true);
    guardedEl.removeEventListener('paste', blockIfReadOnly, true);
    guardedEl.removeEventListener('contextmenu', blockIfReadOnly, true);
    window.removeEventListener('contextmenu', blockViewMenuOpen, true);
    window.removeEventListener('pointerdown', blockViewMenuOpen, true);
    guardedEl = null;
  };

  return { attach, detach };
};
