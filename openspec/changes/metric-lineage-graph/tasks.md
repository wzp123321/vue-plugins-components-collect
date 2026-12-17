# Tasks

## 1. 依赖与数据层准备

- [x] 1.1 安装 `@antv/g6`、`dagre` 与 `@types/dagre`，确认 `package.json` 与 lockfile 更新且 `pnpm install` 无冲突
- [x] 1.2 在 `metric.api.ts` 的 `MetricDetail` 加 `refMetrics: string[]` 字段，验证 TS 类型检查通过、现有调用方无破坏
- [x] 1.3 给现有 mock 补 `refMetrics`（至少 `m-2` → `MTR_ENERGY_DAILY`），并新增指标凑齐原子→派生→复合三级链（≥3 跳），验证数据流至少含一条完整传递链且覆盖多个主题域

## 2. 图数据转换层

- [x] 2.1 定义 `LineageNode` / `LineageEdge` / `LineageGraph` 类型（六类节点、四类边），验证类型覆盖 proposal 列出的全部节点与边种类
- [x] 2.2 实现纯函数 `buildLineageGraph(metrics)`：指标→节点、`refMetrics`→依赖边、`sourceTable`→事实节点、`dimensions[]`→维度节点、`domain`→主题域节点，验证输入 mock 输出节点数与边数符合预期
- [x] 2.3 实现上下游传递闭包函数（按依赖边正向取上游、反向取下游，返回层级深度），验证选中 `m-1` 能列出全部间接下游及深度、选中末端复合指标能追到事实表、孤立节点返回空不报错
- [x] 2.4 实现 dagre 坐标转换：中心点→左上角换算，验证任意一条边两端节点坐标对应无错位
- [x] 2.5 新增 `fetchLineageGraph()` 数据访问函数并加接后端 TODO 注释，验证返回结构与转换层一致

## 3. 血缘视图（图）

- [x] 3.1 新建页面 `src/pages/data-platform/metric-lineage-graph/metric-lineage-graph.vue`，搭三视图 Tab 骨架，验证页面可独立打开
- [x] 3.2 实现血缘图组件：G6 渲染 dagre 布局的依赖图，验证图可缩放/拖拽、节点按层级左右排布
- [x] 3.3 实现上下游深度控制（默认与可调），验证深度只截断 traceItems 的高亮与表格聚焦范围，图中节点与边不隐藏、不淡化
- [x] 3.4 实现点节点高亮血缘链路 + 其余节点与边保持原样，不缩小、不淡化、不降透明度，复用 `MetricDetailPanel` 展示口径，验证点选后高亮与详情同时正确
- [x] 3.5 实现图控制：适应屏幕、缩略图，验证大图下可一键 fitscreen 并通过缩略图定位

## 4. 血缘视图（表）与过滤

- [x] 4.1 实现 Impact Analysis 表格视图：图/表切换，以行表列出上下游节点（名称/类型/深度/口径表达式），验证表内容与图选择同一传递闭包结果
- [x] 4.2 实现表格上下游方向切换与数量显示，验证切换后行内容与方向数量同步更新
- [x] 4.3 实现按主题域过滤，验证过滤后仅保留该主题域节点及相连边、孤立节点被剔除且有提示

## 5. 语义模型与全景视图

- [x] 5.1 实现语义模型视图：选中事实表展示其直接关联的维度与原子指标，验证中心事实表的邻域完整且不含全局毛球
- [x] 5.2 实现主题域全景视图：按主题域对指标分组展示，验证主题域分组正确且不作为血缘边参与追溯

## 6. 路由与导航接入

- [x] 6.1 在 `src/router/modules/data-platform.ts` 注册新路由，在 `src/views/layout/aside-box/constant.ts` 加导航项，验证可经侧边栏进入页面
- [x] 6.2 运行 `node scripts/check-nav-routes.mjs`，验证路由与导航一致无孤儿项

## 7. 集成校验

- [x] 7.1 跑全仓 eslint / stylelint / vue-tsc，验证仅改动文件 0 error（警告基线除外）
- [x] 7.2 逐条对照 specs 的 scenario 手工验证三视图切换、追溯、表格、过滤、只读约束，验证每条 scenario 有对应可观察结果
