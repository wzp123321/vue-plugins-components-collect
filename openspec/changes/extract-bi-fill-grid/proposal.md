# Proposal

## Why

`univer-entry` 目前是一张页面，Univer 装配、列配置、校验、右键菜单裁剪全部耦合在页面和 5 个 composable 里，没有对外契约。hlms 数据填报需求（`data-fill-frontend-v1`）要求把填报表格作为公共组件被表单编辑页、预览页、填报填写页复用，现状无法直接复用，继续按页面扩展会产出第二套 Univer 实现。

## What Changes

- 新增公共组件 `bi-fill-grid`（`src/components/bi-fill-grid/`），单组件三形态：查看态、设计态、填报态，由 `mode` + `editable` + `structureEditable` 组合，`mode = 'view'` 优先压制其余开关。
- 新增对外契约：`getColumns`、`getData({ validOnly })`、`setColumns`、`setData`、`validateRows`、`validateColumns`、`setErrors`、`clearErrors`、`getErrors`、`setMode`、`setPermissions`、`focusCell`、`getSelection`、`reset`、`destroy`；事件 `change`、`columns-change`、`selection-change`、`cell-dblclick`、`validation-change`。
- 组件底部内置汇总栏：当前单元格、行数、选中格数、错误数、选区统计（计数/求和/平均/最大/最小），随数据、错误与选区变化刷新；汇总栏不含保存/提交按钮。
- 列契约：`{ field, label, type }` 驱动渲染，类型为文本、数值（`dataFormat`: 整数/普通数值/百分比）、日期、下拉、项目、项目分区；空列名与停用列不渲染；列数上限 100，`validateColumns()` 超限报错。
- 下拉选项改为 `{ code, name }`：最多 50 项；编码必填唯一、仅字母/数字/下划线且不超 20 字符，名称必填不设长度上限；保存列设置时逐项校验并提示具体项。下拉只显示名称，`getData` 输出编码，`setData` 接收编码并还原显示名称。
- 列设置抽屉只暴露列名、物理字段名、列类型、必填（勾选后才显示默认值）、类型专属项；不提供列宽输入与「删除该列」按钮，删列仍走表头右键。项目 / 项目分区各只允许一列，已有同类列时对应类型选项禁用。
- 设计态能力：点表头打开列配置抽屉、表头右键增删列；已发布表单锁定列类型；**不做列序调整**。
- 填报态能力：单元格录入、右键插入 N 行/删除选中行、新增行为空行、100 空行业务行初始化、粘贴整次拒绝（超范围/碰表头/非法值/含项目列）并定位首个非法格。

- 项目/项目分区列禁止手动改字：键盘输入、删除键与粘贴一律拦截，写入只能来自内置选择器；双击仍打开选择器。
- 校验：单元格级就地标红，不弹全局提示；整行非停用列全空跳过；≤3000 行实时标红，>3000 行关闭实时由宿主提交时整表校验；`setErrors` 支持 `{ rowId, fieldId }` 回填。
- 改造 `univer-entry.vue` 为演示宿主：保存按钮放页面顶部；表格与底部汇总统一由组件提供，页面删除重复装配代码与状态栏实现。
- 不改 `utils/bi-entry.ts`、`components/bi-column-drawer`、`components/bi-column-manager` 的口径；`region` / `percent` 作为内部兼容类型保留，不进入公共列设置可选项。

## Capabilities

### New Capabilities

- `bi-fill-grid`: 填报表格公共组件的对外行为契约——三形态开关组合、列与单元格数据结构、列配置抽屉与结构操作、行操作、校验与错误回填、粘贴规则、列数与行数边界、内置底部汇总、方法与事件契约。

### Modified Capabilities

无（仓库当前没有 `openspec/specs/` 下的既有能力规格）。

## Impact

- 代码：新增 `src/components/bi-fill-grid/`（组件容器、`schema`、`use-fill-sheet`、`use-fill-rules`、`use-fill-ops`、`use-fill-paste`、列抽屉包装、项目/分区 mock 选择器、底部汇总）；改造 `pages/data-platform/univer-entry/univer-entry.vue`。
- 依赖：沿用现有 `@univerjs/*` 1.3.0，不新增依赖。
- 复用与保留：`pages/data-platform/univer-entry/region-data.ts`、`components/RegionPickerDialog.vue` 被 vxe、vtable 两套页面直接引用，保持原路径不动。
- 公共契约：`FillColumn.options` 与内部 `ColDef.options` 改为 `{ code, name }[]`；`utils/bi-entry.ts` 的三套共用 `string[]` 口径不动。
- 路由与菜单：`/data-platform-univer-entry` 路径不变，仅页面内部实现变化。
- 样式：`html.univer-normal-rem`、`.univer-popup` 等全局覆盖随组件迁移；`.bfg-root` 加入 `bi-entry.less` 的 `--bi-*` 作用域，保证组件独立挂载时汇总栏取到同一套色板。
