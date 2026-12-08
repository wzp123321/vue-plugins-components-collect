<!--
  录入台主组件（页面入口 · Excel 式数据录入台）
  ============================================================================
  本文件职责：
    1. 组装页面布局与顶层 UI（标题/形态切换/统计、工具栏、查找条、查询 chips、表格本体、
       复制蚂蚁线、右键菜单、状态栏、单列配置抽屉、院区 / 项目选择框）。
    2. 装配业务 hooks（core / mode / columns / scroll / ops / io / find / mouse / sel），
       并把它们"接线"到 vxe-table 的事件与各类子组件上。
    3. 承担少量"页面级协调"逻辑：表头点击开列配置/全选、查询 chips 清除、
       单元格样式计算、单元格点击分发、结构化列双击选择器。

  在整体架构中的角色：作为"装配层 / 协调层"，本身不实现数据校验、框选、填充、剪贴板、
  键盘导航等复杂逻辑（这些下沉到 hooks 与各子状态机），只负责把 hooks 暴露的状态与动作
  绑定到 vxe-table 与 UI 组件。

  功能口径对齐 Univer 录入台（bi-fill-grid）：
    四态形态（设计 / 编辑 / 填报 / 查看）派生权限 · 新增行 / 新增列 / 撤销重做 / 搜索 /
    查找替换 / 保存（先结束编辑再校验）· 点列头进单列配置 · 结构化列双击弹选择框 ·
    选区数字格聚合 · 右键菜单按位置与形态给项。

  协作模块：
    - hooks/*：业务逻辑（形态/数据/校验/历史/查询/列/滚动/操作/剪贴板/查找/鼠标键盘/框选）。
    - components/cells/*：vxe 渲染器（element-plus 编辑器 + 显示渲染器）。
    - components/*.vue：各类 UI 组件（工具栏、抽屉、菜单、状态条等）。

  关键架构约定（详见各对应代码处 ⚠️ 注释）：
    - cell-area 是 vxe pro 功能，OSS 版无实现 → 选区（框选/整行/整列/全选）全部自研（useCellSelection）。
    - 编辑单元格必须用 element-plus 组件（见下方 .dt-el-editor 样式），输入框无边框、
      编辑不高亮整列；院区 / 项目 / 项目分区列不挂编辑渲染器，双击走选择框。
    - 编辑准入集中在 editConfig.beforeEditMethod：设计态 / 查看态一律不许进编辑。
    - 列宽只认 px；% 宽会被 XEUtils.toInteger 截断成整数百分比（列宽换算在 useGridColumns）。
    - vxe 表头事件名是 header-cell-click，列宽变更事件名是 column-resizable-change（不可拼错）。
    - 状态栏统计：选区内数字格聚合（selectionStats）。
    - 复制蚂蚁线：copiedRect 独立快照 + copyMarquee SVG overlay（stroke-dashoffset 循环动画）；
      box-shadow 不支持 dashed，故用 SVG rect 而非 box-shadow。
  ============================================================================
-->
<template>
  <div class="dt-page bi-page" ref="gridWrapper">
    <!-- 顶部标题 + 形态切换 -->
    <div class="dt-header bi-header">
      <div class="dt-title bi-title">
        <span class="dt-logo bi-logo">表</span>
        <div>
          <h3>网页端 Excel 数据录入台</h3>
          <p class="dt-sub bi-sub">vxe-table · 数据中台录入台 · 虚拟滚动 / 框选 / 填充 / 校验</p>
        </div>
      </div>
      <div class="dt-mode bi-stats">
        <el-radio-group :model-value="mode.mode.value" size="small" @change="onModeChange">
          <el-radio-button v-for="m in MODES" :key="m.value" :value="m.value">{{ m.label }}</el-radio-button>
        </el-radio-group>
        <el-checkbox v-model="locked" size="small" class="dt-lock" @change="onLockChange">锁定列类型</el-checkbox>
      </div>
      <div class="dt-stats bi-stats">
        <span class="stat-pill"><b>{{ processedRows.length.toLocaleString() }}</b> 行</span>
        <span class="stat-pill warn"><b>{{ dirtyCount }}</b> 改动</span>
        <span class="stat-pill danger"><b>{{ errorCount }}</b> 错误</span>
        <span class="stat-pill ok"><b>{{ selectionCount }}</b> 选中</span>
      </div>
    </div>

    <!-- 形态提示条：一眼看出当前能做什么，避免"点了没反应" -->
    <div class="dt-modehint bi-toolbar">
      <span class="mh-tag" :class="`mh-${mode.mode.value}`">{{ MODE_LABELS[mode.mode.value] }}</span>
      <span class="mh-text">{{ modeHint }}</span>
    </div>

    <!-- 工具栏 / 查询条件 chips / 查找替换条 -->
    <GridToolbar :core="core" :ops="ops" :find="find" :can-edit-cell="canEditCell" :can-edit-structure="canEditStructure" />
    <GridQueryChips
      :core="core"
      :on-clear-filter="clearFilterChip"
      :on-clear-sort="clearSortChip"
      :on-clear-all="clearAllQuery"
    />
    <GridFindBar :find="find" />

    <!-- 表格 -->
    <div class="dt-grid bi-panel" ref="gridBox">
      <VxeTable
        ref="tableRef"
        :data="processedRows"
        @cell-dblclick="onCellDblClick"
        :edit-config="editConfig"
        :keyboard-config="keyboardConfig"
        :mouse-config="{ selected: false }"
        :sort-config="{ trigger: 'default', remote: true, multiple: true }"
        :filter-config="{ remote: true }"
        :tooltip-config="{ mode: 'title' }"
        :row-config="{ keyField: '__id', isHover: true }"
        :cell-config="{ height: 36 }"
        :header-cell-config="{ height: 38 }"
        :column-config="{ resizable: true }"
        :show-overflow="true"
        :border="true"
        :stripe="true"
        :scroll-y="{ enabled: true, gt: 10 }"
        :scroll-x="{ enabled: true, gt: 0 }"
        :height="gridHeight"
        :auto-resize="true"
        :cell-class-name="cellClassName"
        :row-class-name="rowClassName"
        @cell-click="onCellClick"
        @header-cell-click="onHeaderClick"
        @column-resizable-change="gridColumns.onResizableChange"
        @sort-change="onSortChange"
        @filter-change="onFilterChange"
        @edit-actived="onEditActived"
        @edit-closed="onEditClosed"
      />
      <!-- 拖拽填充手柄（双击 = 填充至参照列末行） -->
      <div
        v-show="fillHandle.show"
        class="dt-fillhandle"
        :style="fillHandle.style"
        title="拖拽填充（向上下左右）· 双击填至末行"
        @pointerdown.stop.prevent="startFill"
      />
      <!-- 复制蚂蚁线（Excel：Ctrl+C 后源区域的虚线动画边框，标记剪贴板内容来源） -->
      <div v-show="copyMarquee.show" class="dt-copymarquee" :style="copyMarquee.style">
        <svg :width="copyMarquee.w" :height="copyMarquee.h">
          <rect :x="1" :y="1" :width="Math.max(copyMarquee.w - 2, 0)" :height="Math.max(copyMarquee.h - 2, 0)" rx="2" />
        </svg>
      </div>
    </div>

    <!-- 右键上下文菜单 -->
    <GridContextMenu :mouse="mouse" :can-edit-cell="canEditCell" :can-edit-structure="canEditStructure" />

    <!-- 快捷键帮助（F1） -->
    <GridHelpDialog :visible="helpVisible" @close="helpVisible = false" />

    <!-- 状态栏 -->
    <div class="dt-statusbar bi-statusbar">
      <span class="sb-item pos">{{ posLabel }}</span>
      <span class="sb-item">行数 <b>{{ processedRows.length.toLocaleString() }}</b></span>
      <span class="sb-item">改动 <b :class="{ 'c-warn': dirtyCount > 0 }">{{ dirtyCount }}</b></span>
      <span class="sb-item">选中 <b :class="{ 'c-ok': selectionCount > 0 }">{{ selectionCount }}</b></span>
      <span class="sb-item">错误 <b :class="{ 'c-danger': errorCount > 0 }">{{ errorCount }}</b></span>
      <!-- 状态栏：选区内数字格聚合（仅当选区存在且有数字格时显示） -->
      <template v-if="selectionStats">
        <span class="sb-sep" />
        <span class="sb-item">选区统计：</span>
        <span class="sb-item">计数 <b>{{ selectionStats.count }}</b></span>
        <span class="sb-item">求和 <b>{{ selectionStats.sum }}</b></span>
        <span class="sb-item">平均 <b>{{ selectionStats.avg }}</b></span>
        <span class="sb-item">最大 <b>{{ selectionStats.max }}</b></span>
        <span class="sb-item">最小 <b>{{ selectionStats.min }}</b></span>
      </template>
      <span class="sb-tip">F1 快捷键 · 拖右下角方块填充（双击填到底）· Ctrl+D 向下 / Ctrl+R 向右填充 · 右键菜单</span>
    </div>

    <!-- 列配置抽屉（点表头 / 新增列共用一份） -->
    <ColumnConfigDrawer
      :core="core"
      :ops="ops"
      :field="ops.columnDrawerField.value"
      :add="ops.columnDrawerAdd.value"
      v-model:visible="ops.columnDrawerVisible.value"
    />

    <!-- 结构化列选择框：院区 / 项目 / 项目分区 -->
    <RegionPickerDialog
      v-if="pickerType === 'region'"
      v-model:visible="pickerVisible"
      :current="regionCurrent"
      @confirm="onStructuredPicked"
    />
    <FillPickerDialog
      v-else-if="pickerType === 'project' || pickerType === 'projectZone'"
      v-model:visible="pickerVisible"
      :type="pickerType"
      :current="projectCurrent"
      @confirm="onStructuredPicked"
    />
  </div>
</template>

<script lang="ts" setup>
import { ref, nextTick, onMounted, computed, getCurrentInstance } from 'vue';
// vxe-table v4 依赖 vxe-pc-ui，须按官方方式先装 UI 再装表格。
// 注册下沉到本页：全站仅此一处用 vxe-table，放在 main.ts 会把 1.2MB 套件 + 577KB 样式
// 拉进首屏。本页是路由懒加载 chunk，在这里注册等价（mount 后注册的全局组件对后续渲染生效）。
import VxeUIAll from 'vxe-pc-ui';
import 'vxe-pc-ui/es/style.css';
import VxeUITable, { VxeTable } from 'vxe-table';
import 'vxe-table/es/style.css';
import { registerAllRenderers } from './components/cells';
import GridToolbar from './components/GridToolbar.vue';
import GridFindBar from './components/GridFindBar.vue';
import GridQueryChips from './components/GridQueryChips.vue';
import GridContextMenu from './components/GridContextMenu.vue';
import GridHelpDialog from './components/GridHelpDialog.vue';
import ColumnConfigDrawer from './components/ColumnConfigDrawer.vue';
import RegionPickerDialog from '@/pages/data-platform/univer-entry/components/RegionPickerDialog.vue';
import FillPickerDialog from '@/components/bi-fill-grid/src/components/picker-dialog.vue';
import { useGridCore, rowIdOf, dirtyOf } from './hooks/useGridCore';
import { useGridMode, MODE_LABELS, type GridMode } from './hooks/useGridMode';
import { useGridColumns } from './hooks/useGridColumns';
import { useGridScroll } from './hooks/useGridScroll';
import { useGridOps } from './hooks/useGridOps';
import { useGridIO } from './hooks/useGridIO';
import { useGridFindReplace } from './hooks/useGridFindReplace';
import { RT } from './components/cells/runtime';
import { useGridMouse } from './hooks/useGridMouse';
import { useCellSelection } from './hooks/useCellSelection';
import type { Row } from './types';
import { isRegionValue, type RegionValue } from '@/pages/data-platform/univer-entry/region-data';
import { pickerPlain, type PickerType, type PickerValue } from '@/components/bi-fill-grid/src/utils/project-data';

defineOptions({ name: 'ExcelDataEntryVxe' });
// vxe 全局注册（原在 main.ts）：本页是唯一使用点，挂到已 mount 的 app 实例上，
// 保证内部动态组件与 vxe-pc-ui 默认配置（i18n / 主题）齐全。
getCurrentInstance()!.appContext.app.use(VxeUIAll).use(VxeUITable);
// 注册 vxe 渲染器：element-plus 单元格编辑器 + 单元格显示渲染器
registerAllRenderers();

// ===================== 页面级引用 =====================
// gridWrapper：整页根容器（copy/paste/contextmenu 等全局监听挂载点参考此元素范围）
const tableRef = ref<any>(null);
const gridWrapper = ref<HTMLElement>();
const gridBox = ref<HTMLElement>();

// ===================== 形态与权限 =====================
const mode = useGridMode('fill');
const { canEditCell, canEditStructure, isViewMode } = mode;
const MODES: { value: GridMode; label: string }[] = [
  { value: 'create', label: '设计态' },
  { value: 'edit', label: '编辑态' },
  { value: 'fill', label: '填报态' },
  { value: 'view', label: '查看态' },
];
/** 形态提示：直接写清这一形态"能做什么"，避免用户去猜 */
const modeHint = computed(() => {
  switch (mode.mode.value) {
    case 'create':
      return '设计表单：可增删列、改列名与类型；单元格不可录入。点表头打开列配置。';
    case 'edit':
      return '编辑已发布表单：可增删列；列类型与物理字段由锁定开关控制；单元格不可录入。';
    case 'fill':
      return '填报：单元格可录入、可增删行；表头右键可复制 / 剪切 / 粘贴；列结构不可改（插列 / 删列仅设计 / 编辑态）。';
    default:
      return '预览 / 详情：全只读。不弹右键菜单、不显示选区与填充手柄、不接管剪贴板。';
  }
});

const locked = ref(false);
const onModeChange = (v: string | number | boolean | undefined) => {
  mode.setMode(v as GridMode);
};
const onLockChange = (v: string | number | boolean | undefined) => {
  mode.setPermissions({ lockColumnType: !!v });
};

// ===================== hooks 装配 =====================
// 核心（数据/校验/历史/查询/统计）→ 滚动定位 → 列定义 → 单元格框选 → 数据操作 → 剪贴板 → 查找替换 → 鼠标键盘交互
// 末级的 useGridMouse 为协调层，内部再装配三个子状态机：useFillHandle（填充手柄）/ useCopyMarquee（复制蚂蚁线）/ useGridKeys（键盘导航）
const core = useGridCore();

// 筛选面板排序按钮的 runtime 桥。
// ⚠️ 不能直调 t.sort()：它只改 vxe 内部状态、不 emit sort-change，core.sortList 不会同步（按钮 active 失灵）。
// 走 triggerSortEvent（表头点击的同一入口）：sort + dispatch sort-change → core.onSortChange 全链路同步；
// order 传空时 triggerSortEvent 内部先 clearSort 再 emit（order=null），正好复用 onSortChange 的单字段清除分支。
RT.applySort = (field, order) => {
  const t = tableRef.value;
  if (!t) return;
  const col = t.getColumnByField?.(field);
  if (!col?.sortable) return;
  t.triggerSortEvent?.(null, col, order || '');
};
RT.getSort = () => core.sortList.value;
const scroll = useGridScroll(core, tableRef);
const gridColumns = useGridColumns(core, tableRef, () => canEditCell.value);
const sel = useCellSelection(core, tableRef, gridWrapper);
const onPasteRejected = (payload: { message: string }) => {
  // 组件侧只负责把原因抛出来，展示方式由页面决定（与 Univer 的 paste-rejected 事件同思路）
  console.warn('[paste-rejected]', payload);
};
const io = useGridIO(core, sel, onPasteRejected);
const find = useGridFindReplace(core, scroll, sel);
const ops = useGridOps(core, tableRef, scroll, sel);
const mouse = useGridMouse(core, tableRef, {
  gridBox,
  gridWrapper,
  io,
  find,
  ops,
  sel,
  canEditCell: () => canEditCell.value,
  isViewMode: () => isViewMode.value,
});

// ---- 核心：查询管道 / 统计 / 编辑事件 ----
const {
  processedRows,
  dirtyCount,
  errorCount,
  onSortChange,
  onFilterChange,
  onEditActived,
  onEditClosed,
} = core;
// ---- 列定义 / 编辑配置 ----
const { editConfig, keyboardConfig } = gridColumns;
// ---- 填充手柄 / 网格高度 / 快捷键帮助 / 复制蚂蚁线 ----
const { gridHeight, fillHandle, startFill, helpVisible, copyMarquee } = mouse;
// ---- 框选统计（头部 pill 与状态栏共用） ----
const { selectionCount, selectionStats } = ops;

// 列头点击配置抽屉（单列）：点列头打开该列的配置抽屉（列名/类型/类型专属配置）
const openColumnConfig = (field: string) => {
  ops.openColumnConfig(field);
};

// ---- 活动格坐标指示（Excel 名称框语义：第几行 / 第几列 + 列名） ----
/**
 * posLabel —— 当前活动单元格的"名称框"文字。
 * 用途：在状态栏最左展示活动格处于第几行/第几列（1-based）及列名，对齐 Excel 名称框语义。
 * 实现：用 sel.anchor（选区固定端，即 Excel 活动格）的 rowId/field 反查 processedRows 与
 *       visibleDefs 的下标；找不到（如选区已失效）时回退"未选中"。
 * 坑点：必须用 anchor 而非 currentCell——Shift 扩展选区时 currentCell 会跟到 focus 端，
 *       而名称框应始终显示起始格。
 */
const posLabel = computed(() => {
  const a = sel.anchor.value;
  if (!a) return '未选中';
  const rows = core.processedRows.value;
  const fields = core.visibleDefs.value.map((d) => d.field);
  const ri = rows.findIndex((r) => rowIdOf(r) === a.rowId);
  const ci = fields.indexOf(a.field);
  if (ri < 0 || ci < 0) return '未选中';
  return `第 ${ri + 1} 行 / ${rows.length} · 第 ${ci + 1} 列 ${core.labelOf(a.field)}`;
});

// ---- 查询条件 chips 的清除动作：改数据状态的同时清掉 vxe 列头里的排序/筛选标记 ----
/**
 * clearFilterChip —— 清除某一列的某一个（或全部）筛选值，并同步 vxe 表头的筛选标记。
 * @param field 列 field
 * @param value 要移除的具体筛选值；省略表示清空该列全部筛选
 * 坑点：tableRef.clearFilter 会触发 filter-change 把 columnFilters 整体写回空，
 *       因此这里若还有剩余筛选值，需要在 clearFilter 之后把剩余值补写回 core.columnFilters。
 */
const clearFilterChip = (field: string, value?: string) => {
  const cur = core.columnFilters[field] ?? [];
  const next = value ? cur.filter((v) => v !== value) : [];
  if (next.length) core.columnFilters[field] = next;
  else delete core.columnFilters[field];
  tableRef.value?.clearFilter?.(field);
  // clearFilter 会触发 filter-change 把 columnFilters 写回空，这里补回剩余值（多选筛选逐项清除的场景）
  if (next.length) core.columnFilters[field] = next;
};

/**
 * clearSortChip —— 清除排序标记（单列或全局），并同步 vxe 表头排序图标。
 * @param field 要清除排序的列 field；省略表示清除全部排序
 */
const clearSortChip = (field?: string) => {
  core.sortList.value = field ? core.sortList.value.filter((s) => s.field !== field) : [];
  if (field) tableRef.value?.clearSort?.(field);
  else tableRef.value?.clearSort?.();
};

/** clearAllQuery —— 一键清空所有查询态：搜索词 + 全部列筛选 + 全部排序，并同步 vxe 表头标记。 */
const clearAllQuery = () => {
  core.searchText.value = '';
  Object.keys(core.columnFilters).forEach((k) => { delete core.columnFilters[k]; });
  core.sortList.value = [];
  tableRef.value?.clearFilter?.();
  tableRef.value?.clearSort?.();
};

// 列头点击：序号列 = 全选（Excel 左上角三角）；数据列 = 选中整列，结构可编时打开该列配置抽屉。
// 对齐 Univer：设计 / 编辑态点列头才进列配置（改名/改类型/改必填/删列）；填报态只选中、
// 不给结构入口 —— 否则用户会以为改完列名就能提交。右键同样不打开抽屉（见 useGridMouse）。
// 排序/筛选/拖拽手柄的点击由 vxe 透出 triggerSort/triggerFilter/triggerResizable，必须排除，
// 否则点列头上的排序箭头会误弹配置抽屉。
/**
 * onHeaderClick —— 表头单元格点击：序号列=全选；数据列=选中整列 +（结构可编时）打开单列配置抽屉。
 * @param column vxe 列对象（含 type/field）
 * @param triggerSort/triggerFilter/triggerResizable vxe 透出的点击落点标志
 * 坑点：vxe 表头事件名是 header-cell-click（@header-cell-click），不可拼错。
 */
const onHeaderClick = ({ column, triggerSort, triggerFilter, triggerResizable }: any) => {
  if (!column || triggerSort || triggerFilter || triggerResizable) return;
  const fields = core.visibleDefs.value.map((d) => d.field);
  const rows = core.processedRows.value;
  if (column.type === 'seq') {
    if (fields.length && rows.length) {
      sel.selectAll(
        { rowId: rowIdOf(rows[0]), field: fields[0] },
        { rowId: rowIdOf(rows[rows.length - 1]), field: fields[fields.length - 1] },
      );
    }
    return;
  }
  if (column.field) {
    sel.selectColumn(column.field);
    if (canEditStructure.value) openColumnConfig(column.field);
  }
};

// ===================== 结构化列：双击弹选择框（院区 / 项目 / 项目分区） =====================
// 三类列存的都是结构化对象（院区 { name, id, code }，项目 { project__id/__code/__name }），
// 名称用于展示、业务字段随数据一起走。单击只选中，双击才弹框；这些列不挂 editRender
// （见 useGridColumns），故 vxe 不会同时进文本编辑。
const pickerVisible = ref(false);
const pickerType = ref<PickerType | 'region'>('region');
const pickerCurrent = ref<RegionValue | PickerValue | null>(null);
/** 两个对话框的 current 是不同类型，模板直接传联合类型会被类型检查拒掉，这里按当前选择器收窄 */
const regionCurrent = computed<RegionValue | null>(() => (pickerType.value === 'region' ? (pickerCurrent.value as RegionValue | null) : null));
const projectCurrent = computed<PickerValue | null>(() => (pickerType.value === 'region' ? null : (pickerCurrent.value as PickerValue | null)));
const pickerCell = ref<{ row: Row | null; field: string }>({ row: null, field: '' });

/** 双击结构化列单元格：记住目标格并弹出选择框（回显已有值）；不可录入时不响应 */
const onCellDblClick = ({ row, column }: any) => {
  const field = column?.field;
  if (!row || !field || !canEditCell.value) return;
  const def = core.columnDefs.value.find((d) => d.field === field);
  if (!def) return;
  if (def.type === 'region') {
    pickerType.value = 'region';
    pickerCurrent.value = isRegionValue(row[field]) ? { ...row[field] } : null;
  } else if (def.type === 'project' || def.type === 'projectZone') {
    pickerType.value = def.type;
    pickerCurrent.value = row[field] && typeof row[field] === 'object' ? { ...row[field] } : null;
  } else {
    return;
  }
  pickerCell.value = { row, field };
  pickerVisible.value = true;
};

/** 选择框确定/清除：写回目标格，走 commitCells 接入撤销历史，随后校验 + 重绘 */
const onStructuredPicked = (value: RegionValue | PickerValue | null) => {
  const { row, field } = pickerCell.value;
  pickerCell.value = { row: null, field: '' };
  if (!row || !field) return;
  const def = core.columnDefs.value.find((d) => d.field === field);
  if (!def) return;
  core.commitCells('选择单元格内容', [row], () => {
    row[field] = value ? pickerPlain(value) : '';
    Object.assign(row, { __dirty: true });
  });
  core.validateCell(row, field);
  // renderCell 不受 Vue 响应式追踪，值改完要主动让 vxe 重绘该格
  nextTick(() => tableRef.value?.updateData?.());
};

onMounted(() => {
  core.revalidateAll();
  nextTick(gridColumns.applyColumns);
  nextTick(gridColumns.syncBodyWidth);
  nextTick(mouse.syncGridHeight);
});

// ===================== 单元格样式 =====================
// 错误标红 / 查找命中高亮 / 填充闪烁 / 框选高亮（分别来自 核心校验、查找替换、填充手柄、选区状态机）
/**
 * cellClassName —— 为单个单元格计算 class（错误/查找命中/闪烁/活动格/十字高亮/选区边框）。
 * @param row vxe 行数据；@param column vxe 列数据
 * @returns 空格分隔的 className 串（空串表示无特殊样式）
 * 说明：本函数集中输出所有"单元格级视觉状态"，是渲染性能关键点（每次重绘都会调用），
 *       只做轻量判定，不在此改数据。
 * 坑点：
 *   - 活动格取 anchor（选区固定端）而非 currentCell（见 posLabel 注释）；
 *   - 十字高亮用 background-image 而非 background-color，以便与 cell-sel 的
 *     background-color(!important) 叠加不打架；
 *   - 复制态下与 copiedRect 重合的选区格不再画实线外框，让位给蚂蚁线（见下方 inCopied 判定）；
 *   - 查看态不画任何选区 / 活动格 / 十字高亮（对齐 Univer 的 disableSelection 语义）。
 */
const cellClassName = ({ row, column }: any) => {
  const field = column?.field;
  if (!field) return '';
  const cls: string[] = [];
  const key = core.errKey(rowIdOf(row), field);
  if (core.cellErrors[key]) cls.push('cell-error');
  if (find.findMatchKeys.value.has(key)) cls.push('cell-found');
  // 闪烁来自两处：核心的单格闪烁（错误跳转）与填充手柄的多格闪烁（填充预览）
  if (core.flashKeys.value.has(key) || mouse.flashKeys.value.has(key)) cls.push('cell-flash');
  // 查看态：数据只读，不显示选区/活动格/十字高亮（否则会暗示"这里可以操作"）
  if (isViewMode.value) return cls.join(' ');
  // 活动格在选区内恢复本色底，与淡色底的其余选区格区分（Excel 活动单元格语义）。
  // 活动格取 anchor（选区固定端）而非 currentCell：Shift 扩展时 currentCell 会跟到 focus 端，
  // 而 Excel 中白底始终留在起始格（anchor）上
  const act = sel.anchor.value;
  if (act && act.rowId === rowIdOf(row) && act.field === field) cls.push('cell-active');
  // 十字高亮：活动格所在行/列淡色引导（多列宽表录入时防串行）。
  // 用 background-image 而非 background-color：与 cell-sel 的 background-color(!important) 可叠加不打架
  if (act) {
    const sameRow = act.rowId === rowIdOf(row);
    const sameCol = act.field === field;
    // 活动格自身不加（它已有 cell-active 白底，再叠淡蓝会脏）
    if (!(sameRow && sameCol)) {
      if (sameRow) cls.push('cross-row');
      else if (sameCol) cls.push('cross-col');
    }
  }
  if (sel.isCellSelected(rowIdOf(row), field)) {
    // 选区内淡色底 + 区域外框（仅矩形四边的格带描边类，角格自动合成两条）。
    // 复制态下与 copiedRect 重合的格不再画实线外框——让位给蚂蚁线（Excel：Ctrl+C 后原边框被虚线动画替代），
    // 避免同色同位的实线把虚线行军效果压住
    cls.push('cell-sel');
    const cr = mouse.copiedRect.value;
    const inCopied = !!cr && cr.rowIds.has(rowIdOf(row)) && cr.fields.includes(field);
    if (!inCopied) {
      const e = sel.selEdge(rowIdOf(row), field);
      if (e.t) cls.push('sel-t');
      if (e.b) cls.push('sel-b');
      if (e.l) cls.push('sel-l');
      if (e.r) cls.push('sel-r');
    }
  }
  return cls.join(' ');
};

/**
 * rowClassName —— 整行级 class：仅需标脏时使用。
 * @param row 行数据
 * 说明：行标脏（__dirty）用于行首色条提示，与单元格级样式解耦。
 */
const rowClassName = ({ row }: any) => {
  if (!row || !dirtyOf(row)) return '';
  return 'row-dirty';
};

// 序号列点击 = 选中整行（行头语义）；数据列点击 = 移动当前格（选区由 watcher 塌缩/Shift 扩展）
/**
 * onCellClick —— 单元格点击分发。
 * @param params vxe cell-click 事件参数（含 column/row）
 * 坑点：序号列（type==='seq'）按"行头"语义处理（选整行），必须在此拦截，
 *       否则会走到 core.onCellClick 误当成普通数据格移动当前格。
 */
const onCellClick = (params: any) => {
  if (params?.column?.type === 'seq') {
    if (params?.row) sel.selectRow(rowIdOf(params.row));
    return;
  }
  core.onCellClick(params);
};

// 页面级暴露：宿主（或手动调试）需要在保存前"结束编辑"时，可直接 await
defineExpose({
  endEditing: ops.endEditing,
  validateColumns: ops.validateColumns,
  submit: ops.submit,
  getData: () => core.allRows.value,
});
</script>

<style lang="less" scoped>
/* 页面骨架（.bi-page / .bi-header / .stat-pill / .bi-panel / .bi-statusbar）与色板（--bi-*）
   由全局 assets/style/bi-entry.less 提供，三套录入台共用；此处只留 vxe 专有部分。
   .dt-page / .dt-grid 等类名保留在模板上：仍被下方 html.dark 的 :deep() 覆盖规则引用。 */

/* 填充手柄 */
.dt-fillhandle {
  position: absolute; width: 9px; height: 9px;
  background: var(--dt-primary); border: 1.5px solid var(--dt-panel);
  border-radius: 2px; cursor: crosshair; z-index: 6;
  box-shadow: 0 0 0 1px var(--dt-primary);
  transition: transform .08s ease;
}
.dt-fillhandle:hover { transform: scale(1.35); }

/* 复制蚂蚁线：Excel 式虚线动画边框（stroke-dashoffset 循环位移形成"行军"效果），
   标记 Ctrl+C 后剪贴板内容的来源区域；pointer-events:none 不抢单元格事件 */
.dt-copymarquee { position: absolute; pointer-events: none; z-index: 5; }
.dt-copymarquee svg { display: block; }
.dt-copymarquee rect {
  fill: none;
  stroke: var(--dt-primary);
  stroke-width: 1.5;
  stroke-dasharray: 7 5;
  animation: dt-march .8s linear infinite;
}
// ⚠️ 坑：box-shadow 不支持 dashed（虚线）边框效果，复制蚂蚁线若用 box-shadow 只能得到实线。
// 因此这里改用 SVG <rect> + stroke-dasharray + stroke-dashoffset 循环动画实现"行军虚线"，
// copiedRect（mouse 状态机维护的独立快照）提供位置/尺寸，本 overlay 只负责绘制动画。
@keyframes dt-march { to { stroke-dashoffset: -12; } }

/* 表格视觉：表头作为「列标签条」，字色比正文深一阶、字重 600、底部一条实线；
   网格线降到最淡，让数据本身成为视觉主体（数据平台的通用做法） */
:deep(.vxe-table) {
  font-size: 13px;
  color: var(--dt-text);
  background: var(--dt-panel);
  --vxe-ui-font-color: var(--dt-text);
  --vxe-ui-table-border-color: var(--bi-border-soft);
  --vxe-ui-table-header-background-color: var(--bi-head-bg);
}
:deep(.vxe-table .vxe-header--column) {
  background: var(--dt-header-bg);
  font-size: 12.5px;
  font-weight: 600;
  color: var(--dt-text);
  letter-spacing: 0.2px;
  border-bottom: 1px solid var(--bi-border);
}
:deep(.vxe-table .vxe-header--row) { box-shadow: inset 0 -1px 0 var(--bi-border); }

/* 表头工具图标：整列可编辑是常态（铅笔无信息量，直接隐藏）；
   排序箭头与筛选漏斗降到 30% 透明，hover 列头才恢复——否则每个列头挂 3 个图标，
   一屏十几列就是一片小图标噪声 */
/* 网格：去掉竖向单元格线，只保留行间横线（数据表只靠横线分行最好读；列宽固定，
   列与列靠留白区分）。冻结列、表头底线单独保留，否则冻结区会和滚动区糊成一片 */
:deep(.vxe-table .vxe-body--column),
:deep(.vxe-table .vxe-header--column) { border-right: 0; }
:deep(.vxe-table .vxe-body--row .vxe-body--column) { border-bottom: 1px solid var(--bi-border); }
:deep(.vxe-table .fixed-left--wrapper .vxe-body--column),
:deep(.vxe-table .fixed-right--wrapper .vxe-body--column) { border-right: 1px solid var(--bi-border-soft); }

:deep(.vxe-table .vxe-cell--edit-icon) { display: none; }
/* 表头工具图标：整列可编辑是常态（铅笔无信息量，直接隐藏）；
   排序箭头与筛选漏斗默认完全透明，hover 该列头时才显形——否则每个列头挂 3 个图标，
   一屏十几列就是一片小图标噪声。
   ⚠️ 透明必须压在图标元素上，不能压在 .vxe-cell--sort 容器上：
      父级 opacity:0 会把子级一起裁掉，子级再写 opacity:1 也救不回来。
   ⚠️ 激活态类名是 .sort--active（挂在图标上）与 .is--filter-active（挂在 th 上），
      写成 .is-active 会静默失效（曾经踩过）。 */
:deep(.vxe-table .vxe-cell--sort .vxe-sort--asc-btn),
:deep(.vxe-table .vxe-cell--sort .vxe-sort--desc-btn),
:deep(.vxe-table .vxe-cell--filter .vxe-filter--btn) {
  opacity: 0;
  transition: opacity 0.12s ease;
}
:deep(.vxe-table .vxe-header--column:hover .vxe-cell--sort .vxe-sort--asc-btn),
:deep(.vxe-table .vxe-header--column:hover .vxe-cell--sort .vxe-sort--desc-btn),
:deep(.vxe-table .vxe-header--column:hover .vxe-cell--filter .vxe-filter--btn) { opacity: 1; }
/* 已生效的排序 / 筛选必须常显，否则用户不知道当前列被筛过 */
:deep(.vxe-table .vxe-cell--sort .sort--active) { opacity: 1; color: var(--dt-primary); }
:deep(.vxe-table .vxe-header--column.is--filter-active .vxe-cell--filter .vxe-filter--btn) {
  opacity: 1;
  color: var(--dt-primary);
}
/* 行悬停：底色必须同时落到 td 上。
 * vxe 把悬停色刷在 `.vxe-body--row.row--hover > .vxe-body--column`，
 * 取的是变量 --vxe-ui-table-row-hover-background-color（默认 #f5f7fa）。
 * 只写 tr 的 background 会被 td 完全盖住——暗色下整行反而变成一条亮色白带。 */
:deep(.vxe-table .vxe-body--row:hover),
:deep(.vxe-table .vxe-body--row.row--hover > .vxe-body--column) { background-color: var(--dt-hover); }
:deep(.vxe-table .vxe-body--row.row-dirty) { box-shadow: inset 2px 0 0 var(--dt-warn); }
:deep(.vxe-table .vxe-body--column.cell-error) { background-color: rgba(245,63,63,.1) !important; }
:deep(.vxe-table .vxe-body--column.cell-error .vxe-cell) { color: var(--dt-danger); }
:deep(.vxe-table .vxe-body--column.cell-found) { background-color: rgba(255,180,46,.16) !important; }
:deep(.vxe-table .vxe-body--column.cell-flash) { background-color: var(--dt-primary-soft) !important; animation: dtflash .6s ease; }
@keyframes dtflash { from { background-color: var(--dt-primary) !important; } to { background-color: var(--dt-primary-soft) !important; } }
/* 十字高亮（活动格所在行/列）：background-image 与 cell-sel / cell-error 的 background-color 叠加，
   不争抢同一属性，故无论是否在选区内都能看见 */
:deep(.vxe-table .vxe-body--column.cross-row) { background-image: linear-gradient(rgba(43, 92, 246, 0.055), rgba(43, 92, 246, 0.055)); }
:deep(.vxe-table .vxe-body--column.cross-col) { background-image: linear-gradient(rgba(43, 92, 246, 0.09), rgba(43, 92, 246, 0.09)); }
:deep(.vxe-table .vxe-body--column.cross-both) { background-image: linear-gradient(rgba(43, 92, 246, 0.12), rgba(43, 92, 246, 0.12)); }
html.dark .dt-page :deep(.vxe-table .vxe-body--column.cross-row) { background-image: linear-gradient(rgba(111, 141, 255, 0.07), rgba(111, 141, 255, 0.07)); }
html.dark .dt-page :deep(.vxe-table .vxe-body--column.cross-col) { background-image: linear-gradient(rgba(111, 141, 255, 0.11), rgba(111, 141, 255, 0.11)); }
html.dark .dt-page :deep(.vxe-table .vxe-body--column.cross-both) { background-image: linear-gradient(rgba(111, 141, 255, 0.15), rgba(111, 141, 255, 0.15)); }

/* 单元格框选（自研选区）：选区内淡色底，矩形四边由自定义属性拼出区域外框（角格两条） */
:deep(.vxe-table .vxe-body--column.cell-sel) {
  background-color: var(--dt-primary-soft) !important;
  box-shadow: var(--sel-t, 0 0 #0000), var(--sel-b, 0 0 #0000), var(--sel-l, 0 0 #0000), var(--sel-r, 0 0 #0000);
}
:deep(.vxe-table .vxe-body--column.sel-t) { --sel-t: inset 0 1.5px 0 0 var(--dt-primary); }
:deep(.vxe-table .vxe-body--column.sel-b) { --sel-b: inset 0 -1.5px 0 0 var(--dt-primary); }
:deep(.vxe-table .vxe-body--column.sel-l) { --sel-l: inset 1.5px 0 0 0 var(--dt-primary); }
:deep(.vxe-table .vxe-body--column.sel-r) { --sel-r: inset -1.5px 0 0 0 var(--dt-primary); }
/* 活动格（currentCell）在选区内恢复本色底，与淡色底的其余选区格区分（置于 cell-sel 之后以覆盖淡色底） */
:deep(.vxe-table .vxe-body--column.cell-sel.cell-active) { background-color: var(--dt-panel) !important; }
:deep(.vxe-table .fixed-left--wrapper) { box-shadow: 4px 0 10px -6px rgb(16 24 40 / 8%); }
:deep(.vxe-table .vxe-header--column.dt-col-req .vxe-cell::after) { content: '*'; color: var(--dt-danger); margin-left: 2px; }
/* 必填列数据区淡色底：有数BI「分区识别」思路——只作区域标记，弱于 hover/选中/错误。
   dt-col-req 同时挂在表头(headerClassName)与数据单元格(className)，故只需一条 body 规则。 */
:deep(.vxe-table .vxe-body--column.dt-col-req) { background-color: var(--dt-primary-soft); }
/* 斑马纹：统一走 --bi-stripe（极浅交替底），置于必填底之前，保证必填列整列优先显底色 */
:deep(.vxe-table .vxe-body--row.row--stripe > .vxe-body--column) { background-color: var(--bi-stripe); }
:deep(.vxe-table .vxe-footer--row) { background: var(--dt-header-bg); font-weight: 600; color: var(--dt-text); }
/* ===== 单元格编辑器（element-plus）：融入单元格——无边框、透明底、撑满格高、文字随单元格主题 =====
   ⚠️ 坑：编辑单元格必须用 element-plus 组件（而非 vxe 自带编辑器）；输入框必须去除 box-shadow 边框
   （box-shadow: none）、透明背景、无 padding，使编辑器"融"进单元格而不突兀；
   且"编辑不高亮整列"——选区/活动格样式控制在单元格级，不借助 vxe 的列高亮。 */
:deep(.dt-el-editor),
:deep(.dt-el-editor .el-input__wrapper),
:deep(.dt-el-editor .el-select__wrapper) { height: 100%; }
:deep(.dt-el-editor .el-input__wrapper),
:deep(.dt-el-editor .el-select__wrapper) {
  box-shadow: none;
  background: transparent;
  border: none;
  padding: 0;
}
:deep(.dt-el-editor .el-input__inner),
:deep(.dt-el-editor .el-select__selected-item),
:deep(.dt-el-editor .el-select__placeholder) { color: inherit; }
:deep(.dt-el-editor .el-select__placeholder) { opacity: 0.5; }

/* 单元格显示渲染 */
:deep(.dt-tag) {
  display: inline-block; padding: 0 7px; border-radius: 4px; font-size: 12px;
  border: 1px solid transparent; line-height: 19px; white-space: nowrap;
}
:deep(.dt-num) { display: inline-block; width: 100%; text-align: right; font-variant-numeric: tabular-nums; font-weight: 500; }
:deep(.dt-num-plain) { color: var(--dt-text); }
:deep(.dt-date) { color: var(--dt-sub); }
:deep(.dt-text) { color: var(--dt-text); }
:deep(.dt-region) { color: var(--dt-primary); }

/* 深色主题下 vxe 边框/底色覆盖 */
html.dark .dt-page :deep(.vxe-table) { background: var(--dt-panel); }
html.dark .dt-page :deep(.vxe-table .vxe-table--body-wrapper),
html.dark .dt-page :deep(.vxe-table .vxe-table--header-wrapper) { background: var(--dt-panel); }
html.dark .dt-page :deep(.vxe-table .vxe-body--column),
html.dark .dt-page :deep(.vxe-table .vxe-header--column) { border-color: var(--dt-border) !important; }
html.dark .dt-page :deep(.vxe-table .vxe-table--border-line) { border-color: var(--dt-border); }
html.dark .dt-page :deep(.vxe-table .vxe-body--row.row--stripe > .vxe-body--column) { background-color: var(--bi-stripe); }
/* 暗色下必填列数据区淡蓝底（primary-soft 暗色档），与亮色同口径 */
html.dark .dt-page :deep(.vxe-table .vxe-body--column.dt-col-req) { background-color: var(--dt-primary-soft); }
</style>

<style lang="less">
/* ===== 列标两行表头（A/B/C + 列名，对齐 Univer 列头）=====
   用 CSS counter 注入字母标（upper-alpha：A..Z、AA..自动进位），而不是 slots.header——
   后者会让 vxe 完全接管表头单元格，排序 / 筛选图标全部消失（实测图标数归零）。
   计数器只在 dt-has-letter 列上递增：seq 列 / 分组父表头不参与，字母从第一个业务列起算。 */
.vxe-header--row {
  counter-reset: dt-col;
}
.vxe-header--column.dt-has-letter {
  counter-increment: dt-col;
}
.dt-page .vxe-header--column.dt-has-letter .vxe-cell--title::before {
  content: counter(dt-col, upper-alpha);
  display: block;
  padding-bottom: 3px;
  margin-bottom: 3px;
  border-bottom: 1px solid var(--bi-border);
  font-size: 11px;
  font-weight: 600;
  line-height: 1.2;
  color: var(--bi-sub);
}
</style>
