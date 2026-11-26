// 输入守卫：在画布容器捕获层拦下「会改数据或弹菜单」的输入。
// 从 bi-fill-grid.vue 拆出，两种场景共用一套监听，handler 内按当前格判断：
//   1. 查看态：拦 dblclick / cut / paste / contextmenu / 可打印键与删除键，选区与滚动仍可用；
//   2. 填报态的项目 / 分区列：只拦键盘改字与 cut（单格粘贴由 use-fill-paste 拦截），
//      dblclick 与右键必须放行——前者打开选择器，后者要能插入 / 删除行。
// 依赖通过 getter 传入，不持有响应式引用；监听在 attach 时一次性装上、detach 时移除。
// ============================================================================
const READONLY_BLOCKED_KEYS = new Set(['Delete', 'Backspace', 'Enter', 'F2']);

interface InputGuardsOptions {
  /** 画布容器（挂载后才有值） */
  getContainer: () => HTMLElement | undefined;
  /** 当前是否允许改单元格 */
  canEditCell: () => boolean;
  /** 当前活动格是否为项目 / 项目分区列（这两类只能由选择器写入） */
  isPickerCell: () => boolean;
}

export const useInputGuards = ({ getContainer, canEditCell, isPickerCell }: InputGuardsOptions) => {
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
  /** 查看态（非可编辑）下拦掉这些交互；可编辑态一律放行 */
  const blockIfReadOnly = (e: Event) => {
    if (!canEditCell()) blockEvent(e);
  };

  const attach = () => {
    const el = getContainer();
    if (!el || guardedEl) return;
    el.addEventListener('keydown', onCanvasKeydown, true);
    el.addEventListener('cut', onCanvasCut, true);
    el.addEventListener('dblclick', blockIfReadOnly, true);
    el.addEventListener('paste', blockIfReadOnly, true);
    el.addEventListener('contextmenu', blockIfReadOnly, true);
    guardedEl = el;
  };
  const detach = () => {
    if (!guardedEl) return;
    guardedEl.removeEventListener('keydown', onCanvasKeydown, true);
    guardedEl.removeEventListener('cut', onCanvasCut, true);
    guardedEl.removeEventListener('dblclick', blockIfReadOnly, true);
    guardedEl.removeEventListener('paste', blockIfReadOnly, true);
    guardedEl.removeEventListener('contextmenu', blockIfReadOnly, true);
    guardedEl = null;
  };

  return { attach, detach };
};
