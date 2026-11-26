// Univer 右键菜单裁剪与命令守卫：三处位置（行头 / 内容区 / 表头）按业务清单瘦身，
// 并把「插列 / 删列」拦下交回组件业务链路（同步 defs），把「插行 / 删行」前置通知组件同步 rowId。
// 从 use-fill-sheet.ts 拆出，二者职责分离：本文件只碰菜单树与命令注册，不碰建表 / 读写。
// ============================================================================
import { ICommandService, IConfigService } from '@univerjs/presets';
import { IMenuManagerService } from '@univerjs/preset-sheets-core';
import { HEADER_ROW } from '../utils/schema';
import type { FillSelection } from '../../types';
import type { USheet } from '../utils/univer-types';

/**
 * 右键菜单瘦身：三处位置（行头 / 内容区 / 表头）统一裁剪。
 *
 * ⚠️ Univer 1.3 的菜单配置按「菜单项 id」**全局**生效：同 id 出现在多个位置会一起隐藏，
 *    没有按位置（行头 / 内容区 / 表头）过滤的公开配置。
 *    好在本轮三处要保留的项互不冲突，被砍的共享项（选择性复制 / 选择性粘贴 / 清除 /
 *    保护行列 / 转换为数字）在三处也都不需要，所以一份全局配置即可。
 *
 * 三处保留：
 *   · 行头：复制 / 剪切 / 粘贴 / 在上方插入 xx 行 / 在下方插入 xx 行 / 删除选中行
 *   · 内容区：复制 / 剪切 / 粘贴 / 插入 → 在上方插入行 / 删除 → 删除选中行、删除选中列
 *   · 表头：复制 / 剪切 / 粘贴 / 在左侧、右侧插入 xx 列 / 删除选中列
 *
 * ⚠️ 与实际需求的差异来自 Univer 1.3 菜单本身没有对应项（不是漏配）：
 *   1. 内容区没有「在下方插入行」（只有插入子菜单里的「在上方插入行」）；
 *   2. 表头只有列操作，没有行操作（「在下方插入行」「删除选中行」在表头不存在）。
 */
const HIDDEN_CONTEXT_MENU_CONFIG: Record<string, { hidden: boolean }> = {
  // 三处都不需要
  'sheet.menu.copy-special': { hidden: true }, // 选择性复制
  'sheet.menu.paste-special': { hidden: true }, // 选择性粘贴
  'sheet.menu.clear-selection': { hidden: true }, // 清除
  'sheet.contextMenu.text-to-number': { hidden: true }, // 转换为数字
  'sheet.contextMenu.permission': { hidden: true }, // 保护行列

  // 行头独有：隐藏行 / 显示隐藏行 / 适合数据 / 冻结 / 行高
  'sheet.command.hide-row-confirm': { hidden: true },
  'sheet.command.set-selected-rows-visible': { hidden: true },
  'sheet.command.set-row-is-auto-height': { hidden: true },
  'sheet.row-header-menu.sheet-frozen': { hidden: true },
  'sheet.command.set-row-height': { hidden: true },

  // 内容区独有：插入列 / 单元格右移下移 / 删除后左移上移 / 冻结 / 排序（sort preset 注入）
  'sheet.command.insert-col-before': { hidden: true },
  'sheet.command.insert-range-move-right-confirm': { hidden: true },
  'sheet.command.insert-range-move-down-confirm': { hidden: true },
  'sheet.command.delete-range-move-left-confirm': { hidden: true },
  'sheet.command.delete-range-move-up-confirm': { hidden: true },
  'sheet.menu.sheet-frozen': { hidden: true },
  'sheet.menu.sheets-sort-ctx': { hidden: true },

  // 表头独有：隐藏列 / 显示隐藏列 / 列宽 / 自动列宽 / 冻结
  'sheet.command.hide-col-confirm': { hidden: true },
  'sheet.command.set-selected-cols-visible': { hidden: true },
  'sheet.command.set-worksheet-col-width': { hidden: true },
  'sheet.command.set-col-auto-width': { hidden: true },
  'sheet.column-header-menu.sheet-frozen': { hidden: true },
};

/** 插入行命令 id（@univerjs/sheets 内部常量，未从包入口导出） */
const INSERT_ROW_COMMAND_ID = 'sheet.command.insert-row';
/** 删除行命令 id（同上） */
const REMOVE_ROW_COMMAND_ID = 'sheet.command.remove-row';
/** 表头「在左侧插入列」命令 id（同上） */
const INSERT_MULTI_COLS_LEFT_COMMAND_ID = 'sheet.command.insert-multi-cols-before';
/** 表头「在右侧插入列」命令 id（同上） */
const INSERT_MULTI_COLS_RIGHT_COMMAND_ID = 'sheet.command.insert-multi-cols-right';
/** Direction.UP 的枚举值（core 未在公开类型里导出 Direction） */
const INSERT_DIRECTION_UP = 0;
/**
 * 两个插入列菜单项去掉数量输入框后的固定文案。
 * 本页一次只插 1 列，数量对用户没有意义，菜单上只需说明插在左侧还是右侧。
 * （官方 locale 只有「在左侧插入列」，没有右侧对应 key，这里直接写中文，经 LocaleService.t
 *   解析不到 key 会原样返回。）
 */
const SINGLE_COLUMN_MENU_TITLES: Record<string, string> = {
  [INSERT_MULTI_COLS_LEFT_COMMAND_ID]: '在左侧插入列',
  [INSERT_MULTI_COLS_RIGHT_COMMAND_ID]: '在右侧插入列',
};

/** 表头「删除选中列」命令 id（同上） */
const REMOVE_COL_CONFIRM_COMMAND_ID = 'sheet.command.remove-col-confirm';

/** ContextMenuPosition / ContextMenuGroup 的枚举值（@univerjs/ui 内部常量，未从包入口导出） */
const CTX_MENU_ROOT = 'contextMenu';
const CTX_MAIN_AREA = 'contextMenu.mainArea';
const CTX_COL_HEADER = 'contextMenu.colHeader';
const CTX_ROW_HEADER = 'contextMenu.rowHeader';
const CTX_QUICK_GROUP = 'contextMenu.quick';
const CTX_LAYOUT_GROUP = 'contextMenu.layout';

/** 复用行头那套原生菜单项 id：插入行带 xx 数量输入框，删除行自带「删整行」语义 */
const INSERT_ROWS_ABOVE_MENU_ID = 'sheet.command.insert-multi-rows-above';
const INSERT_ROWS_AFTER_MENU_ID = 'sheet.command.insert-multi-rows-after';
const REMOVE_ROW_CONFIRM_MENU_ID = 'sheet.command.remove-row-confirm';

/** CommandService 中本文件用到的部分，避免依赖 @univerjs/core 的完整类型 */
interface CommandServiceLike {
  hasCommand: (id: string) => boolean;
  unregisterCommand: (id: string) => void;
  registerCommand: (command: unknown) => unknown;
}

/** 行操作命令的参数（只关心方向与起始行） */
interface RowCommandParams {
  direction?: number;
  range?: { startRow?: number };
}

/** MenuManagerService 中本文件用到的部分 */
interface MenuManagerLike {
  menuChanged$?: { subscribe: (fn: () => void) => { unsubscribe: () => void } };
}

/** 菜单项工厂：入参是 injector accessor，返回菜单项描述 */
type MenuItemFactoryLike = (accessor: unknown) => Record<string, unknown>;

/** 菜单树节点：MenuManagerService._menu 的原始结构（只做结构裁剪，不解释内部语义） */
type MenuTreeNode = Record<string, unknown>;

/** injector 的最小读取面：univer 内部服务按 token 取，避免依赖完整类型 */
interface InjectorLike {
  get: (token: unknown) => unknown;
}

/** 菜单模块安装入口的入参 */
interface MenuInstallParams {
  injector: InjectorLike | undefined;
  configService: IConfigService | undefined;
}

/** 「表头右键要插入列」回调（页面打开新增列抽屉，在指定下标插入业务列） */
type ColumnInsertCb = (params: { index: number }) => void;
/** 「表头右键要删除列」回调（页面走业务链路删列，同步 defs） */
type ColumnDeleteCb = (params: { start: number; count: number }) => void;
/** 「右键插入行」回调（返回 true 表示拦截命令） */
type RowInsertCb = (params: { startRow: number; count: number; direction: number }) => boolean;
/** 「右键删除行」回调（返回 true 表示拦截命令） */
type RowDeleteCb = (params: { startRow: number; count: number }) => boolean;

/**
 * 给已注册命令包一层前置守卫。
 * Univer 1.3 没有公开的命令拦截 API，只能先取原实现、注销、再注册一个带守卫的包装：
 * shouldBlock 返回 true 时直接返回 false，命令不执行；其余情况原样透传给原实现。
 *
 * ⚠️ CommandService 没有公开读取已注册命令的入口，这里用 Reflect 取内部 `_commandRegistry`。
 *    版本固定在 Univer 1.3，升级时若内部字段改名需要同步调整。
 */
const guardCommand = (
  commandService: CommandServiceLike | undefined,
  commandId: string,
  shouldBlock: (params: RowCommandParams) => boolean,
) => {
  if (!commandService?.hasCommand(commandId)) return;
  const registry = Reflect.get(commandService, '_commandRegistry') as
    | { getCommand: (id: string) => [Record<string, unknown>] | null }
    | undefined;
  const originalCommand = registry?.getCommand(commandId)?.[0];
  const originalHandler = originalCommand && Reflect.get(originalCommand, 'handler');
  if (!originalCommand || typeof originalHandler !== 'function') return;
  const handler = originalHandler as (accessor: unknown, params: unknown) => unknown;
  commandService.unregisterCommand(commandId);
  commandService.registerCommand({
    ...originalCommand,
    handler: async (accessor: unknown, params: RowCommandParams) => {
      if (shouldBlock(params ?? {})) return false;
      return handler(accessor, params);
    },
  });
};

/** 已经包过的工厂（menuChanged$ 会多次触发，靠它避免重复包装） */
const patchedMenuFactories = new WeakSet<object>();

/**
 * 表头右键「在左侧 / 右侧插入 xx 列」：把数量输入框改成固定文案（固定 1 列，禁止修改）。
 *
 * ⚠️ 为什么不能走菜单 config：Univer 1.3 的菜单 config 只支持覆盖 type/icon/title/tooltip
 *    与 hidden/disabled/activated，改不了 label —— 而数量输入框（MenuItemInput）就挂在 label 上。
 *    只能替换菜单项自己的 menuItemFactory：返回项去掉 label 后渲染层只画 title 一行纯文本，
 *    不再渲染输入框；value$ / disabled$ / hidden$ 原样保留，可点击性与显隐判断不变。
 *    真正插入仍由 guardCommand 拦下来走「打开列设置抽屉」的业务链路（一次 1 列）。
 *
 * ⚠️ `_menu` 是 MenuManagerService 的内部结构（与 guardCommand 取 _commandRegistry 同一处理思路），
 *    版本固定在 Univer 1.3，升级时若字段改名需要同步调整。
 */
const patchInsertColumnMenu = (menuManager: MenuManagerLike) => {
  const walk = (record: unknown) => {
    if (!record || typeof record !== 'object') return;
    Object.entries(record as Record<string, unknown>).forEach(([key, value]) => {
      if (!value || typeof value !== 'object') return;
      const node = value as Record<string, unknown>;
      const title = SINGLE_COLUMN_MENU_TITLES[key];
      const factory = node.menuItemFactory;
      if (title && typeof factory === 'function' && !patchedMenuFactories.has(factory)) {
        const original = factory as MenuItemFactoryLike;
        const patched: MenuItemFactoryLike = (accessor) => {
          const item = { ...original(accessor) };
          delete item.label;
          item.title = title;
          return item;
        };
        patchedMenuFactories.add(patched);
        node.menuItemFactory = patched;
      }
      walk(value);
    });
  };
  walk(Reflect.get(menuManager as object, '_menu'));
};

/**
 * 单元格 / 表头右键菜单按业务清单裁剪（其余分组整组移除）：
 *   单元格：复制 / 剪切 / 粘贴 + 在上方插入 xx 行 + 在下方插入 xx 行 + 删除选中行
 *   表头：  复制 / 剪切 / 粘贴 + 在左侧插入列 + 在右侧插入列 + 删除选中列
 *
 * ⚠️ 菜单 config 只能按菜单项 id 全局显隐，区分不了「单元格」与「表头」，所以只能改 _menu 原始节点：
 *    - 单元格区原本没有「在下方插入行」，从行头那套节点复制过来（自带 xx 数量输入框，保留可编辑）；
 *    - 复制过来的节点与行头共用同一个 menuItemFactory，命令仍是原生插行 / 删行，表头守卫照常生效。
 *
 * 幂等：menuChanged$ 每次触发都会重跑，预设事后塞进来的分组（排序等）会被再次清掉。
 */
const rebuildContextMenus = (menuManager: MenuManagerLike) => {
  const root = Reflect.get(menuManager as object, '_menu') as MenuTreeNode | undefined;
  const positions = root?.[CTX_MENU_ROOT] as MenuTreeNode | undefined;
  if (!positions) return;
  const mainArea = positions[CTX_MAIN_AREA] as MenuTreeNode | undefined;
  const colHeader = positions[CTX_COL_HEADER] as MenuTreeNode | undefined;
  const rowHeader = positions[CTX_ROW_HEADER] as MenuTreeNode | undefined;
  if (!mainArea || !colHeader || !rowHeader) return;
  const mainLayout = mainArea[CTX_LAYOUT_GROUP] as MenuTreeNode | undefined;
  const colLayout = colHeader[CTX_LAYOUT_GROUP] as MenuTreeNode | undefined;
  const rowLayout = rowHeader[CTX_LAYOUT_GROUP] as MenuTreeNode | undefined;
  if (!mainLayout || !colLayout || !rowLayout) return;

  const keepOnly = (node: MenuTreeNode, keys: string[]) => {
    Object.keys(node).forEach((key) => {
      if (!keys.includes(key)) delete node[key];
    });
  };
  // 除 Quick（复制/剪切/粘贴）与 Layout 外，其余分组（格式 / 冻结 / 权限 / 排序…）整组移除
  const keepQuickAndLayout = (position: MenuTreeNode) => {
    Object.keys(position).forEach((key) => {
      if (key !== 'order' && key !== CTX_QUICK_GROUP && key !== CTX_LAYOUT_GROUP) delete position[key];
    });
  };
  const borrow = (target: MenuTreeNode, source: MenuTreeNode, id: string, order: number) => {
    const node = source[id] as MenuTreeNode | undefined;
    if (node) target[id] = { ...node, order };
  };

  // 单元格：复制/剪切/粘贴 + 插入行（上/下，带 xx 数量输入）+ 删除选中行
  keepQuickAndLayout(mainArea);
  keepOnly(mainLayout, ['order']);
  borrow(mainLayout, rowLayout, INSERT_ROWS_ABOVE_MENU_ID, 0);
  borrow(mainLayout, rowLayout, INSERT_ROWS_AFTER_MENU_ID, 1);
  borrow(mainLayout, rowLayout, REMOVE_ROW_CONFIRM_MENU_ID, 2);

  // 表头：复制/剪切/粘贴 + 在左侧/右侧插入列 + 删除选中列
  keepQuickAndLayout(colHeader);
  keepOnly(colLayout, ['order', INSERT_MULTI_COLS_LEFT_COMMAND_ID, INSERT_MULTI_COLS_RIGHT_COMMAND_ID, REMOVE_COL_CONFIRM_COMMAND_ID]);
};

/**
 * 右键菜单裁剪与命令守卫。
 * 订阅回调由上层注册（重复调用覆盖旧的）；install 必须在建表、插件注册完成后调用。
 * getSheet / getSelection 用 getter 传入，避免持有响应式引用。
 */
export const useUniverMenu = (
  getSheet: () => USheet | null,
  getSelection: () => FillSelection | null,
) => {
  /** 表头右键要插入列的订阅者。原生插列只改网格列、defs 不变，必须拦下交回业务链路 */
  let columnInsertCb: ColumnInsertCb | null = null;
  /** 表头右键要删除列的订阅者（同理，原生删列会让 defs 与网格错位） */
  let columnDeleteCb: ColumnDeleteCb | null = null;
  /** 插入行：原生命令照常执行，执行前回调通知组件同步 rowId（返回 true 表示拦截命令） */
  let rowInsertCb: RowInsertCb | null = null;
  /** 删除行：同上，执行前回调通知组件清理 rowId */
  let rowDeleteCb: RowDeleteCb | null = null;
  /** 菜单变更订阅：插入列菜单项需要在每次菜单合并后重新打补丁 */
  let menuPatchSub: { unsubscribe: () => void } | null = null;

  /** 订阅"表头右键插入列"（左/右插入都走这里） */
  const onInsertColumnRequest = (cb: ColumnInsertCb) => {
    columnInsertCb = cb;
  };
  /** 订阅"表头右键删除列" */
  const onDeleteColumnRequest = (cb: ColumnDeleteCb) => {
    columnDeleteCb = cb;
  };
  /** 订阅"右键插入行" */
  const onInsertRowRequest = (cb: RowInsertCb) => {
    rowInsertCb = cb;
  };
  /** 订阅"右键删除行" */
  const onDeleteRowRequest = (cb: RowDeleteCb) => {
    rowDeleteCb = cb;
  };

  /**
   * 表头插入列的目标下标（0-based，对应 defs 下标）。
   * after=true 取选区右边界之后，否则取选区左边界。
   * 表头右键会把整列选中，选区即"右键的那一列"；无选区时退化到活动单元格。
   */
  const currentColumnInsertIndex = (after: boolean): number => {
    const ws = getSheet();
    const sel = getSelection();
    if (ws && sel) {
      const col = ws.getRange(sel.a1).getColumn();
      return after ? col + sel.cols : col;
    }
    const base = ws?.getActiveCell()?.getColumn() ?? 0;
    return after ? base + 1 : base;
  };

  /**
   * 表头右键「删除选中列」的目标范围（0-based，对应 defs 下标）。
   * 表头右键会整列选中，选区列数与起始列就是用户要删的列；无选区时退化为活动单元格单列。
   */
  const currentSelectedColumns = (): { start: number; count: number } | null => {
    const ws = getSheet();
    const sel = getSelection();
    if (ws && sel) {
      return { start: ws.getRange(sel.a1).getColumn(), count: sel.cols };
    }
    const base = ws?.getActiveCell()?.getColumn();
    return base === undefined ? null : { start: base, count: 1 };
  };

  /**
   * 安装菜单裁剪与命令守卫。
   * configService / menuManager 都必须在建表后取：createUniver 返回时插件尚未注册完，
   * config 会被插件默认值整体覆盖，菜单树也可能还是空的。
   */
  const install = ({ injector, configService }: MenuInstallParams) => {
    // 'menu' 是 @univerjs/ui 的菜单配置 key（未导出常量），行头 / 单元格 / 表头三处都读它
    configService?.setConfig('menu', HIDDEN_CONTEXT_MENU_CONFIG, { merge: true });

    const menuManager = injector?.get(IMenuManagerService) as unknown as MenuManagerLike | undefined;
    const applyContextMenuPatch = () => {
      if (!menuManager) return;
      // 先裁剪树（单元格/表头只留业务清单），再改插入列的文案（节点被裁剪后仍是同一批工厂）
      rebuildContextMenus(menuManager);
      patchInsertColumnMenu(menuManager);
    };
    applyContextMenuPatch();
    menuPatchSub = menuManager?.menuChanged$?.subscribe(applyContextMenuPatch) ?? null;

    const commandService = injector?.get(ICommandService) as CommandServiceLike | undefined;
    /*
     * 表头行保护：表头固定占网格第 0 行（HEADER_ROW），
     *   · 在表头上方插入行会把表头挤到下一行；
     *   · 删除选中行若包含表头行会直接删掉表头；
     * 两者都会让 readRecords / 数据验证 / 条件格式按 row 0 取表头的逻辑全部错位。
     * 只拦「向上插入到表头」和「删除范围包含表头」，数据行之间的插入 / 删除不受影响。
     */
    guardCommand(commandService, INSERT_ROW_COMMAND_ID, (params) => {
      const startRow = params.range?.startRow ?? HEADER_ROW;
      if (params.direction === INSERT_DIRECTION_UP && startRow <= HEADER_ROW) return true;
      // Univer 的命令参数类型只声明了 startRow，多行插入时可能带 endRow，这里按实际结构取
      const range = params.range as { startRow?: number; endRow?: number } | undefined;
      const count = range?.endRow !== undefined ? range.endRow - startRow + 1 : 1;
      return rowInsertCb?.({ startRow, count, direction: params.direction ?? 1 }) ?? false;
    });
    guardCommand(commandService, REMOVE_ROW_COMMAND_ID, (params) => {
      const startRow = params.range?.startRow;
      if (startRow !== undefined && startRow <= HEADER_ROW) return true;
      const safeStart = startRow ?? HEADER_ROW + 1;
      const range = params.range as { startRow?: number; endRow?: number } | undefined;
      const count = range?.endRow !== undefined ? range.endRow - safeStart + 1 : 1;
      return rowDeleteCb?.({ startRow: safeStart, count }) ?? false;
    });
    /*
     * 表头「在左侧 / 右侧插入列」：拦下原生插列，改走业务链路（打开新增列抽屉，在 defs 指定下标插入）。
     * 没有订阅者时不拦截，保持原生行为（避免"点了没反应"）。
     */
    guardCommand(commandService, INSERT_MULTI_COLS_LEFT_COMMAND_ID, () => {
      if (!columnInsertCb) return false;
      columnInsertCb({ index: currentColumnInsertIndex(false) });
      return true;
    });
    guardCommand(commandService, INSERT_MULTI_COLS_RIGHT_COMMAND_ID, () => {
      if (!columnInsertCb) return false;
      columnInsertCb({ index: currentColumnInsertIndex(true) });
      return true;
    });
    /*
     * 表头「删除选中列」：同样拦下原生删列，交回业务链路删 defs（见 use-fill-ops.ts 的 removeColumn）。
     * 没有订阅者时不拦截，保持原生行为。
     */
    guardCommand(commandService, REMOVE_COL_CONFIRM_COMMAND_ID, () => {
      if (!columnDeleteCb) return false;
      const picked = currentSelectedColumns();
      if (!picked) return false;
      columnDeleteCb(picked);
      return true;
    });
  };

  /** 销毁：退订菜单变更、清空订阅者 */
  const dispose = () => {
    menuPatchSub?.unsubscribe();
    menuPatchSub = null;
    columnInsertCb = null;
    columnDeleteCb = null;
    rowInsertCb = null;
    rowDeleteCb = null;
  };

  return {
    install,
    dispose,
    onInsertColumnRequest,
    onDeleteColumnRequest,
    onInsertRowRequest,
    onDeleteRowRequest,
  };
};

export type UniverMenu = ReturnType<typeof useUniverMenu>;
