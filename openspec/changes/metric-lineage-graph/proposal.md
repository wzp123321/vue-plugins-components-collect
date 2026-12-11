# Proposal

## Why

`metric-catalog`（指标口径管理）已有 6 条带完整口径的指标数据，但指标之间的关系是藏在 `expr` 字符串里的隐式文本（`SUM([MTR_ENERGY_DAILY])`、`(供电量 - 售电量) / 供电量`），只能人眼逐个读。这导致三个业务问题无法回答：改一个原子指标会波及哪些下游、一个复合指标的数值追到根上是哪张表哪个字段、哪些指标在重复定义同一口径。市面主流数据产品（OpenMetadata、DataHub、DataWorks、dbt）均已把血缘作为核心能力，采用「图 + 表」双视图呈现；本仓库作为组件收集站，数据中台板块缺少这一环。

## What Changes

- 新增独立页面 `metric-lineage-graph`，挂在路由模块 `data-platform` 下，并同步侧边栏导航分组（新页面，非 Tab）。
- 一次建全图数据模型：节点覆盖事实表、维度、原子指标、派生指标、复合指标、主题域六类；边覆盖「指标→依赖指标」「事实→原子指标」「指标→可用维度」「主题域→指标」。数据模型一次到位，界面分视图消费。
- 界面先做血缘视图（ dagre 分层 + AntV G6 渲染），另提供语义模型视图、主题域全景视图两个切换 Tab；三者共享同一份节点/边，不做三套数据。
- 新增 Impact Analysis 表格视图（图/表切换），以行表形式列出上下游指标、深度、口径信息，参照 OpenMetadata 的 Impact Analysis。
- 关系表达改为显式字段：指标详情新增 `refMetrics: string[]` 记录引用指标，不再依赖正则解析 `expr` 文本。
- 扩充 mock 数据，构造一条完整的三级血缘链（原子→派生→复合），使传递影响分析可被演示。
- 交互：中心聚焦 + 上下游按层展开、上下游深度控制、点节点高亮链路 + 复用现有 `MetricDetailPanel` 显示口径、缩放/适应屏幕/缩略图、按主题域过滤。
- 本期只读：不实现图上编辑口径、时间窗口过滤、字段级血缘、导出。

## Capabilities

### New Capabilities

- `metric-lineage`: 指标血缘图谱能力——以图和表两种视图表达指标、事实表、维度、主题域之间的依赖与派生关系，支持上下游追溯、影响分析与语义模型查看。

### Modified Capabilities

（无。本仓库当前没有已注册的 specs。）

## Impact

- 新增页面与组件：`src/pages/data-platform/metric-lineage-graph/`（页面 + 图视图组件 + 表格视图组件 + 数据转换 hook）。
- 修改：`src/router/modules/data-platform.ts`（新路由）、`src/views/layout/aside-box/constant.ts`（新导航项）。
- 修改：`src/pages/data-platform/metric-catalog/metric.api.ts`（类型加 `refMetrics`，扩充 mock）。
- 新增依赖：`@antv/g6`、`dagre`（含 `@types/dagre`）。
- 提交前须运行 `node scripts/check-nav-routes.mjs` 校验路由与导航一致。
