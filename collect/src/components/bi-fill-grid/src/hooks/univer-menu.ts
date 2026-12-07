// Univer 右键菜单裁剪与命令守卫：三处位置（行头 / 内容区 / 表头）按业务清单瘦身，
// 并把「插列 / 删列」拦下交回组件业务链路（同步 defs），把「插行 / 删行」前置通知组件同步 rowId。
// 从 use-fill-sheet.ts 拆出，二者职责分离：本文件只碰菜单树与命令注册，不碰建表 / 读写。
//
// 形态差异（对齐 hlms 数据填报）：
//   · 查看态：三处菜单整组清空，右键不弹任何项；
//   · 设计态（create / edit）：单元格区不保留复制 / 剪切 / 粘贴（单元格本就不许录入）；
//   · 填报态（fill）：保留复制 / 剪切 / 粘贴，并把 Ctrl+C / Ctrl+X / Ctrl+V 与右键粘贴接管到组件链路。
// ============================================================================
import { CanceledError, ICommandService, IConfigService } from '@univerjs/presets';
import { IClipboardInterfaceService, IMenuManagerService } from '@univerjs/preset-sheets-core';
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

/**
 * 表头右键的列结构操作项（插列 / 删列）。
 *
 * 只有结构可编（设计 / 编辑态）才该出现：填报态宿主的表单结构已发布，插列 / 删列会让
 * `defs` 与网格错位，命令已被结构权限守卫吞掉，菜单里再留着就是"点了没反应"。
 *
 * ⚠️ 这三项**只能靠 config 的 hidden 按形态切**，绝不能去裁 `_menu.contextMenu.colHeader`：
 *    它们由 sheets-ui 在菜单打开的同一次流程里才注册进树，裁剪或"先复位再裁"都会把
 *    刚注册的那份删掉且不再恢复（实测设计态表头变空菜单、插入列 / 删除列彻底不可达）。
 *    走 config 的好处是每次打开菜单时 `_buildMenuSchema` 都重新读一遍，实时生效、随时可逆。
 */
const STRUCTURE_MENU_IDS = [
  INSERT_MULTI_COLS_LEFT_COMMAND_ID,
  INSERT_MULTI_COLS_RIGHT_COMMAND_ID,
  REMOVE_COL_CONFIRM_COMMAND_ID,
];

/** 复制 / 剪切 / 粘贴命令 id（@univerjs/ui 的 CopyCommand / CutCommand / PasteCommand） */
const COPY_COMMAND_ID = 'univer.command.copy';
const CUT_COMMAND_ID = 'univer.command.cut';
const PASTE_COMMAND_ID = 'univer.command.paste';
/** Ctrl+V 与 DOM paste 实际执行的命令 id（sheets-ui ClipboardController 内部触发） */
const PASTE_SHORT_KEY_COMMAND_ID = 'sheet.command.paste-by-short-key';
/**
 * 剪贴板相关命令集合。它们都是 multi 命令（registerMultipleCommand 注册），
 * 不能 unregister 后改成单命令，否则其它模块再注册多实现会抛
 * "Command has registered as a single command" —— 只能在执行前监听并抛 CanceledError 取消。
 */
const CLIPBOARD_COMMAND_IDS = new Set([COPY_COMMAND_ID, CUT_COMMAND_ID, PASTE_COMMAND_ID, PASTE_SHORT_KEY_COMMAND_ID]);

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
  /** 命令执行前监听（回调里抛 CanceledError 即取消本次命令） */
  beforeCommandExecuted?: (listener: (info: { id: string }) => void) => { dispose: () => void };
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

/** 「复制 / 剪切前」回调（快照项目类业务对象，供粘贴时按名称还原 id / code） */
type CopyCb = () => void;
/** 「右键粘贴」回调（text 为 null 表示剪贴板读取失败） */
type PasteCb = (text: string | null) => void;

/** 当前形态对菜单 / 剪贴板的影响（每次使用时实时读取，形态切换无需重装） */
export interface MenuModeState {
  /** 查看态：三处菜单清空、剪贴板命令全部取消 */
  view: boolean;
  /** 填报态：单元格可录入，保留剪贴板项 */
  editable: boolean;
  /** 结构可编（设计 / 编辑态）：表头才提供「在左侧 / 右侧插入列、删除选中列」。缺省按可编处理 */
  structure?: boolean;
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
 * 菜单节点快照：`_menu` 上的删除**不可逆**，裁掉的项不会有谁补回来（只有后到的插件 merge 偶尔补一部分）。
 * 只删不复位的写法实测后果是「进过一次查看态 → 树被清空 → 切回填报态三处菜单永久为空」，
 * 而中途某次 merge 又把复制/粘贴补回来，看起来就成了「同一份代码两次跑菜单不一样」。
 *
 * 复位口径用「见过的最大键集合」而不是"首次快照"：节点上的键只可能由插件 merge 变多、
 * 由我们裁剪变少，所以键数变多就刷新快照，变少就按快照复位——既能吃掉后到的 merge，
 * 也不会把已经裁掉的分组又算成"原有项"。
 * 快照是浅拷贝：值是同一批菜单项节点对象，工厂函数 / value$ 不能深拷贝。
 */
const nodeSnapshots = new WeakMap<MenuTreeNode, MenuTreeNode>();

/** 按「见过的最大键集合」复位节点：首次见 / 键变多时刷新快照，否则先复位成快照 */
const restoreNode = (node: MenuTreeNode) => {
  const snapshot = nodeSnapshots.get(node);
  const keys = Object.keys(node);
  if (!snapshot || keys.length > Object.keys(snapshot).length) {
    nodeSnapshots.set(node, { ...node });
    return;
  }
  keys.forEach((key) => {
    delete node[key];
  });
  Object.keys(snapshot).forEach((key) => {
    node[key] = snapshot[key];
  });
};

/**
 * 右键菜单按形态裁剪（清单分两块，实现手段不同）：
 *
 * 一、单元格与行头 —— 改 `_menu` 原始节点：
 *   填报态单元格：复制 / 剪切 / 粘贴 + 在上方插入 xx 行 + 在下方插入 xx 行 + 删除选中行
 *   设计态单元格：仅行操作（单元格不可录入，不提供剪贴板入口）
 *   查看态：单元格与行头整组清空
 *
 * ⚠️ 这两处必须改树，不能只用 config：菜单 config 只能按菜单项 id 全局显隐，区分不了
 *    「单元格」与「表头」；而单元格区还要多塞两个节点进去（见下面 borrow），config 做不到。
 *    - 单元格区原本没有「在下方插入行」，从行头那套节点复制过来（自带 xx 数量输入框，保留可编辑）；
 *    - 复制过来的节点与行头共用同一个 menuItemFactory，命令仍是原生插行 / 删行，表头守卫照常生效。
 *
 * 二、表头 —— 删 QUICK 组（树），列操作项显隐交给 config：
 *   表头清单（与数据中台填报一致）：在左侧插入列 / 在右侧插入列 / 删除选中列。
 *   树这一层只保留 `order` + Layout 组（删掉 Quick 的复制 / 剪切 / 粘贴），
 *   组内其余项（隐藏列 / 列宽 / 冻结…）由 config 的 hidden 过滤，插入列 / 删除列按结构权限切换
 *   （见 syncStructureMenuVisibility）。
 * ⚠️ 不能按 id 白名单裁 Layout 组内部：列操作项可能晚于 install 才被插件 merge 进来，
 *    那时按白名单裁等于清空整组且不会恢复（实测设计态表头右键变空菜单）。
 *
 * 幂等：menuChanged$ 每次触发都会重跑；节点先按快照复位再裁，形态来回切换不会越裁越空。
 */
const rebuildContextMenus = (menuManager: MenuManagerLike, isViewMode: boolean, isEditable: boolean) => {
  const root = Reflect.get(menuManager as object, '_menu') as MenuTreeNode | undefined;
  const positions = root?.[CTX_MENU_ROOT] as MenuTreeNode | undefined;
  if (!positions) return;
  const mainArea = positions[CTX_MAIN_AREA] as MenuTreeNode | undefined;
  const colHeader = positions[CTX_COL_HEADER] as MenuTreeNode | undefined;
  const rowHeader = positions[CTX_ROW_HEADER] as MenuTreeNode | undefined;
  if (!mainArea || !colHeader || !rowHeader) return;

  const mainLayout = (mainArea[CTX_LAYOUT_GROUP] as MenuTreeNode | undefined) ?? {};
  const rowLayout = (rowHeader[CTX_LAYOUT_GROUP] as MenuTreeNode | undefined) ?? {};

  // 先复位（吃掉插件后到的 merge / 还原上一形态裁掉的分组），再按当前形态裁
  restoreNode(mainArea);
  restoreNode(rowHeader);
  restoreNode(mainLayout);
  restoreNode(rowLayout);

  const keepOnly = (node: MenuTreeNode, keys: string[]) => {
    Object.keys(node).forEach((key) => {
      if (!keys.includes(key)) delete node[key];
    });
  };

  /*
   * 表头：只留 order + Layout（列结构操作），不要复制 / 剪切 / 粘贴 —— 与数据中台填报一致。
   *
   * ⚠️ 只删 colHeader 这一层，**不碰 colLayout 内部**：
   *    列操作项（在左侧 / 右侧插入列、删除选中列）可能晚于 install 才被插件 merge 进 LAYOUT 组，
   *    一旦按 id 白名单裁 colLayout，那时读到的是空组，会把整组清空并且再也不恢复
   *    （实测设计态表头右键变空菜单）。删到组这一层就没有这个问题 —— 组内该显示什么由 config 的
   *    hidden 决定（见 syncStructureMenuVisibility），后到的子项也能被 config 正确过滤。
   * ⚠️ 不做快照复位：这里永远不会删掉 LAYOUT 组，没有"删了补不回来"的风险，天然幂等。
   */
  keepOnly(colHeader, ['order', CTX_LAYOUT_GROUP]);

  // 查看态不提供右键菜单：只保留 order（菜单管理器渲染依赖），其余项全部删除。
  // 查看态的表头右键由只读守卫在 window 捕获阶段整次拦掉（见 use-input-guards）。
  if (isViewMode) {
    keepOnly(mainArea, ['order']);
    keepOnly(rowHeader, ['order']);
    return;
  }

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

  // 单元格：填报态保留复制/剪切/粘贴；设计态单元格不可录入，只留 Layout（行操作）
  if (isEditable) keepQuickAndLayout(mainArea);
  else keepOnly(mainArea, ['order', CTX_LAYOUT_GROUP]);
  keepOnly(mainLayout, ['order']);
  borrow(mainLayout, rowLayout, INSERT_ROWS_ABOVE_MENU_ID, 0);
  borrow(mainLayout, rowLayout, INSERT_ROWS_AFTER_MENU_ID, 1);
  borrow(mainLayout, rowLayout, REMOVE_ROW_CONFIRM_MENU_ID, 2);
};

/**
 * 右键菜单裁剪与命令守卫。
 * 订阅回调由上层注册（重复调用覆盖旧的）；install 必须在建表、插件注册完成后调用。
 * getSheet / getSelection / getMode 用 getter 传入，避免持有响应式引用。
 */
export const useUniverMenu = (
  getSheet: () => USheet | null,
  getSelection: () => FillSelection | null,
  getMode: () => MenuModeState = () => ({ view: false, editable: true }),
) => {
  /** 表头右键要插入列的订阅者。原生插列只改网格列、defs 不变，必须拦下交回业务链路 */
  let columnInsertCb: ColumnInsertCb | null = null;
  /** 表头右键要删除列的订阅者（同理，原生删列会让 defs 与网格错位） */
  let columnDeleteCb: ColumnDeleteCb | null = null;
  /** 插入行：原生命令照常执行，执行前回调通知组件同步 rowId（返回 true 表示拦截命令） */
  let rowInsertCb: RowInsertCb | null = null;
  /** 删除行：同上，执行前回调通知组件清理 rowId */
  let rowDeleteCb: RowDeleteCb | null = null;
  /** 复制 / 剪切前快照回调（项目类业务对象） */
  let copyCb: CopyCb | null = null;
  /** 右键粘贴回调（交回组件统一校验与还原） */
  let pasteCb: PasteCb | null = null;
  /** 菜单变更订阅：插入列菜单项需要在每次菜单合并后重新打补丁 */
  let menuPatchSub: { unsubscribe: () => void } | null = null;
  /** 剪贴板命令执行前拦截器 */
  let clipboardGuard: { dispose: () => void } | null = null;
  /** 菜单重裁剪入口：形态切换后由 refresh 调用 */
  let reapplyMenus: (() => void) | null = null;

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
  /** 订阅"复制 / 剪切前"（快照项目类业务对象） */
  const onCopyRequest = (cb: CopyCb) => {
    copyCb = cb;
  };
  /** 订阅"粘贴"（text 为 null 表示剪贴板读取失败） */
  const onPasteRequest = (cb: PasteCb) => {
    pasteCb = cb;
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

    /**
     * 表头列操作项按结构权限显隐。
     *
     * config 的 `hidden` 会被 MenuManagerService 转成菜单项的 `hidden$` observable（渲染层只认它，
     * 直接给菜单项对象写 `hidden: true` 是无效的），且每次打开菜单时 `_buildMenuSchema` 都重新读 config，
     * 所以切形态时改 config 即可生效，不需要（也不能）动菜单树。
     * setConfig 不触发 menuChanged$，不会和下面的订阅形成回环。
     */
    const syncStructureMenuVisibility = (available: boolean) => {
      const config: Record<string, { hidden: boolean }> = {};
      STRUCTURE_MENU_IDS.forEach((id) => {
        config[id] = { hidden: !available };
      });
      configService?.setConfig('menu', config, { merge: true });
    };

    const menuManager = injector?.get(IMenuManagerService) as unknown as MenuManagerLike | undefined;
    const applyContextMenuPatch = () => {
      if (!menuManager) return;
      const { view, editable, structure } = getMode();
      // 先裁剪树（单元格/行头只留业务清单），再改插入列的文案（节点被裁剪后仍是同一批工厂）
      rebuildContextMenus(menuManager, view, editable);
      // 查看态菜单已整组清空，无需再给插入列改文案
      if (!view) patchInsertColumnMenu(menuManager);
      // 表头列操作：查看态一律收起，其余按结构权限（缺省可编）
      syncStructureMenuVisibility(!view && (structure ?? true));
    };
    reapplyMenus = applyContextMenuPatch;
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
    /*
     * 剪贴板命令接管（只监不替换：multi 命令不能 unregister 后改单命令）：
     *   · 非填报态（查看 / 设计）连同 Ctrl+C / Ctrl+X / Ctrl+V 一起取消；
     *   · 填报态复制 / 剪切执行前先快照项目类业务对象，供粘贴按名称还原 id / code；
     *   · Ctrl+V 由组件的 DOM paste 监听完成校验与写入，这里取消原生粘贴避免写两遍；
     *   · 右键粘贴取消原生粘贴，异步读剪贴板文本后交回组件统一链路。
     */
    clipboardGuard?.dispose();
    clipboardGuard =
      commandService?.beforeCommandExecuted?.((info) => {
        if (!getMode().editable) {
          if (CLIPBOARD_COMMAND_IDS.has(info.id)) throw new CanceledError();
          return;
        }
        if (info.id === COPY_COMMAND_ID || info.id === CUT_COMMAND_ID) {
          copyCb?.();
          return;
        }
        if (info.id === PASTE_SHORT_KEY_COMMAND_ID) {
          if (pasteCb) throw new CanceledError();
          return;
        }
        if (info.id === PASTE_COMMAND_ID) {
          if (!pasteCb) return;
          const cb = pasteCb;
          /** 读剪贴板文本后交回组件（右键粘贴的原生命令已被取消，不能直接取 Univer 的剪贴板模型） */
          const pasteFromClipboard = async () => {
            let text: string | null = null;
            try {
              const clipboard = injector?.get(IClipboardInterfaceService) as { readText?: () => Promise<string> } | undefined;
              const value = await clipboard?.readText?.();
              text = typeof value === 'string' ? value : null;
            } catch {
              text = null;
            }
            cb(text);
          };
          // 先发起异步读剪贴板，再同步取消原生粘贴
          pasteFromClipboard().catch(() => undefined);
          throw new CanceledError();
        }
      }) ?? null;
  };

  /** 形态切换后重裁剪菜单（菜单树按查看 / 设计 / 填报三套保留项，切换后必须刷新） */
  const refresh = () => {
    reapplyMenus?.();
  };

  /** 销毁：退订菜单变更、清空命令拦截与订阅者 */
  const dispose = () => {
    menuPatchSub?.unsubscribe();
    menuPatchSub = null;
    clipboardGuard?.dispose();
    clipboardGuard = null;
    reapplyMenus = null;
    columnInsertCb = null;
    columnDeleteCb = null;
    rowInsertCb = null;
    rowDeleteCb = null;
    copyCb = null;
    pasteCb = null;
  };

  return {
    install,
    refresh,
    dispose,
    onInsertColumnRequest,
    onDeleteColumnRequest,
    onInsertRowRequest,
    onDeleteRowRequest,
    onCopyRequest,
    onPasteRequest,
  };
};

export type UniverMenu = ReturnType<typeof useUniverMenu>;
