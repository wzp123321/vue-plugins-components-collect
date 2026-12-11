# Design

## Context

见 proposal.md - Why。现状约束：仓库是 Vue3 + Vite + TS + Element Plus 的纯前端演示工程，无后端；`metric-catalog` 已有 6 条带口径的指标 mock 数据（`MetricDetail`：code / kind / expr / sourceTable / sourceField / dimensions / domain），但关系只以 `expr` 文本隐式存在。新增页面须遵循本仓库惯例：路由放 `src/router/modules/*.ts`，页面放 `src/pages/<类目>/<页面>/`，侧边栏手工维护 `src/views/layout/aside-box/constant.ts`，提交前跑 `node scripts/check-nav-routes.mjs`。

技术方案参考了市面主流血缘产品（2025–2026）：OpenMetadata（React Flow + dagre）、Apache Atlas（D3 + dagre-d3）、DataHub（Lineage V3，每层限节点降采样）、DataLeap（Canvas 画线 + React 节点）、DataWorks（AntV G6 + DAGRE）。共识是布局层用 dagre（有向无环、层级语义强、结果确定），力导向只用于关系探索；大规模产品普遍做视口裁剪、按层限节点、Canvas/WebGL 渲染。

## Goals / Non-Goals

**Goals:**
- 一次建全图数据模型（六类节点、四类边），界面分视图消费同一份数据。
- 界面先落地血缘视图，语义模型与全景作为切换视图。
- 显式字段表达指标引用，杜绝正则解析表达式。
- 图 + 表双呈现，覆盖追溯、影响分析、语义理解三类问题。

**Non-Goals:**
- 不做字段级（列级）血缘、时间窗口过滤、图上编辑口径、导出。
- 不引入后端；数据仍走 mock，但预留接后端的函数边界。
- 不做虚拟渲染 / WebGL——本期节点规模控制在数十个。
- 不修改 `metric-catalog` 已有页面的交互，仅扩展其类型与 mock 数据。

## Decisions

### 1. 布局用 dagre，渲染用 AntV G6

图布局层用 dagre 计算层级坐标（`rankdir: 'LR'`），渲染与交互层用 `@antv/g6`。理由：dire 血缘是明确的分层 DAG，布局结果需确定可复现（力导向每次打开位置不同，不适合溯源）；G6 内置缩放、拖拽、小地图、节点命中，省去自绘交互，且与国内血缘产品（DataWorks）技术栈同源。

被否方案：
- echarts graph：无 DAG 分层能力，不在任何主流血缘产品中使用。
- React Flow：React 专属，与本项目 Vue3 冲突。
- 纯 SVG 自绘：缩放/拖拽/连线命中需全部手写，规模上来要重写，长期成本高。

dagre 输出的坐标是节点中心点，需在转换成 G6 数据时换算为左上角（减去节点宽高的一半）。

### 2. 边只存依赖方向，反向遍历即影响面

边统一存「引用方 → 被引用方」（派生指标 → 原子指标）。下游影响分析 = 反向遍历，上游溯源 = 正向遍历。不存双向冗余边，避免两份数据漂移。主题域到指标的边标记为分类边，血缘遍历时必须排除（否则传递闭包会把同域无关指标全部卷入）。

### 3. 引用关系用显式字段 refMetrics

在 `MetricDetail` 上新增 `refMetrics: string[]`（值为指标 code）。`m-2` 的 `SUM([MTR_ENERGY_DAILY])` 对应 `refMetrics: ['MTR_ENERGY_DAILY']`。理由：`expr` 里的 `[CODE]` 形式可正则匹配，但复合指标用中文口语（"售电量""供电量"）无法可靠解析，显式字段是唯一可靠来源。本期不移除 `expr`（仍用于详情展示），但它不参与建图。

### 4. 维度与事实表的节点边界

全局维度字典 `METRIC_DIMENSIONS` 与指标上的 `dimensions[]` 是两类语义：前者是定义、后者是使用。图中只建一份维度节点，由指标的 `dimensions[]` 连边到该节点；不在图上把维度做成共享超级节点展开到所有指标（会退化成毛球）。语义模型视图按需求限制为「一个事实表 + 其直接关联的维度与原子指标」，不做全局展开。

### 5. 数据模型一次建全，视图按过滤消费

`LineageGraph = { nodes: LineageNode[], edges: LineageEdge[] }` 一次由指标数据转换得到。三视图共享同一实例；血缘视图过滤出指标+事实节点并按依赖边布局，语义模型视图过滤单个事实表邻域，全景视图按主题域分组。切换视图不重建数据对象。

### 6. mock 数据补一条完整三级链

现有 6 条只有 `m-2 → m-1` 一条真边。新增指标使链条覆盖原子 → 派生 → 复合三级（例如新增"售电量同比增量"派生自"累计售电量"，随后复合指标引用它），确保传递闭包可被演示（至少三跳）。新增数据同样遵循 `MetricDetail` 结构并填 `refMetrics`。

### 7. 数据访问边界

新增 `fetchLineageGraph()` 返回 `{ nodes, edges }`，内部读指标 mock 并做转换；保留 TODO 注释标注接后端位置。转换逻辑写成纯函数（输入指标列表、输出图结构），便于单测与将来替换数据源。

## Risks / Trade-offs

- [G6 与本项目既有图表入口不同] → 仓库已装 G6 v4.8.24，复用该版本不升级（避免破坏既有 G6 参考页）；按 v4 文档核对 import 与配置，封装在单一图视图组件内不扩散到页面其他部分。
- [dagre 坐标与 G6 坐标原点不一致导致连线错位] → 统一在转换层做中心点→左上角换算，转换后校验一条边的两端坐标。
- [按主题域过滤后可能出现孤立节点] → 过滤时仅保留至少有一条边相连的节点，并在图上给出提示。
- [新增依赖增大产物体积] → 仅 G6 与 dagre 两个包，按需引入 G6 组件；若体积超标再评估换轻量方案。
- [mock 数据量小，视图切换差异不明显] → 由前述三级链数据扩充覆盖，确保血缘传递与多主题域样本充足。

## Migration Plan

1. 扩展 `metric.api.ts` 类型与 mock（加 `refMetrics`、补三级链数据），对现有调用方无破坏性（新增可选字段）。
2. 新增 `fetchLineageGraph` 与纯函数转换层。
3. 新增页面与组件，注册路由与导航。
4. 跑 `node scripts/check-nav-routes.mjs` 与类型检查验证。
5. 回滚：删除新页面与路由/导航项、移除新增依赖即可，不影响 `metric-catalog`。

## Open Questions

（无。当前探索阶段的关键决策均已拍板。）
