# Spec Delta

## Purpose

定义填报表格公共组件的对外行为：单组件通过形态开关覆盖查看、设计、填报三种用法，按宿主的列定义渲染并在编辑态提供列配置、行操作、单元格校验与粘贴约束，通过固定的方法与事件向宿主暴露列、数据、选区、错误与形态。

## ADDED Requirements

### Requirement: 三形态组合

组件 SHALL 由 `mode`、`editable`、`structureEditable` 三个开关组合出查看态、设计态、填报态；`mode = 'view'` 时 SHALL 压制另外两个开关，组件只渲染纯文本。禁止新增第三种组件或额外形态入口。

#### Scenario: 查看态压制其余开关

- **WHEN** 宿主设置 `mode = 'view'` 且同时传入 `editable = true`
- **THEN** 组件按只读渲染，不出现输入控件、列配置抽屉、右键菜单与校验

#### Scenario: 设计态

- **WHEN** 宿主设置 `mode = 'edit'`、`editable = false`、`structureEditable = true`
- **THEN** 单元格不可录入，但表头可打开列配置抽屉并增删列

#### Scenario: 填报态

- **WHEN** 宿主设置 `mode = 'edit'`、`editable = true`、`structureEditable = false`
- **THEN** 单元格可录入、可增删行，表头不打开列配置抽屉

### Requirement: 列定义驱动

组件 SHALL 完全按宿主传入的 `{ field, label, type }` 渲染列名、列序与列类型，禁止自行推断或补全列；空列名与已停用列 SHALL 不渲染。

#### Scenario: 按传入顺序渲染

- **WHEN** 宿主传入的列定义顺序为 A、B、C
- **THEN** 表格列顺序为 A、B、C，组件不重排

#### Scenario: 停用列不渲染

- **WHEN** 列定义中某列标记为已停用
- **THEN** 该列不出现在表格与列配置抽屉中

### Requirement: 列类型与数值格式

组件 SHALL 支持文本、数值、日期、下拉选项、项目、项目分区六种列类型。数值列 SHALL 通过 `dataFormat` 取整数、普通数值、百分比三者之一；百分比列在组件内保存并展示带 `%` 的文本，比值换算由宿主适配层负责。

#### Scenario: 百分比列展示

- **WHEN** 宿主以数值列、`dataFormat = 'percent'`、展示值 `90.5%` 传入
- **THEN** 单元格显示 `90.5%`，组件不自行除以 100

#### Scenario: 非法类型配置

- **WHEN** 列类型为数值但 `dataFormat` 缺失
- **THEN** 组件按普通数值处理

### Requirement: 下拉选项编码与名称

下拉列选项 SHALL 为 `{ code, name }`：名称用于展示，编码用于对外提交。每个下拉列最多 50 项；编码 SHALL 必填、唯一，且只含字母、数字、下划线，长度 1~20；名称 SHALL 必填，长度不设上限。保存列设置时组件 SHALL 校验全部选项，命中错误时在抽屉内提示具体项并阻止提交。下拉列表 SHALL 只展示名称；`getData` 对下拉列 SHALL 返回编码，`setData` 收到编码 SHALL 还原为名称显示。手工输入编码或名称均视为合法值。

#### Scenario: 编码重复被拒绝

- **WHEN** 列设置抽屉中两项下拉选项使用同一编码，点击确定
- **THEN** 抽屉提示「第 N 项编码重复」并阻止提交

#### Scenario: 选项数量上限

- **WHEN** 下拉列已有 50 项
- **THEN** 添加选项按钮禁用；保存时若超过 50 项同样拒绝

#### Scenario: 编码格式校验

- **WHEN** 某选项编码包含下划线以外的符号，或超过 20 字符
- **THEN** 抽屉提示编码格式错误并阻止提交

#### Scenario: 展示名称提交编码

- **WHEN** 宿主 `setData` 写入 `{ code: 'done', name: '已完成' }` 对应编码 `done`，用户在单元格下拉选择「已完成」
- **THEN** 网格显示「已完成」，`getData` 返回 `done`

### Requirement: 单元格与项目列数据结构

组件 SHALL 以 `cellData[行][列]` 表示单元格，第 0 行为表头，业务行自第 1 行开始。文本、数值、日期、下拉列 SHALL 存 `{ v }`；项目与项目分区列 SHALL 存 `{ v: 名称, custom: 三字段 }`，项目固定输出 `project_id`、`project_code`、`project_name`，项目分区固定输出 `project_zone_id`、`project_zone_code`、`project_zone_name`。 项目与项目分区列 SHALL NOT 接受键盘直接改写或粘贴写入；这两类列的写入只能来自内置选择器，组件 SHALL 拦截其键盘输入、删除与粘贴。

#### Scenario: 初始化表头

- **WHEN** 组件以 5 列初始化
- **THEN** `cellData[0]` 依次写入各列 `label`，`cellData[1]` 起为业务行

#### Scenario: 选择项目

- **WHEN** 项目列选中「北京总部基地」
- **THEN** 单元格为 `{ v: '北京总部基地', custom: { project_id, project_code, project_name } }`


#### Scenario: 项目列禁止手动改字

- **WHEN** 用户在填报态选中项目/项目分区列单元格后直接键入、按删除键或粘贴文本
- **THEN** 输入被拦截，单元格值不变；双击该格仍可打开选择器写入

### Requirement: 行初始化与行操作

填报态 SHALL 新建时渲染 100 个空业务行；新增行 SHALL 追加在末尾且为空行，禁止按列默认值预填。填报态 SHALL 提供右键「上方/下方插入 N 行」与「删除选中行」；设计态与查看态 SHALL 不提供行操作。

#### Scenario: 新增行

- **WHEN** 填报态通过右键插入行
- **THEN** 表格追加空行，所有单元格为空

#### Scenario: 表头不可删除

- **WHEN** 删除行的范围包含表头行
- **THEN** 操作被拒绝，表头保持不变

### Requirement: 列结构操作

设计态 SHALL 支持点击表头打开列配置抽屉，配置字段名称、物理字段名、列类型、必填、默认值与类型专属项；SHALL 支持表头右键增列与删列。已发布表单 SHALL 锁定列类型与物理字段名。组件 SHALL NOT 提供列序调整能力。列配置抽屉 SHALL NOT 提供列宽输入与「删除该列」按钮（删列仍走表头右键）；默认值输入框仅在勾选必填时展示，取消必填 SHALL 清除默认值。项目与项目分区列各 SHALL 最多一列：已有同类列时，列类型下拉中对应选项 SHALL 禁用。

#### Scenario: 修改列名

- **WHEN** 设计态在列配置抽屉修改字段名称并确认
- **THEN** 表头显示新名称，`columns-change` 回传新列定义，物理字段名不变

#### Scenario: 已发布锁定类型

- **WHEN** 表单已发布后打开列配置抽屉
- **THEN** 列类型与物理字段名只读并提示不可修改

#### Scenario: 无列序调整

- **WHEN** 用户在表头右键或列配置抽屉寻找列序调整入口
- **THEN** 组件不提供任何换序入口

#### Scenario: 默认值仅必填时可见

- **WHEN** 列配置抽屉中取消勾选「必填」
- **THEN** 默认值输入框隐藏，提交后该列 `defaultValue` 被清除

#### Scenario: 同类项目列不可重复选择

- **WHEN** 已有项目列，打开另一列的列配置抽屉
- **THEN** 列类型下拉中的「项目」选项禁用，「项目分区」仍可选；已有项目分区列时同理

### Requirement: 列数上限

组件 SHALL 校验业务列数上限为 100；达到或超过上限时 `validateColumns()` SHALL 返回超限错误，宿主据此阻止保存。组件禁止静默丢弃列或自动截断。

#### Scenario: 列数超限

- **WHEN** 设计态新增列后列数为 101
- **THEN** `validateColumns()` 返回超限错误

### Requirement: 单元格校验与错误回填

组件 SHALL 在可录入时执行单元格级校验（必填、类型、选项、长度），就地标红并回传错误集合，禁止自行弹出全局提示。整行所有非停用列为空时 SHALL 跳过该行；任一列有值 SHALL 按列配置逐列校验。`setErrors` SHALL 支持按 `{ rowId, fieldId }` 回填，`getErrors` SHALL 读回同一集合。

#### Scenario: 整行全空跳过

- **WHEN** 某行所有非停用列均为空
- **THEN** 该行不参与校验，也不计入有效行

#### Scenario: 后端错误回填

- **WHEN** 宿主调用 `setErrors([{ rowId, fieldId, message }])`
- **THEN** 对应单元格标红，`getErrors()` 返回同一集合

### Requirement: 粘贴规则

组件 SHALL 在粘贴超出列范围、覆盖表头、含非法值或含项目/项目分区列时整次拒绝，并定位首个非法单元格；禁止部分成功或静默截断。

#### Scenario: 粘贴含项目列

- **WHEN** 粘贴区域包含项目或项目分区列
- **THEN** 整次粘贴被拒绝并提示「项目/项目分区列仅支持手动选择」

#### Scenario: 粘贴含非法值

- **WHEN** 粘贴区域中有一格数值非法
- **THEN** 整次拒绝，定位首个非法格并给出「第 N 行 列名：原因」

### Requirement: 大数据量边界

行数不超过 3000 时组件 SHALL 实时标红；超过 3000 行时 SHALL 关闭实时标红，改由宿主提交时整表校验并通过 `setErrors` 回传展示。

#### Scenario: 超过 3000 行

- **WHEN** 表格行数超过 3000 且用户继续录入
- **THEN** 组件不做实时标红，仅在宿主回传错误后标红

### Requirement: 对外方法契约

组件 SHALL 暴露 `getColumns`、`getData(options)`、`setColumns`、`setData`、`validateRows`、`validateColumns`、`setErrors`、`clearErrors`、`getErrors`、`setMode`、`setPermissions`、`focusCell`、`getSelection`、`reset`、`destroy`。`getData` 的 `validOnly` SHALL 区分提交取有效行与草稿取全量行；`validateRows` 与 `validateColumns` SHALL 返回 `{ valid, errors, firstError }`，`firstError` 含 `{ rowId, fieldId }`。

#### Scenario: 草稿取全量

- **WHEN** 宿主保存草稿时调用 `getData({ validOnly: false })`
- **THEN** 返回包含空值与非法值的全部原始行，组件不过滤

#### Scenario: 提交后切只读

- **WHEN** 提交成功后宿主调用 `setMode('view')`
- **THEN** 组件原地切换为只读，不重建实例、不丢失列序

### Requirement: 事件契约

组件 SHALL 派发 `change`、`columns-change`、`selection-change`、`cell-dblclick`、`validation-change`。`change` 与 `validation-change` SHALL 仅在可录入时派发；设计态改列 SHALL 只派发 `columns-change`。

#### Scenario: 设计态改列

- **WHEN** 设计态修改列定义
- **THEN** 组件派发 `columns-change`，不派发 `change`

#### Scenario: 双击单元格

- **WHEN** 用户双击业务行单元格
- **THEN** 组件派发 `cell-dblclick`，携带行列坐标与列定义

### Requirement: 内置底部汇总栏

组件 SHALL 在表格下方渲染汇总栏，展示当前单元格、数据行数、选中格数、错误数与选区统计（计数/求和/平均/最大/最小）；数据、错误与选区变化后汇总 SHALL 自动刷新，宿主无需维护重复状态。汇总栏 SHALL NOT 包含保存或提交按钮。

#### Scenario: 汇总随校验结果刷新

- **WHEN** 宿主调用 `validateRows()` 或组件实时校验得到 N 处错误
- **THEN** 汇总栏错误数显示为 N

#### Scenario: 保存按钮只在宿主

- **WHEN** 宿主在页面顶部放置保存按钮并调用 `validateRows()` / `getData({ validOnly: true })`
- **THEN** 组件汇总栏只展示统计，不出现保存按钮，提交行为完全由宿主决定
