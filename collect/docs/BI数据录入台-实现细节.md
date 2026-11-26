# Univer 数据录入台 —— 已实现功能与实现细节

> 只记 Univer 一套：公共组件 `bi-fill-grid` 的已实现功能与实现机制。选型见 `BI数据录入台-选型指南.md`。
> 入口 `/data-platform-univer-entry`；宿主页 `src/pages/data-platform/univer-entry/univer-entry.vue`（顶部保存按钮 + `<BiFillGrid>`）；组件 `src/components/bi-fill-grid/`（15 文件 ~4.5k 行）。依赖 `@univerjs/presets@1.3.0` 核心 + sort/filter/find-replace/data-validation 四个 OSS preset，`react@19` 为内部硬依赖。范围：文本 / 数字 / 下拉 / 日期 / 项目 / 项目分区六类列。

## 1. 已实现功能

| 分类 | 已实现 |
| --- | --- |
| 表格基础 | 虚拟滚动、冻结表头行（`ySplit=1,xSplit=0`，不冻结列）、列宽（px，新增列固定 120px）、列头排序与列筛选 |
| 单元格编辑 | 文本 / 数字键入（数字格式整数 / 普通 / 百分比）、下拉（LIST + `renderMode:TEXT`，存名称导出编码）、日期（只认 `YYYY-MM-DD` 文本）、百分比、项目 / 分区（专用弹框写入）、复制粘贴、填充柄、富文本换行、撤销重做 |
| 校验 | 必填 / 长度 / 正则 / 唯一 / 跨列（自研整表扫描，唯一列预建索引）、下拉值域、数字 min/max 与必须整数、错误红框淡红底、`revision` 去抖 260ms + ≤3000 行签名增量标红、提交 `validateRows()` 全表扫 |
| 列配置 | 新增 / 编辑列抽屉（§4）、插列 / 删列走右键菜单同步 `defs`、项目 / 分区列各限一列 |
| 汇总与权限 | 底部汇总栏（活动格 / 行数 / 选中 / 错误 / 选区统计）、`mode+editable+structureEditable` 推导三项权限、15 个对外 API（§5）、6 个事件、亮暗双模 |

## 2. 数据模型

没有行对象，工作表是二维单元格矩阵。`readRecords(defs)` 用 `getCellDatas()` 读原始格（保留 `custom` 里的项目 / 分区 id 与编码），有日期列时额外读 `getDisplayValues()` 区分真日期与随手数字，现拼 `EntryRecord[]`。数据行 = 网格行号 − `HEADER_ROW`(0) − 1。

工作簿存档 `IWorkbookData` 是运行时快照，三层按坐标查：

| 层 | 关键字段 | 说明 |
| --- | --- | --- |
| Workbook | `sheetOrder` / `sheets` / `styles` | 工作表顺序单独存数组；`styles` 是工作簿级样式池 |
| Worksheet | `rowCount` / `columnCount` / `cellData` / `styles` / `mergeData` / `rowData` / `columnData` / `freeze` | `cellData` 稀疏（空行不占空间）；`rowData`/`columnData` 只存与默认值不同的覆盖（`h`/`w`/`hd`） |
| Cell | `v` / `t` / `f` / `s` / `p` / `custom` | `custom` 存项目 / 分区业务字段；没有行 id |

行列都不是实体：删第 1 行等于所有下行键 −1；`columnData` 没有列名与列类型，「姓名是文本列、年龄是数字列」必须自建 `ColDef[] → 列索引` 映射。存档是只读视图，写入只能发命令（`setValue`/`setValues`/`executeCommand`），直接改对象画布不响应。

脏标记用逐行签名增量比对：维护 `liveSignatures` + `recordSignature(defs,rec)`（`\u0001` 连接各列），只重算签名变化的行；改回原值后脏标记自动消失。结构变更必须「读整表 → 改每行 → 整块 `setValues`」，O(行×列)，随后 `applyChrome()` 重下发。

## 3. 关键机制

**验证层只管选项 / 区间，不管拦写。** 下拉编译成 `requireValueInList(optionNames)`、数字编译成 `requireNumberBetween`，都 `setAllowBlank(true)` + `showErrorMessage:false`。非法值照常写入，红框与提交拦截由自研层统一负责。

**结构变更后整轮重下发。** 数据验证、列格式、列宽、显隐、冻结、筛选区全挂在具体列区间上，删列挪列即错位。`applyChrome()` 依次 `writeHeader`（含必填 `*`）→ `applyColumnWidths` → `applyColumnVisibility` → `applyColumnFormats` → `applyDataValidation` → `applyFreeze(false)` → `ensureFilter()` → `releaseSelection()`；漏一步静默失效。数据装载与结构变更统一收口到 `afterDataChanged()`（同时清错误、重置校验基线、刷新汇总栏）。插列 / 删列、移序按**旧 `defs` 读、改完再写回**。

**校验链。** 任意命令 → `bumpRevision()`（去抖 260ms）→ `runLiveValidation()` 按行签名只重算变化行；>3000 行录入期跳过标红，提交 `validateRows()` 全表扫。

**下拉存名称、导出编码。** `getData()` 用 `optionNameOfCode`/`optionCodeOfName` 双向转换，名称或编码都能键入。`renderMode` 取数值 `TEXT=0`（平时与文本列一致，进入编辑态由原生弹列表）。`requireValueInList(values,multiple,showDropdown)` 的 `values` 传 `o.name[]`。选项在抽屉按 `{code,name}` 录入（§4）。

**百分比是 `xxx%` 文本格。** 对外配 `number`+`dataFormat:'percent'`，内部存文本。`12`→`1200%`，`0.12`→`12%`，带 `%` 原样。输入走 `normalizePercentInput()`（带 `%` 返回，否则 ×100 补 `%`）；写入钉 `{v,t:4,s:{n:{pattern:'@'}}}`；`revision` 里回扫归一（只在真变化时写回避免自激）；读回同一函数幂等，`percentNumber()` 把 `12%`→`12` 供 min/max 判定。

**右键菜单裁剪。** `HIDDEN_CONTEXT_MENU_CONFIG` 隐藏 22 项，建表后 `keepQuickAndLayout(mainArea/colHeader/rowHeader)` 只留 Quick 与 Layout 组：单元格复制 / 剪切 / 粘贴 + 插入 / 删除行，列头复制 / 剪切 / 粘贴 + 左右插列 / 删列（走业务链路同步 `defs`）。列头插列 ID 是 `insert-multi-cols-before`、单元格子项是 `insert-col-before`。

**「点中格」判定。** 用容器 `pointerdown` + window `pointerup`、位移 ≤4px 视为点击，再读 `getActiveCell()`（活动格在 `pointerdown` 时已落文档模型）。用于点表头开抽屉、点项目列开弹框；拖选、拖填充柄、右键都排除。

**粘贴约束。** 多格粘贴在捕获阶段整次校验，四类拒绝（超列范围、覆盖表头、含项目 / 分区列、含非法值）回传 `paste-rejected`，由宿主展示提示。项目 / 分区列单格粘贴也拒绝。

**项目 / 分区列。** 单元格存 `{v:名称, custom:{id,code,name}}`，`v` 走原生文本渲染，`custom` 提交时直取不反查。字段固定：项目 `project__id/project__code/project__name`，分区 `project_zone_id/project_zone_code/project_zone_name`。各限一列，已有同类时类型选项禁用、字段名与类型锁定；只能双击两棵选择树单选回填。

**表头必填星号与文本提示。** 必填 `*` 上红色用富文本且 label 段显式加粗（`newRichText().span(label,{bold:true}).span(' *',{bold:true,color:REQUIRED_MARK_COLOR})`），并设 `renderConfig.isRenderStyle=1`。文本型数字提示要同时关三个开关（在 `createWorkbook` 之后写）：`sheets-ui.config` 的 `disableForceStringAlert`/`disableForceStringMark` + `sheets-numfmt.config` 的 `disableTextFormatAlert`。表头文字仍存纯文本镜像 `'姓名 *'`。

## 4. 列设置抽屉

`bi-fill-grid/src/components/column-setting-drawer.vue`，右侧 `el-drawer`（class `bfg-col-drawer`，宽 440px，走 `--el-*` 色板）。

| 项 | 规格 |
| --- | --- |
| 配置项 | 列名、物理字段名、列类型、数值格式（整数 / 普通 / 百分比）、日期格式、下拉选项（code + name）、必填、默认值（仅必填显示） |
| 提交校验 | 列名非空；下拉选项 1~50 项，编码 `/^[A-Za-z0-9_]{1,20}$/` 且唯一、名称非空 |
| 锁定项 | 项目 / 分区列字段名与类型锁定；已有同类列时对应类型选项禁用 |
| 入口 | 点列头打开；插列 / 删列走右键菜单 |

## 5. 组件契约

`FillGridApi` 15 个方法：

| 分组 | 方法 |
| --- | --- |
| 列 / 数据 | `getColumns()` / `setColumns(columns)` / `getData({validOnly})` / `setData(rows,{resetRowId})` |
| 校验 | `validateRows()` / `validateColumns()` / `setErrors(errors)` / `clearErrors()` / `getErrors()` |
| 形态与权限 | `setMode(mode)` / `setPermissions(permissions)` |
| 交互 / 生命周期 | `focusCell(row,col)` / `getSelection()` / `reset()` / `destroy()` |

- `getData({validOnly:true})` 只取有效行（提交用），缺省取全量（草稿）；下拉导出编码，项目列导出 `custom` 三字段。
- 错误统一 `{rowId,fieldId,message}`，组件内做 `rowId ⇄ 网格行号` 换算，宿主不接触行号。
- 事件：`change` / `columns-change` / `selection-change` / `cell-dblclick` / `validation-change` / `paste-rejected`。
- 形态：`mode`(`view`/`edit`)+`editable`+`structureEditable` 推导 `canEditCell`/`canEditStructure`/`canOperateRows`；`view` 以 DOM 级输入拦截实现只读。
- 保存按钮留宿主页。
