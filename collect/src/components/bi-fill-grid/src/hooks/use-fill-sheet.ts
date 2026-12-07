// Univer 网格底座：实例生命周期 / 表头与数据读写 / 数据验证 / 条件格式 / 选区与命令事件
// ============================================================================
// 本文件职责：
//   1. 创建与销毁 Univer 实例（OSS presets：core + sort + filter + find-replace +
//      data-validation，不含任何 @univerjs-pro/* 商业包）；
//   2. 把"列定义 + 记录数组"写进画布表格（表头行 + 数据行），以及把整表读回成记录数组；
//   3. 按列定义下发数据验证（下拉/数字区间）与列格式（文本/数值格式）；
//   4. 暴露选区信息（A1/尺寸/值矩阵）、命令执行信号（脏值重算触发）、明暗主题切换。
//
// 在整体架构中的角色：对应 vxe 版的 useGridCore + useGridColumns + useCellSelection 的底座部分。
//   Univer 的画布表格是数据唯一真相源，本层是"外部模型 ↔ 网格"的唯一读写通道；
//   上层 composables（rules / ops / io / find）一律通过这里读写，不直接碰 Facade API。
//
// 关键约定（踩坑记录）：
//   - Univer 实例绝不能被 Vue 响应式代理（会引发渲染异常与性能问题），只存普通变量；
//   - 类型走本目录 univer-types.ts 的最小声明面（原因见该文件头注释）；
//   - 表头占网格第 0 行，数据从第 1 行开始（HEADER_ROW + 1）；
//   - 数据验证按列区间下发（不是逐格），区间按"当前数据行数 + 余量"给，结构变化后必须重下发；
//   - 脏标记没有行对象可挂，改用"命令执行 → 去抖 → 与基线快照逐格比对"，见页面层 recomputeDirty。
// ============================================================================
import { ref, shallowRef } from 'vue';
import { DataValidationRenderMode, createUniver, IConfigService, LocaleType, mergeLocales, defaultTheme } from '@univerjs/presets';
import {
  AFTER_CELL_EDIT,
  SHEETS_NUMFMT_PLUGIN_CONFIG_KEY,
  SHEETS_UI_PLUGIN_CONFIG_KEY,
  SheetInterceptorService,
  UniverSheetsCorePreset,
} from '@univerjs/preset-sheets-core';
import UniverCoreZhCN from '@univerjs/preset-sheets-core/locales/zh-CN';
import { UniverSheetsSortPreset } from '@univerjs/preset-sheets-sort';
import UniverSortZhCN from '@univerjs/preset-sheets-sort/locales/zh-CN';
import { UniverSheetsFilterPreset } from '@univerjs/preset-sheets-filter';
import UniverFilterZhCN from '@univerjs/preset-sheets-filter/locales/zh-CN';
import { UniverSheetsFindReplacePreset } from '@univerjs/preset-sheets-find-replace';
import UniverFindReplaceZhCN from '@univerjs/preset-sheets-find-replace/locales/zh-CN';
import { UniverSheetsDataValidationPreset } from '@univerjs/preset-sheets-data-validation';
import UniverDataValidationZhCN from '@univerjs/preset-sheets-data-validation/locales/zh-CN';
import '@univerjs/preset-sheets-core/lib/index.css';
import {
  DEFAULT_DATA_ROWS,
  ENTRY_FONT_SIZE,
  ENTRY_ROW_HEIGHT,
  HEADER_BG_LIGHT,
  HEADER_BORDER_COLOR,
  HEADER_ROW,
  HEADER_ROW_HEIGHT,
  SHEET_COLUMN_COUNT,
  SHEET_ROW_COUNT,
  fromCellValue,
  isOptionType,
  isPickerType,
  isRawCellData,
  normalizePercentInput,
  optionNames,
  pickerCellValue,
  pickerValueFromCell,
  recordValueOf,
  setRecordValue,
  toCellValue,
  type ColDef,
  type EntryRecord,
} from '../utils/schema';
import { isPickerValue, type PickerType, type PickerValue } from '../utils/project-data';
import { useUniverMenu, type MenuModeState } from './univer-menu';
import type { FillSelection } from '../../types';
import type { UApi, UIRange, USheet, USheetInterceptorService, UWorkbook } from '../utils/univer-types';

/** univer 内部 injector 的最小读取面（服务按 token 取，不引完整类型） */
interface InjectorLike {
  get: (token: unknown) => unknown;
}

/**
 * Univer 主题：整体替换（ThemeService 不合并，必须全量透传 official defaultTheme）。
 *
 * ⚠️ 暗色**不要另传一套暗色主题**。Univer 的暗色是「反色」实现的：
 *   `CanvasColorService.getRenderColor()` 先按主题键解析出真实颜色，再在 `themeService.darkMode`
 *   为真时用反色矩阵把颜色翻过来。所以「暗色主题 + 打开暗黑开关」= 把已经很暗的颜色再翻成亮色，
 *   画布反而是白的（踩过两次的坑）。正确组合只有一种：**始终喂亮色基调主题 + toggleDarkMode(dark)**
 *   —— 白底翻黑、深字翻浅，React 浮层也同步走暗色，画布与浮层口径一致。
 *
 * ⚠️ 同理，任何「写进单元格的颜色」（如表头底色）都要写**亮色值**，让它被统一反转；
 *   若按 html.dark 写深色，反转后会变成亮色，表头在暗黑下反而发白。
 *
 * ⚠️ highlight.background[i].color 必须是「主题键路径」（如 "orange.400"），Univer 渲染时
 *   按 get(theme, color) 解析；填十六进制字符串会被解析成 theme["#ff8f1f"] → undefined 而失效。
 */
// 品牌主色尺：与 vxe(--dt-primary)/vtable-sheet(--bi-primary) 同源，选区 / 强调统一为这套蓝
const BRAND_PRIMARY_LIGHT = {
  50: '#eef2ff', 100: '#e2e9ff', 200: '#c9d6ff', 300: '#a9bcff', 400: '#7d97ff',
  500: '#2b5cf6', 600: '#1f4ee0', 700: '#1a40bd', 800: '#153399', 900: '#102678',
};

/**
 * 网格线颜色。Univer 默认线色是 gray.200 与 gray.900 按 7% 混合（≈#E8E8E8），
 * 在白底上几乎看不见；这里显式给一档能看清的浅灰 / 深灰。
 * 它不走主题反色（直接作为 strokeStyle），所以明暗必须各写一套。
 */
const GRIDLINE_LIGHT = '#dcdfe6';
const GRIDLINE_DARK = '#3a3f47';
/** 网格线颜色 mutation（Facade 没有 setGridlinesColor 方法，只能走内部 mutation；直接改 config 才会重绘） */
const GRIDLINES_COLOR_MUTATION_ID = 'sheet.mutation.set-gridlines-color';

const buildUniverTheme = () => {
  // 查找高亮：与 vxe 的 .cell-found（橙底）同源；color 用主题键路径，alpha 仿官方 0.28/0.14 两档
  const highlight = { background: {} as Record<number, { color: string; alpha: number }> };
  for (let i = 1; i <= 16; i += 1) {
    highlight.background[i] = { color: 'orange.400', alpha: i <= 8 ? 0.28 : 0.14 };
  }
  return {
    ...defaultTheme,
    primary: BRAND_PRIMARY_LIGHT,
    highlight,
  };
};

/** 命令执行后的去抖间隔（ms）：一次粘贴会连发多条命令，去抖后再重算统计与校验 */
const COMMAND_DEBOUNCE_MS = 260;

/**
 * 判定"点击"的最大指针位移（px）。
 * Univer 的 CellClicked 最终挂在浏览器的 click 事件上，而**拖拽结束后同样会补一个 click**：
 * 拖右下角 ▢ 填充柄做序列填充、按住拖选一片区域，松手都会走到 CellClicked。
 * 位移超过该阈值即视为拖拽，不当作"点了这个单元格"（页面据此决定要不要弹院区选择框）。
 */
const CLICK_SLOP_PX = 4;

/**
 * 创建并托管 Univer 实例。
 * 返回的读写方法全部是命令式的（内部读 Facade API），调用方不必关心实例细节。
 */
export const useFillSheet = (options: { getMode?: () => MenuModeState } = {}) => {
  // Univer 实例与 API：绝不能进 ref/reactive（会代理内部模型导致渲染异常）
  let univerInstance: { dispose: () => void } | null = null;
  let apiInstance: UApi | null = null;
  /** 当前工作簿句柄：清空选区等命令需要 unitId */
  let workbookRef: UWorkbook | null = null;
  /** 画布容器：用来挂指针监听（判断"这次到底是不是一次点击"） */
  let containerEl: HTMLElement | null = null;
  /**
   * 本次按下的位置与按键；pointerup 时用来算位移、并排除右键。
   * 右键在 canvas 上同样会产生 pointerdown / pointerup，不记按键会把「右键表头」也算成一次点击，
   * 于是右键菜单刚弹出就被打开列设置抽屉（实测：右键那一刻 el-drawer 已经 open）。
   */
  let pointerStart: { x: number; y: number; button: number } | null = null;
  /**
   * "用户点中了某一格"的订阅者（页面用它弹下拉列表、弹院区选择框）。
   *
   * ⚠️ 没有用 Univer 的 `CellClicked` 事件：sheets-ui 那边是
   *   `FUniver._initObserverListener` 在「出现 sheet + Lifecycle ≥ Rendered」时才订阅
   *   `HoverManagerService.currentClickedCell$`，本页实测始终收不到
   *   （DOM 的 pointerdown/mousedown/click 确实都落在 canvas 上，回调却不触发；
   *   早前"双击院区列弹选择框"其实也依赖它，所以那条路同样是哑的）。
   * 这里改成自己判：容器内 pointerdown → window pointerup，位移未超阈值即视为点击，
   * 再读当前选区左上角那一格。不依赖 Univer 内部事件时序，也天然排除拖选 / 拖填充柄。
   */
  let cellPickCb: ((params: { row: number; column: number }) => void) | null = null;
  /** 单元格编辑拦截器的清理函数：卸载时释放，避免拦截器残留 */
  let cellEditCleanup: (() => void) | null = null;
  const ready = ref(false);
  const sheet = shallowRef<USheet | null>(null);
  const selection = ref<FillSelection | null>(null);
  /** 命令执行计数：每有数据/结构变更自增一次，供上层用 watch 触发重算 */
  const revision = ref(0);
  /** 右键菜单裁剪与命令守卫：回调由上层注册，install 在建表后调用 */
  const menu = useUniverMenu(
    () => sheet.value,
    () => selection.value,
    options.getMode ?? (() => ({ view: false, editable: true })),
  );

  /**
   * 松手认定成"点击"后，把这次点中的格报给订阅者。
   *
   * 同步读 `getActiveCell()` 而不是 `selection` ref：Univer 的 selection 快照是在 pointerup
   * **之后**（click 阶段）才刷新的，pointerup 里读 ref 拿到的是 null（实测）；
   * 活动格则在 pointerdown 时就已经落到文档模型里，pointerup 读它拿到的就是这次点中的那一格。
   * 同步上报还有个额外好处：双击的 dblclick 回调能立刻拿到坐标（异步上报会晚于 dblclick）。
   * 单格点击才会走到这里（拖选 / 拖填充柄在 pointerup 就返回了），所以不必再校验选区大小。
   */
  const emitCellClick = () => {
    const cb = cellPickCb;
    const ws = sheet.value;
    if (!cb || !ws) return;
    const active = ws.getActiveCell();
    if (!active) return;
    cb({ row: active.getRow(), column: active.getColumn() });
  };

  let commandTimer: number | null = null;
  const bumpRevision = () => {
    if (commandTimer) window.clearTimeout(commandTimer);
    commandTimer = window.setTimeout(() => {
      commandTimer = null;
      revision.value++;
    }, COMMAND_DEBOUNCE_MS);
  };

  /**
   * 默认工作簿快照：单 sheet，列数一次给足，行数给「表头 + 默认 100 个数据行」。
   * 行数只是网格上限（rowCount），真正的空行由页面 seedData 写入 100 条空记录占位；
   * 「新增行」= 再追加一条空记录，与"点新增行才多一行"的口径一致。
   * 列配置里的默认值不写入单元格：填报页的行一律是空数据（makeEmptyRecord 用 emptyValueFor）。
   */
  const buildWorkbookData = () => ({
    id: 'univer-bi-entry',
    name: 'BI 数据录入',
    sheetOrder: ['sheet-bi-entry'],
    sheets: {
      'sheet-bi-entry': {
        id: 'sheet-bi-entry',
        name: '录入数据',
        // 新填报表单默认给足 100 个数据行（表头占第 0 行）；
        // 空行只占位不校验，录入时可直接往下填，不必先点「新增行」。
        rowCount: HEADER_ROW + 1 + DEFAULT_DATA_ROWS,
        columnCount: SHEET_COLUMN_COUNT,
        // 行高与字号对齐另两套录入台（vxe 行高 36 / 字号 12.5，vtable-sheet 行高 36 / 字号 12）。
        // Univer 默认 20px 行高 + 11pt 字号，三页并排时密度差最明显。
        defaultRowHeight: ENTRY_ROW_HEIGHT,
        // ff 接应用字体（与 .bi-page 同款字体栈），否则 Univer 用自带默认字体，三页并排时字形不一致。
        // vt: 2 = VerticalAlign.MIDDLE，36px 行高里文字居中，不然默认贴底显得局促。
        defaultStyle: {
          fs: ENTRY_FONT_SIZE,
          ff: "-apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Microsoft YaHei', sans-serif",
          vt: 2,
        },
        cellData: {},
      },
    },
  });

  // ===================== 指针监听：区分「点击」与「拖拽」 =====================
  /** 记录按下的起点与按键；松手时算位移，位移超阈值就标记"这次是拖拽" */
  const onPointerDown = (e: PointerEvent) => {
    pointerStart = { x: e.clientX, y: e.clientY, button: e.button };
  };
  const onPointerUp = (e: PointerEvent) => {
    const start = pointerStart;
    pointerStart = null;
    if (!start) return;
    // 仅左键（主键）算点击：右键留给上下文菜单，中键 / 侧键不产生业务动作
    if (start.button !== 0) return;
    if (Math.hypot(e.clientX - start.x, e.clientY - start.y) > CLICK_SLOP_PX) return;
    emitCellClick();
  };
  const onPointerCancel = () => {
    pointerStart = null;
  };

  // ===================== 单元格编辑提交归一 =====================
  /**
   * 编辑提交的单元格数据归一。
   * Univer 会把「在已有内容后追加输入」判成富文本，落成 `{ p: 富文本快照, v: null }`，
   * 此后按 v 读值会整列读空（保存草稿少字段、校验误报必填）。这里转回纯文本并保留 s 样式，
   * 与「空单元格直接输入」的口径一致。
   */
  const normalizeEditedCell = (cell: unknown): unknown => {
    const source = cell as { p?: { body?: { dataStream?: string } } | null; v?: unknown } | null | undefined;
    if (!source || (source.v !== null && source.v !== undefined) || !source.p?.body) return cell;
    const text = String(source.p.body.dataStream ?? '').replace(/(\r\n)+$/, '');
    // 内容为空时 v / p 都是 null，无需处理
    if (!text) return cell;
    return { ...source, p: null, v: text };
  };

  /**
   * 注册单元格编辑提交拦截（AFTER_CELL_EDIT）。
   * 拦截器服务与 Univer 必须是同一个包实例，这里从 preset-sheets-core 取（它 re-export 了 @univerjs/sheets），
   * 与 buildWorkbookData 用的实例同源。
   */
  const installCellEditNormalizer = (injector: InjectorLike | undefined) => {
    const service = injector?.get(SheetInterceptorService) as USheetInterceptorService | undefined;
    if (!service?.writeCellInterceptor) return;
    try {
      cellEditCleanup =
        service.writeCellInterceptor.intercept(AFTER_CELL_EDIT, {
          // 内置默认拦截器优先级为 -1，这里用 0 保证先执行并直接返回归一结果
          priority: 0,
          handler: (cell) => normalizeEditedCell(cell),
        }) ?? null;
    } catch {
      // 拦截器不可用时退化为原始行为（仅在「追加输入」场景丢值），不影响其它录入
      cellEditCleanup = null;
    }
  };

  /** 初始化：挂载容器，实例化 Univer 并创建空工作簿 */
  const init = (container: HTMLElement) => {
    if (univerInstance) return;
    containerEl = container;
    container.addEventListener('pointerdown', onPointerDown, true);
    // pointerup / cancel 挂 window：拖到画布外松手也要能收到，否则抑制标记会漏
    window.addEventListener('pointerup', onPointerUp, true);
    window.addEventListener('pointercancel', onPointerCancel, true);
    const { univer, univerAPI } = createUniver({
      locale: LocaleType.ZH_CN,
      locales: {
        [LocaleType.ZH_CN]: mergeLocales(
          UniverCoreZhCN,
          UniverSortZhCN,
          UniverFilterZhCN,
          UniverFindReplaceZhCN,
          UniverDataValidationZhCN,
        ),
      },
      presets: [
        // 关掉 Univer 自带的 ribbon 工具条 / 公式栏 / 底部统计栏：页面用自有工具栏，
        // 避免与录入台的按钮组重复，也把纵向空间留给数据区
        UniverSheetsCorePreset({ container, header: false, toolbar: false, footer: false, formulaBar: false }),
        UniverSheetsSortPreset(),
        UniverSheetsFilterPreset(),
        UniverSheetsFindReplacePreset(),
        // showEditOnDropdown：弹层底部「编辑」会打开 Univer 自己的数据验证侧边栏，
        //   与页面的列配置抽屉形成两份真相源，关掉；
        // showSearchOnDropdown：搜索框在 SelectList 里是 autoFocus 的，会抢走键盘焦点，
        //   把"直接打字改值"变成"筛选选项"，而本页下拉列只有 3~5 个候选，用不上。
        UniverSheetsDataValidationPreset({ showEditOnDropdown: false, showSearchOnDropdown: false }),
      ],
    });
    univerInstance = univer as unknown as { dispose: () => void };
    /*
     * 关掉两类「文本格」提示。日期列 / 百分比列刻意存成**文本**（t: 4，见 toCellValue），
     * 而值长得像日期、百分比，Univer 就会一直劝你「转成数字」——业务上这两列本来就该是文本
     * （日期按 YYYY-MM-DD 原样编辑、百分比按 xxx% 编辑），转换语义是错的。两个开关分管两处：
     *
     *   1. SHEETS_UI_PLUGIN_CONFIG_KEY（sheets-ui）
     *      · disableForceStringMark —— 单元格左上角绿色小三角（FORCE_STRING_MARK #409f11）
     *      · disableForceStringAlert —— 「以文本形式存储」的提示
     *   2. SHEETS_NUMFMT_PLUGIN_CONFIG_KEY（sheets-numfmt-ui）的 disableTextFormatAlert
     *      —— 真正画在**选中格子左侧**那个黄底白色感叹号按钮的就是它：
     *      SheetsNumfmtCellAlertController 判定「文本格式(pattern '@') 且值能转数字」就 showAlert，
     *      弹层里带「转换为数字」菜单，紧贴单元格左边界，看起来像单元格自带的图标。
     *      ⚠️ 只关前两个不够 —— 实测 config 读回两个 true，黄图标照样出现，必须把这第三个别上。
     *
     * ⚠️ 也不能靠「不给单元格设 pattern '@'」来绕：文本格式是编辑语义（否则 covertCellValue
     *    会把日期解析成序列号、百分比解析成小数）。格式必须留，提示必须关。
     */
    // IUniver.__getInjector() 是拿 IConfigService 的唯一入口（Facade 没暴露 config API）。
    // 方法名带下划线，用 Reflect 取避免命中 lint 的命名规则；取不到就跳过（只是多出提示图标，不影响录入）。
    const injectorGetter = Reflect.get(univer, '__getInjector') as (() => { get(token: unknown): unknown }) | undefined;
    const configService = injectorGetter?.call(univer)?.get(IConfigService) as IConfigService | undefined;
    const api = univerAPI as unknown as UApi;
    apiInstance = api;
    const workbook = api.createWorkbook(buildWorkbookData());
    workbookRef = workbook;
    sheet.value = workbook.getActiveSheet();
    /*
     * ⚠️ 必须等建表之后再写 config：createUniver 返回时插件还没注册完，插件注册会用
     * `[KEY, defaultPluginConfig]` 把同名 key 整体覆盖掉（实测提前写 → 读回只剩默认值，
     *  开关凭空消失）。
     */
    configService?.setConfig(
      SHEETS_UI_PLUGIN_CONFIG_KEY,
      { disableForceStringAlert: true, disableForceStringMark: true },
      { merge: true },
    );
    configService?.setConfig(SHEETS_NUMFMT_PLUGIN_CONFIG_KEY, { disableTextFormatAlert: true }, { merge: true });
    // 右键菜单裁剪与命令守卫（见 univer-menu.ts）：建表、插件注册完成后再装
    menu.install({
      injector: injectorGetter?.call(univer) as InjectorLike | undefined,
      configService,
    });
    // 单元格编辑提交归一：把「追加输入」产生的富文本落值转回纯文本
    installCellEditNormalizer(injectorGetter?.call(univer) as InjectorLike | undefined);

    // 选区变化：刷新状态栏（A1 地址 / 尺寸 / 值矩阵）
    workbook.onSelectionChange((ranges) => {
      const first = ranges[0];
      const ws = sheet.value;
      if (!first || !ws) {
        selection.value = null;
        return;
      }
      const range = ws.getRange(first as UIRange);
      const values = range.getValues();
      selection.value = {
        a1: range.getA1Notation(),
        rows: values.length,
        cols: values[0]?.length ?? 0,
        values,
      };
    });

    // 任何命令执行后都可能是数据变更：去抖后推进 revision
    workbook.onCommandExecuted(() => bumpRevision());
    ready.value = true;
  };

  /** 销毁：解绑实例，避免页面切走后残留渲染循环 */
  const destroy = () => {
    if (commandTimer) {
      window.clearTimeout(commandTimer);
      commandTimer = null;
    }
    cellEditCleanup?.();
    cellEditCleanup = null;
    menu.dispose();
    containerEl?.removeEventListener('pointerdown', onPointerDown, true);
    window.removeEventListener('pointerup', onPointerUp, true);
    window.removeEventListener('pointercancel', onPointerCancel, true);
    containerEl = null;
    pointerStart = null;
    cellPickCb = null;
    univerInstance?.dispose();
    univerInstance = null;
    apiInstance = null;
    workbookRef = null;
    sheet.value = null;
    selection.value = null;
    ready.value = false;
  };

  /**
   * 明暗主题：跟随站点 html.dark。
   *   - setTheme：始终是**亮色基调**（品牌灰阶/品牌色），暗色不另传主题——见 buildUniverTheme 注释，
   *     Univer 暗色是反色实现的，喂暗色主题会被翻回去；
   *   - toggleDarkMode：真正的明暗开关，画布反色 + React 浮层切暗色一起生效。
   */
  const setDark = (dark: boolean) => {
    if (!apiInstance) return;
    apiInstance.setTheme(buildUniverTheme());
    apiInstance.toggleDarkMode(dark);
    // 网格线：Univer 默认把 gray.200 与 gray.900 按 7% 混合，肉眼几乎看不到（原来就是这么淡）。
    // gridlinesColor 不经主题反色，明暗各给一档显式灰度。
    // ⚠️ Facade 的 FWorksheet 没有 setGridlinesColor（直接调会抛 "not a function"），
    //    只能走内部 mutation；用 mutation 而不是 set-gridlines-color 命令，避免每次切主题都往撤销栈里塞一条。
    const ws = sheet.value;
    const wb = workbookRef;
    if (ws && wb) {
      apiInstance
        .executeCommand(GRIDLINES_COLOR_MUTATION_ID, {
          color: dark ? GRIDLINE_DARK : GRIDLINE_LIGHT,
          unitId: wb.getId(),
          subUnitId: ws.getSheetId(),
        })
        .catch(() => undefined);
    }
  };

  /** 当前已有数据的最大行号（0-based，含表头）；无数据返回 -1 */
  const lastRow = (): number => sheet.value?.getLastRow() ?? -1;

  /** 当前数据行数（不含表头） */
  const dataRowCount = (): number => Math.max(0, lastRow() - HEADER_ROW);

  /**
   * 读整表：表头行跳过，按列定义把原始单元格矩阵还原成记录数组。
   * ⚠️ 用 getCellDatas() 而不是 getValues()：后者只返回 cell.v，院区列存在
   *    ICellData.custom 里的 id / code 会读不到，整列退化成空值。
   * ⚠️ 有日期列时**额外**读一次 getDisplayValues()：日期格的 v 是序列号（45352），
   *    "这是真日期还是随手敲的数字"只能靠显示文本区分（详见 schema.fromCellValue 的日期分支）。
   */
  const readRecords = (defs: ColDef[]): EntryRecord[] => {
    const ws = sheet.value;
    if (!ws || !defs.length) return [];
    const last = lastRow();
    if (last <= HEADER_ROW) return [];
    const range = ws.getRange(HEADER_ROW + 1, 0, last - HEADER_ROW, defs.length);
    const matrix = range.getCellDatas();
    const hasDate = defs.some((d) => d.type === 'date');
    const displays = hasDate ? range.getDisplayValues() : null;
    /*
     * clearContent 只清 v、保留样式，于是清空过的行会留下「只有 s 没有 v」的空壳单元格；
     * getLastRow() 仍把它算作有数据，读回来是一个对象，直接透传会被当成 [object Object] 的脏值，
     * 凭空判出一堆格式错误（实测 setData 覆盖旧数据后 100 行冒出 388 条错误）。
     * 这里统一把「没有 v / custom 的对象」按无值处理，与 isRawCellData 的判别口径保持一致。
     */
    const cellOf = (cell: unknown): unknown => (isRawCellData(cell) ? cell : undefined);
    return matrix.map((row, r) =>
      defs.reduce<EntryRecord>((rec, d, i) => {
        // 项目 / 项目分区：扁平化成 project__id / project__code / project__name 三个字段，
        // 与后端行结构一致；其余列直接写 field
        setRecordValue(rec, d, fromCellValue(d, cellOf(row[i]), displays?.[r]?.[i]));
        return rec;
      }, {}),
    );
  };

  /**
   * 百分比列：把用户直接在画布里敲进去的值归一成「xxx%」文本格。
   *
   * 为什么不在录入瞬间拦：Univer 的单元格编辑是原生画布文本输入，没有可挂载的"提交前"钩子；
   * 命令栈事件在**值写入之后**才发，故只能在 revision 里回扫。写回用 ICellData(t:4, pattern '@')
   * 钉死为文本，否则 "12%" 会被 Univer 再识别成数值格式，编辑框里就不再是 xxx%。
   * 幂等：只有归一后与现值不同才写，写回触发的下一次 revision 不会再有变化 → 不会自激。
   *
   * @returns 实际改写的格数（0 表示无需写回）
   */
  const normalizePercentCells = (defs: ColDef[]): number => {
    const ws = sheet.value;
    if (!ws) return 0;
    const last = lastRow();
    if (last <= HEADER_ROW) return 0;
    const percentCols = defs.map((d, i) => (d.type === 'percent' ? i : -1)).filter((i) => i >= 0);
    if (!percentCols.length) return 0;
    const range = ws.getRange(HEADER_ROW + 1, 0, last - HEADER_ROW, defs.length);
    const cells = range.getCellDatas();
    let changed = 0;
    cells.forEach((row, r) => {
      percentCols.forEach((c) => {
        const cell = row[c];
        const raw = cell && typeof cell === 'object' && 'v' in cell ? cell.v : cell;
        if (raw === null || raw === undefined || raw === '') return;
        const next = normalizePercentInput(raw);
        if (next === String(raw ?? '')) return;
        ws.getRange(HEADER_ROW + 1 + r, c).setValue({ v: next, t: 4, s: { n: { pattern: '@' } } });
        changed += 1;
      });
    });
    return changed;
  };

  // ===================== 单元格点击订阅与院区列读写 =====================
  /**
   * 订阅"用户点中了某一格"（row / column 均为 0-based）。
   * 信号源是容器内的指针抬起 + 当前单格选区，不是 Univer 的 CellClicked 事件（原因见 cellPickCb 注释）。
   * 只保留一份订阅，重复调用会覆盖旧的。
   */
  const onCellClick = (cb: (params: { row: number; column: number }) => void) => {
    cellPickCb = cb;
  };

  /** 读某个「弹框选择」单元格的当前值（项目 / 项目分区）：优先取 custom，手工输入导致 custom 丢失时按名称反查 */
  const getPickerValue = (row: number, col: number, type: PickerType): PickerValue | null => {
    const cell = sheet.value?.getRange(row, col).getCellDatas()[0]?.[0] ?? null;
    const value = pickerValueFromCell(type, cell);
    return isPickerValue(type, value) ? (value as unknown as PickerValue) : null;
  };

  /**
   * 写某个「弹框选择」单元格：v 存名称（原生渲染），custom 存完整业务对象。
   * 传 null 表示清空——必须同时把 custom 置 null，否则下次读回会拿到旧的 id/code。
   */
  const setPickerCell = (row: number, col: number, type: PickerType, value: PickerValue | null) => {
    const ws = sheet.value;
    if (!ws) return;
    ws.getRange(row, col).setValue(value ? pickerCellValue(type, value) : { v: '', custom: null });
  };

  /**
   * UniverSheetsFilterPreset 只注册了筛选能力，漏斗按钮由 SheetsFilterRenderController
   * 在 filterModel 有 range 时才绘制；本页隐藏了 ribbon（header:false / toolbar:false），
   * 没有官方的「开关筛选」菜单，所以必须主动 createFilter() 建筛选区。
   * 约束（对 1.3.0 源码核过）：createFilter 要求 endRow > startRow（至少表头 + 1 行），
   * 且表上已有 filter 时直接返回 null → 覆盖范围变化要先 remove() 再建。
   *
   * ⚠️ 筛选区范围 = 当前网格行数（不是固定的 SHEET_ROW_COUNT）。
   *    本页默认就是「表头 + 100 个数据行」，网格行数 = 1 + 数据行数，
   *    按 20000 建会直接抛 "Range is out of bounds"，整轮 applyChrome 中断。
   *    代价：
   *    1. 数据行较少时，filter 的下边框会落在可视区内（就是之前反馈的"蓝框"），行数越多越不明显；
   *    2. 行数涨过覆盖范围要 remove 重建，会清掉用户已设的筛选条件。
   *    这两点都是"范围不能越界"的必然结果。
   */
  const ensureFilter = (enabled = true) => {
    const ws = sheet.value;
    if (!ws) return;
    const existing = ws.getFilter();
    // 查看态不提供筛选入口：移除已有筛选区后直接返回，表头上不留漏斗图标
    if (!enabled) {
      existing?.remove();
      return;
    }
    const rowCount = Math.max(HEADER_ROW + 1, ws.getMaxRows());
    if (existing) {
      const r = existing.getRange().getRange();
      if (r.endColumn >= SHEET_COLUMN_COUNT - 1 && r.endRow >= rowCount - 1) return;
      // 旧版按数据范围建的窄 filter，或行数涨过覆盖范围 → 重建（会清掉已设筛选条件）
      existing.remove();
    }
    if (rowCount <= HEADER_ROW + 1) return;
    ws.getRange(0, 0, rowCount, SHEET_COLUMN_COUNT).createFilter();
  };

  /**
   * 结束单元格编辑并提交当前输入。
   * 宿主保存 / 提交前必须先 await 它再取数，否则「编辑框仍聚焦时点保存」读到的是上一次落格的值。
   * 提交后落格可能滞后一拍，故再等两个宏任务，保证随后的 readRecords 拿到最新值。
   */
  const endEditing = async (): Promise<void> => {
    const wb = workbookRef;
    if (!wb) return;
    if (wb.isCellEditing?.()) {
      await wb.endEditingAsync?.(true);
    }
    await new Promise<void>((resolve) => {
      window.setTimeout(resolve, 0);
    });
    await new Promise<void>((resolve) => {
      window.setTimeout(resolve, 0);
    });
  };

  /**
   * 关闭选区渲染（查看态）：去掉蓝框与行列头高亮。
   * render 单元可能晚于建表就绪，连续几帧重试直至生效；服务内部按上下文去重，多次调用无副作用。
   */
  const disableSelectionRender = () => {
    let remain = 6;
    const apply = () => {
      const wb = workbookRef;
      if (!wb) return;
      try {
        wb.disableSelection?.();
      } catch {
        return;
      }
      remain -= 1;
      if (remain > 0) window.requestAnimationFrame(apply);
    };
    window.requestAnimationFrame(apply);
  };

  /** 表头必填星号：固定红，明暗底都够读；不随主题切换重下发 */
  const REQUIRED_MARK_COLOR = '#f53f3f';

  /** 表头文字仍写纯文本（读回/复制口径不变），星号着色在 writeHeader 末尾用富文本覆盖 */
  const headerTextOf = (d: ColDef): string => (d.required ? `${d.label} *` : d.label);

  /** 写表头行（含样式：加粗 + 底色 + 居中 + 下边框 + 行高）。底色跟随站点暗黑，避免暗模式下仍是浅蓝灰 */
  const writeHeader = (defs: ColDef[]) => {
    const ws = sheet.value;
    if (!ws || !defs.length) return;
    const range = ws.getRange(HEADER_ROW, 0, 1, defs.length);
    range.setValues([defs.map(headerTextOf)]);
    range.setFontWeight('bold');
    // 恒写亮色表头底：暗黑由 Univer 反色统一处理（写暗色底会被反转成亮色，表头反而发白）
    range.setBackground(HEADER_BG_LIGHT);
    range.setHorizontalAlignment('center');
    range.setVerticalAlignment('middle');
    // 表头行比数据行高一档 + 一条下边框，把"列名区"和"数据区"分开（画布表格默认只有网格线，
    // 表头和数据行视觉上是一整片，行多时容易看串行）
    ws.setRowHeight(HEADER_ROW, HEADER_ROW_HEIGHT);
    range.setBorder('bottom', 1, HEADER_BORDER_COLOR);
    // 必填列的 " *" 单独着色：纯文本已写入，这里用官方 Builder 覆盖星号颜色。
    // 必须放在所有单元格级样式之后，否则后续 setFontWeight / setBackground 会把富文本重设掉。
    // ⚠️ 不要手写 IDocumentData：空 documentStyle 会让 Univer 自动行高计算拿到空 pages 而抛错。
    defs.forEach((d, i) => {
      if (!d.required || !apiInstance) return;
      // ⚠️ 富文本格**不吃**上面的 range.setFontWeight('bold')：带 p 的单元格走文档模型渲染，
      //    字重/字号都从 textRuns 取，单元格样式层只负责底色与对齐。实测富文本表头的笔画像素
      //    只有纯文本表头的一半（用户反馈"表头字体颜色不一致"，其实字都是纯黑，是丢了粗）。
      //    所以 label 段也必须显式 bold + fontSize，与纯文本表头视觉对齐。
      const rich = apiInstance
        .newRichText()
        .span(d.label, { bold: true, fontSize: ENTRY_FONT_SIZE })
        .span(' *', { bold: true, fontSize: ENTRY_FONT_SIZE, color: REQUIRED_MARK_COLOR });
      const doc = rich.getData();
      // 画布默认 isRenderStyle=FALSE（只画纯文本，忽略 textRuns 的颜色）。
      // 补开 TRUE，星号的红色才会真正落到 canvas；未开时读回模型有颜色但画布仍是白字。
      doc.documentStyle.renderConfig = { ...(doc.documentStyle.renderConfig ?? {}), isRenderStyle: 1 };
      ws.getRange(HEADER_ROW, i).setRichTextValueForCell(doc);
    });
  };

  /** 最近一次下发的冻结开关：网格行数变化后用它补下发（见 writeRecords） */
  let freezeFirstColState = false;

  /** 冻结：表头行恒冻结；freezeFirstCol 决定是否再冻结首列（本页传 false，不固定任何列） */
  const applyFreeze = (freezeFirstCol: boolean) => {
    freezeFirstColState = freezeFirstCol;
    const ws = sheet.value;
    if (!ws) return;
    ws.setFreeze({
      xSplit: freezeFirstCol ? 1 : 0,
      ySplit: HEADER_ROW + 1,
      startRow: HEADER_ROW + 1,
      startColumn: freezeFirstCol ? 1 : 0,
    });
  };

  /**
   * 写数据区：先清掉超出新数据量的历史残留，再整块 setValues（一次命令，撤销可整体回退）。
   * 矩阵允许「标量 + ICellData」混合：院区列的 toCellValue 返回 { v, custom }，
   * FRange.setValues 逐格调 covertCellValue，official 1.3.0 明确支持这种混合写法。
   *
   * 行数随数据同步：网格初始为「表头 + 默认 100 个数据行」（见 buildWorkbookData），
   * 空记录同样会占行（空串经 covertCellValue 变成 {v:''} 对象写入，不会剪掉），
   * 因此默认 100 行在 lastRow()/dataRowCount() 上可见；写入更多行时按需扩容；
   * 不做缩容 —— 删行的收缩由 Univer 原生 RemoveRowMutation 负责，而 clearContent 只清内容
   * 不清单元格样式，强行缩行会让 lastRow() 与实际可见行数打架。
   */
  const writeRecords = (defs: ColDef[], records: EntryRecord[]) => {
    const ws = sheet.value;
    if (!ws || !defs.length) return;
    const prevLast = lastRow();
    const rows = records.map((rec) => defs.map((d) => toCellValue(d, recordValueOf(d, rec))));
    const targetRowCount = HEADER_ROW + 1 + rows.length;
    if (rows.length && ws.getMaxRows() < targetRowCount) {
      ws.setRowCount(targetRowCount);
      // ⚠️ Univer 的 SetFrozenCommand 在 `ySplit >= rowCount` 时直接返回 false：
      //    网格行数扩容后按最近配置补一次，否则冻结可能不生效。
      applyFreeze(freezeFirstColState);
    }
    if (rows.length) {
      ws.getRange(HEADER_ROW + 1, 0, rows.length, defs.length).setValues(rows);
    }
    // 新数据比旧数据短：把尾巴清空，否则表头下方会残留上一批的旧行
    const staleStart = HEADER_ROW + 1 + rows.length;
    if (prevLast >= staleStart) {
      const staleRows = prevLast - staleStart + 1;
      ws.getRange(staleStart, 0, staleRows, SHEET_COLUMN_COUNT).clearContent();
      // clearContent 走 ClearSelectionContentCommand，不清 ICellData.custom；
      // 项目 / 项目分区列的残留 custom 会让 lastRow() 误判还有数据，必须显式清掉
      defs.forEach((d, i) => {
        if (!isPickerType(d.type)) return;
        const clearing = Array.from({ length: staleRows }, () => [{ v: '', custom: null }]);
        ws.getRange(staleStart, i, staleRows, 1).setValues(clearing);
      });
    }
    // 列数变少：清掉右侧残留列
    if (defs.length < SHEET_COLUMN_COUNT && prevLast > HEADER_ROW) {
      ws.getRange(HEADER_ROW, defs.length, prevLast - HEADER_ROW + 1, SHEET_COLUMN_COUNT - defs.length).clearContent();
    }
  };

  /** 列宽：按定义里的 px 值逐列设置（Univer 列宽单位即像素） */
  const applyColumnWidths = (defs: ColDef[]) => {
    const ws = sheet.value;
    if (!ws) return;
    defs.forEach((d, i) => ws.setColumnWidth(i, d.width));
  };

  /** 列可见性：隐藏列保留数据，只是不参与显示（与 vxe 的 visible=false 语义一致） */
  const applyColumnVisibility = (defs: ColDef[]) => {
    const ws = sheet.value;
    if (!ws) return;
    defs.forEach((d, i) => {
      if (d.visible) ws.showColumns(i);
      else ws.hideColumn(i);
    });
  };

  /**
   * 列级格式：数字右对齐、其余左对齐；字色全表统一走主题默认（不再按列类型分色）。
   *
   * 三条约束：
   *   1. **只刷真实数据行，一格余量都不给**。setHorizontalAlignment / setFontColor 最终走
   *      SetStyleCommand → createStyleCellValue → SetRangeValuesMutation，是**逐格建单元格对象**的；
   *      多刷 200 行留白 = 模型里凭空多 200 个带样式的空格 → getLastRow() 直接撑到那一行，
   *      页面上的「行数 / 改动」跟着虚高，行级校验还会把空行当数据去校验（实测刷 201 行 →
   *      状态栏显示行数 201、错误 1005）。这点与 applyDataValidation 不同：数据验证存在规则层，
   *      不建单元格，所以它能给 500 行余量，这里不能；
   *   2. 行数增长后要补刷（新行没有格式），由数据 / 列变化后的 applyChrome 重下发；
   *   3. 列类型变了必须重下发，所以每一列都显式复位字色，不假设"上次已经设过"——
   *      否则从旧版本带分色的列定义升级上来时，旧字色会残留。
   *
   * ⚠️ tabular-nums 做不到：画布文字走 canvas fillText，吃不到 font-variant-numeric，
   *    数字只能靠右对齐保证同位数按位对齐；下拉列的「药丸」标签同理需要自定义单元格渲染器（OSS 版没有）。
   */
  const applyColumnFormats = (defs: ColDef[]) => {
    const ws = sheet.value;
    const rows = dataRowCount();
    if (!ws || !defs.length || rows <= 0) return;
    defs.forEach((d, i) => {
      if (!d.visible) return;
      const range = ws.getRange(HEADER_ROW + 1, i, rows, 1);
      if (d.type === 'number' || d.type === 'percent') {
        // ⚠️ 右对齐在 Facade 里叫 'normal'：transformFacadeHorizontalAlignment 只认 left / center / normal，
        //    传 'right' 会直接 throw —— 而这里是 forEach 里第一条命令，抛出去会打断整个 applyChrome
        //    （表头/验证/冻结/筛选区全部不下发），表现出来只是"样式没生效"，排查成本很高。
        range.setHorizontalAlignment('normal');
      } else {
        range.setHorizontalAlignment('left');
      }
      // null = 清掉单元格级字色，回到 defaultStyle 的统一字号与主题默认色。
      // 不能省：列类型变更 / 旧配置残留时，这一格可能还挂着上一次写入的颜色。
      range.setFontColor(null);
      // 数据区显式常规字重：表头是 bold，样式/复制粘贴带过来时数据行会继承成粗体，
      // 这里统一压回 normal（本页没有字重编辑入口，不会覆盖用户手动设置）。
      range.setFontWeight('normal');
      if (d.type === 'date' || d.type === 'percent') {
        /*
         * 文本列显式打一次 pattern '@'：toCellValue 里塞的 `s: { n: { pattern: '@' } }` 是
         * **原样入库**（covertCellValue 见 isICellData 直接 return），cellData.s 仍是裸对象；
         * setNumberFormat 走标准命令，会把 s 换成样式表里的 ID，格式可被
         * getNumberFormat / 复制 / 导出稳定读到。
         * ⚠️ 它**不**负责关掉那个橙色感叹号角标 —— 角标的判断读的是 style.n.pattern（字段名不一致），
         *    由 initUniver 里的 disableForceStringAlert / disableForceStringMark 处理。
         */
        range.setNumberFormat('@');
      }
    });
  };

  /**
   * 下发数据验证。列类型只有两种会挂规则：
   *   - number 且配了 min/max → 数字区间（规则本身不画任何角标，不干扰录入）；
   *   - select → LIST 规则 + **renderMode: TEXT**（数值枚举 0）：静态只画纯文本，不画右侧那个常驻箭头
   *     （1.3.0 只有 ARROW/CUSTOM 才画，不传等同于 CUSTOM —— 早期"挂规则就整列常驻箭头"
   *     是把默认渲染模式当成了唯一形态，于是干脆不挂规则、改用自研弹层；
   *     另注意它是数值枚举，传字符串 'TEXT' 会被静默忽略、照样画箭头）。
   *     平时单元格与普通文本格一模一样；进入编辑态时由 Univer 原生弹出选项列表，选完自动收起。
   *   - showErrorMessage 置 false：非法值照常写入、不弹 Univer 自己的错误框，
   *     红框仍由行级校验（use-fill-rules.ts）统一负责，避免两套校验口径打架。
   * 区间按"数据行数 + 余量"给，避免每格一条规则把模型撑爆。
   */
  const applyDataValidation = (defs: ColDef[]) => {
    const ws = sheet.value;
    const api = apiInstance;
    if (!ws || !api) return;
    /*
     * ⚠️ 范围上界必须跟着网格行数走：新建表单默认 100 个数据行，行数由「新增行」继续往上长，
     *    若仍按"300 + 200 余量"给 500 行，Univer 会抛 "Range is out of bounds"，
     *    验证下发整体失败（下拉列没规则、数字区间不生效），控制台每次建表都报一条。
     *    网格行数不足时按实际行数下发；列 / 数据变化后由组件 applyChrome 重下发。
     */
    const maxCover = Math.max(0, ws.getMaxRows() - HEADER_ROW - 1);
    const cover = Math.min(SHEET_ROW_COUNT - HEADER_ROW - 1, maxCover, Math.max(dataRowCount(), 300) + 200);
    if (cover <= 0) return;
    defs.forEach((d, i) => {
      const colRange = ws.getRange(HEADER_ROW + 1, i, cover, 1);
      if (isOptionType(d.type) && d.options?.length) {
        const rule = api
          .newDataValidation()
          .requireValueInList(optionNames(d))
          .setAllowBlank(true)
          .setOptions({ showErrorMessage: false, renderMode: DataValidationRenderMode.TEXT })
          .build();
        colRange.setDataValidation(rule);
        return;
      }
      if (d.type === 'number' && d.rules?.min !== undefined && d.rules?.max !== undefined) {
        const rule = api
          .newDataValidation()
          .requireNumberBetween(d.rules.min, d.rules.max)
          .setAllowBlank(true)
          .setOptions({ showErrorMessage: true, error: `${d.label}需在 ${d.rules.min} ~ ${d.rules.max} 之间` })
          .build();
        colRange.setDataValidation(rule);
        return;
      }
      colRange.setDataValidation(null);
    });
  };

  /**
   * 把选区收到指定单元格。
   * 用途：列结构重下发（写表头 / 显隐列 / 数据验证等都是整列 range 操作）会把 active cell
   * 挪到最后一列，出现"一进页面就选中备注列"，由上层在重下发后统一复位。
   */
  const focusCell = (row: number, column: number) => {
    const ws = sheet.value;
    if (!ws) return;
    ws.getRange(row, column).activate();
  };

  /**
   * 清空选区（进页面时"什么都不选中"）。
   *
   * Facade 没有提供 clear 方法，只能下发 SetSelectionsOperation。这里要两步：
   *   1. 先把选区挪到**可视区外**的一格（AO1）。Univer 除了 `selections` 还单独记了一份
   *      "上次活动格"（lastSelectionPrimaryCell），只有非空选区才会更新它；
   *      若直接下发空数组，画布上仍会残留旧活动格的 2px 蓝框 —— 也就是"表头看起来被选中"。
   *      把活动格挪到视口外，这个框就落在看不见的地方。
   *   2. 再下发空数组，让选区列表也空掉（否则状态栏"选中"会是 1）。
   * 两步都不带 reveal，画布不会滚动，用户看到的仍是左上角。
   * 命令不可用（版本签名变化）时返回 false，调用方退回"定位到第一个数据格"。
   */
  const clearSelection = async (): Promise<boolean> => {
    const api = apiInstance;
    const ws = sheet.value;
    const wb = workbookRef;
    if (!api || !ws || !wb) return false;
    const unitId = wb.getId();
    const subUnitId = ws.getSheetId();
    const park = { startRow: 0, startColumn: SHEET_COLUMN_COUNT - 1, endRow: 0, endColumn: SHEET_COLUMN_COUNT - 1 };
    try {
      const moved = await api.executeCommand('sheet.operation.set-selections', {
        unitId,
        subUnitId,
        selections: [
          {
            range: park,
            primary: { ...park, actualRow: 0, actualColumn: SHEET_COLUMN_COUNT - 1 },
            style: null,
          },
        ],
      });
      if (!moved) return false;
      await api.executeCommand('sheet.operation.set-selections', { unitId, subUnitId, selections: [] });
      selection.value = null;
      return true;
    } catch {
      return false;
    }
  };

  /** 当前选区左上角 + 尺寸（无选区时退化到活动单元格） */
  const selectionOrigin = (): { row: number; col: number; rows: number; cols: number } | null => {
    const sel = selection.value;
    const ws = sheet.value;
    if (sel && ws) {
      const range = ws.getRange(sel.a1);
      return { row: range.getRow(), col: range.getColumn(), rows: sel.rows, cols: sel.cols };
    }
    const active = ws?.getActiveCell();
    if (!active) return null;
    return { row: active.getRow(), col: active.getColumn(), rows: 1, cols: 1 };
  };

  return {
    ready,
    sheet,
    selection,
    revision,
    init,
    destroy,
    setDark,
    lastRow,
    dataRowCount,
    readRecords,
    normalizePercentCells,
    onCellClick,
    onInsertColumnRequest: menu.onInsertColumnRequest,
    onDeleteColumnRequest: menu.onDeleteColumnRequest,
    onInsertRowRequest: menu.onInsertRowRequest,
    onDeleteRowRequest: menu.onDeleteRowRequest,
    onCopyRequest: menu.onCopyRequest,
    onPasteRequest: menu.onPasteRequest,
    /** 形态切换后重裁剪右键菜单 */
    refreshMenu: menu.refresh,
    getPickerValue,
    setPickerCell,
    ensureFilter,
    writeHeader,
    writeRecords,
    applyColumnWidths,
    applyColumnVisibility,
    applyColumnFormats,
    applyDataValidation,
    applyFreeze,
    focusCell,
    clearSelection,
    selectionOrigin,
    endEditing,
    disableSelectionRender,
  };
};

export type FillSheet = ReturnType<typeof useFillSheet>;
