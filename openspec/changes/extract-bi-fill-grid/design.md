# Design

## Context

- 被抽取对象是 `collect/src/pages/data-platform/univer-entry/`：`univer-entry.vue` 为装配层，能力分散在 `useEntrySheet.ts`（Univer 装配、读写、菜单裁剪、命令守卫）、`useEntryRules.ts`（校验）、`useEntryOps.ts`（行列/列操作）、`useEntryIO.ts`（导入导出）、`useEntryFind.ts`（查找替换）与 `schema.ts`（列与单元格模型）。
- 其中右键菜单裁剪、表头行保护、插入/删除列命令拦截、项目三字段 `custom`、100 空行已符合目标契约，直接复用。
- 约束：`region-data.ts` 与 `components/RegionPickerDialog.vue` 被 vxe、vtable 两套页面直接引用，不能移动；`utils/bi-entry.ts`、`components/bi-column-drawer`、`components/bi-column-manager` 为三套共用，不能改口径。
- 需求来源：`data-fill-frontend-v1` 的 `hlms-bi-chart-package/fill-data-grid` 规格与本 change 的 `specs/bi-fill-grid/spec.md`。

## Goals / Non-Goals

**Goals:**

- 一个组件 `bi-fill-grid` 覆盖查看、设计、填报三形态，对外只有一套方法与事件。
- 把 Univer 装配、列模型、校验、行列操作、粘贴约束与底部汇总收敛到组件内部；宿主只负责数据加载、保存提交与外围工具栏。
- 保持 `univer-entry` 页面现有能力与视觉不回退，改为消费组件的演示宿主。

**Non-Goals:**

- 不做列序调整、查找替换、Excel 导入导出、模板、批量填充、帮助弹窗（留在宿主或下线）。
- 不做项目/分区选择器的宿主注入，组件内置 mock 数据。
- 不改 `utils/bi-entry.ts` 与三套共用组件，不做存量列类型收敛。
- 不新增依赖，不升级 Univer。
- 组件不做保存/提交，按钮与提交逻辑留在宿主页面顶部。

## Decisions

### D1 组件目录与模块切分

```
src/components/bi-fill-grid/
  index.ts                     导出 BiFillGrid、公共类型与默认列定义
  types.ts                     FillColumn / FillCell / FillGridApi / FillError / 事件载荷
  src/bi-fill-grid.vue         容器：形态、底部汇总、defineExpose、事件、样式作用域
  src/schema.ts                列模型与单元格读写（自 univer-entry/schema.ts 抽取）
  src/use-fill-sheet.ts        自 useEntrySheet.ts 抽取，去掉 hover/查找相关
  src/use-fill-rules.ts        自 useEntryRules.ts 抽取，补 setErrors/getErrors 与行数阈值
  src/use-fill-ops.ts          自 useEntryOps.ts 抽取，只保留行列/列 CRUD
  src/use-fill-paste.ts        新增：粘贴拦截与首错定位
  src/components/column-setting-drawer.vue   包装 bi-column-drawer
  src/components/project-picker.vue          内置 mock 项目/分区选择器
```

抽取分两步收敛：P1—P4 允许页面侧实现临时保留，组件目录先形成独立可运行版本；P5 页面改造时删除页面侧重复实现并统一切到组件目录，最终只保留一套 Univer 装配。`region-data.ts`、`RegionPickerDialog.vue` 留在原路径不动，由组件反向引用，避免影响 vxe 与 vtable。

### D2 三形态由开关推导，不做枚举分叉

`bi-fill-grid.vue` 内统一计算三个派生能力位：

| 派生位 | 取值 |
| --- | --- |
| `canEditCell` | `mode === 'edit' && editable` |
| `canEditStructure` | `mode === 'edit' && structureEditable` |
| `canOperateRows` | `canEditCell` |

所有分支只读这三个派生位，不再各处判断 `mode`。`setMode` 只切 `mode`；`setPermissions({ editable, structureEditable, lockColumnType })` 合并更新其余开关，未传字段保持原值。查看态通过 Univer 工作表只读权限实现，原地切换、不重建工作簿。

### D3 列类型沿用内部超集，公共契约只暴露六类

- 公共 `FillColumn.type` 收窄为 `text | number | date | select | project | projectZone`，数值列增加 `dataFormat: 'integer' | 'decimal' | 'percent'`。
- 内部继续使用 `ColDef`（含 `region`、`percent`）做兼容：宿主若传入扩展类型，组件按原类型渲染但不进入列配置抽屉的类型可选项。
- 百分比在组件内保存 `"xxx%"` 文本，宿主适配层负责 `displayValue = ratio * 100` 与 `submitValue = display / 100`，组件不感知后端比值。
- 不改 `utils/bi-entry.ts` 的 `ColType`，vxe、vtable 页面零影响。

### D4 rowId 映射由组件维护

Univer 没有行对象，`setErrors({ rowId, fieldId })` 与 `getData` 输出需要稳定行标识。组件维护 `rowId ⇄ 网格行号` 双向表：`setData` 接收宿主传入的 rowId（缺失时按下标生成占位 id），插入行生成新 id，删除行同步移除。对外 `getData` 每行携带 `rowId`，错误定位一律经该表换算。

### D5 粘贴拦截放在命令层，不重写剪贴板

在 `use-fill-paste.ts` 中订阅 Univer 的粘贴命令：先解析剪贴板矩阵，再按列定义校验目标区域。命中超范围、覆盖表头、含项目/分区列、含非法值时整体拒绝并返回首个非法格坐标，由宿主决定提示方式。校验通过则放行原生粘贴。备选方案是自绘粘贴面板，成本高且会丢失原生填充柄与撤销栈，不采用。

### D6 校验分级与行数阈值

- ≤3000 行：录入过程静默，保存/失焦时按行校验并实时标红。
- >3000 行：关闭实时标红，只保留 `validateRows()` 显式调用与 `setErrors()` 回填。
- 有效行判定沿用现有口径：整行非停用列全空跳过，任一列有值则逐列校验。

### D7 列数上限 100

`SHEET_COLUMN_COUNT` 由 60 提升到 100，`validateColumns()` 以业务列数为准返回超限错误；表头插入列仍走「打开列配置抽屉 → 确认后插入」链路，保证列定义与网格列同步。

### D8 选择器内置 mock

`project-picker.vue` 内置现有 `project-data.ts` 的项目与分区 mock 树，双击项目/分区单元格打开，选中输出三字段 `custom`。宿主替换真实选择器留待后续 change，本次不做插槽。

### D9 样式随组件迁移

`html.univer-normal-rem`、`.univer-popup`、`section.univer-pointer-events-auto` 等全局覆盖随组件文件迁移，并在组件卸载时移除根字号类。组件根节点使用自有类名，避免与宿主页面样式耦合。

### D10 底部汇总在组件内，保存留在宿主

汇总栏（当前单元格、行数、选中格数、错误数、选区统计）从页面移入 `bi-fill-grid.vue`，用全局 `.bi-statusbar` 骨架 + 组件内 `.bfg-summary` 微调，贴底于表格下方。行数取自 `sheetApi.dataRowCount()`，在命令 revision、装载与列变更后同步；错误数由组件统一收口的 `validation-change` 更新；选区统计直接从 `sheetApi.selection` 派生，宿主不再维护重复状态。`.bfg-root` 加入 `bi-entry.less` 的 `--bi-*`/暗色作用域，保证组件脱离 `.ue-page` 单独挂载时汇总栏仍有色板。保存按钮与 `validateRows → getData({validOnly:true})` 的提交流程留在 `univer-entry.vue` 顶部，组件不提供提交入口。

## Risks / Trade-offs

- Univer 私有字段依赖（`_menu`、`_commandRegistry`、`__getInjector`）→ 版本锁 1.3.0，抽取时代码原样搬运，升级前需回归右键菜单与表头守卫。
- 移动 composable 会改变既有 import 路径 → 改造前先确认引用面，`region-data.ts`、`RegionPickerDialog.vue` 保持原路径。
- 页面改造期间功能回退 → 按阶段推进，每阶段跑 `vue-tsc` + ESLint，并在演示页逐项对照工具栏、状态栏、查找、导入导出。
- 100 列上限放大列数可能影响初始化性能 → 初始化按 5 列建表，列数增长仍走增量下发，不做全量重建。
- 粘贴拦截依赖剪贴板解析 → 纯文本矩阵可解析，富文本与图片粘贴保持原生行为并跳过业务校验。

## Migration Plan

1. P1 建目录、抽 `schema` 与 `use-fill-sheet`，落三形态与最小 API，新建演示页跑通查看/设计/填报切换。
2. P2 接列配置抽屉、表头增删列、`validateColumns` 与 100 列上限。
3. P3 抽 `use-fill-rules`，补 `setErrors/getErrors`、`validation-change` 与 3000 行阈值。
4. P4 新增 `use-fill-paste`，覆盖四类拒绝场景。
5. P5 改造 `univer-entry.vue` 为宿主：顶部放保存按钮，删除页面侧重复装配与状态栏；汇总栏随组件迁入。
6. 每阶段结束后可独立回滚到上一阶段，`univer-entry.vue` 在 P5 之前保持原样可用。
