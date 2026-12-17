# Design

## Context

数据中台板块（metric-catalog / metric-lineage-graph）已能运行，但三处承诺与实现不符，一处工程约定违反。本 design 只处理纯前端、确定性修复；动机与非目标见 `proposal.md`，行为契约见 `specs/`。

关键现状（均已实读核对）：

- `lineage.api.ts::buildLineageGraph` 在 110–119 行按 `metric.refMetrics` 建 `depends` 边，`addEdge`（53 行）只按 edge.id 去重，无环校验。
- `layoutGraph()` 在 `lineage.api.ts:262`，把 dagre 中心点坐标写回 `node.x/node.y`；`fetchLineageGraph`（312 行）在建图后调用一次。
- `metric-lineage-graph.vue::filteredGraph`（176 行）过滤节点后直接返回原节点对象（`source.nodes.filter`），这些对象带全图布局时的旧 x/y，因此过滤后节点稀疏错位；未选主题域时直接返回已布局的 source。
- 同一文件 `traceItems`（199 行）按深度截断，深度参数已经存在；`design.md` 决策 8 明确深度只改高亮，而 `metric-lineage-graph/tasks.md 3.3` 措辞要求"深度=1 时图只显示一跳邻居"，两处冲突。
- `metric.api.ts:695` 试算值为 `sampleValue * (0.6 + hash%80/100)`，`expr` 从不参与计算；结果由 `MetricCalcPanel.vue` 呈现。
- `capability-profiles.ts` 的 `CapabilityProfile` 结构为 `path / positioning / needs[] / usage? / notes? / alternatives?`，已登记 catalog 但无 lineage 页。

## Goals / Non-Goals

**Goals:**

- 血缘图在脏数据成环时仍保持结构可信，图与双向溯源都基于无环图。
- 过滤操作后图的布局与过滤结果一致，不残留旧坐标。
- 深度控制语义在文档与实现间一致，且图结构始终完整可见。
- 试算结果不再让使用者误认为口径已执行。
- 血缘页进入能力倒排索引。

**Non-Goals:**

- 不接后端、不改接口契约、不引入 axios；fetch 仍是本地 mock。
- 不实现前端表达式引擎或 SQL 编译；`expr` 依旧不执行。
- 不做指标 CRUD、审批、版本历史、口径唯一硬校验。
- 不做字段级血缘（sourceField 仍是逗号字符串）。
- 不引入虚拟渲染 / 视口裁剪。
- 不改动既有 `LineageNode` / `LineageEdge` / `TraceItem` 类型契约。

## Decisions

### 决策 1：环检测用局部可达性检查，建边前判定

新增纯函数 `wouldCreateCycle(edges, from, to)`：沿已有 `depends` 边从 `to` 出发做 BFS/DFS，若能到达 `from`，则加入 `from→to` 会成环。`buildLineageGraph` 在建 `depends` 边前调用它，命中则跳过该边。

- 为什么不建完图后跑 SCC 再删边：局部检查是 O(E) 且无副作用，能在边生成处就地拒绝；SCC 要遍历全图再删边，且删边后需保证剩余边仍无环，逻辑更重。
- 为什么不在 `addEdge` 里统一做：`addEdge` 也用于 `fact-metric` / `domain-metric` / `metric-dimension` 分类边，环约束只对 `depends` 有意义，放在调用点更精确。
- 自引用（`from === to`）与悬空边（引用指标不存在）沿用现有过滤，不进本函数。
- 备选否决：在 `fetchLineageGraph` 之后独立跑检测再清理——会与布局、溯源重复遍历，且图已构造完才发现问题。

### 决策 2：过滤后重跑已有布局，放在 computed 内

在 `filteredGraph` computed 的过滤分支返回前调用 `layoutGraph(result)`；未选主题域时保持直接返回已布局的 source，不重复布局。

- 为什么在 computed 内而非视图层 watch：图与表共用同一份 `traceItems` / `filteredGraph`，布局坐标若由视图层二次写入会破坏"单一数据源"；computed 内重算保证所有消费方拿到同一份带新坐标的图。
- `layoutGraph` 是纯函数（返回新对象、不改入参），可安全在 computed 内调用；它没有外部副作用。
- 代价：每次主题域切换多跑一次 dagre。当前约 20 指标规模可忽略；规模上来后属于三期视口裁剪范畴。

### 决策 3：深度口径以 design 决策 8 为准，修正 tasks 措辞

保持现有实现：深度只截断 `traceItems`（高亮与表格聚焦范围），图中节点与边不隐藏、不淡化。把 `metric-lineage-graph/tasks.md 3.3` 的"深度=1 时图只显示一跳邻居"改为与决策 8 一致的表述。

- 为什么不按 tasks 3.3 隐藏节点：隐藏会破坏图结构的完整可读性，且 `LineageGraphView` 无节点显隐机制；改动量也更大。
- 这是规格口径裁决，不是功能新增；spec 中 `深度控制只调整高亮` 一条固化此结论。

### 决策 4：试算诚实化只改呈现层文案

在 `MetricCalcPanel.vue` 的结果区增加可见标识："演示数值由 mock 生成，口径表达式未执行"。不改 `metric.api.ts` 的取值逻辑，不新增计算分支。

- 为什么不实现表达式引擎：前端执行 `expr` 等于把语义层的编译器写错地方，且与仓库既有 `/plugins-draggable-formula` 解析参考重复投入；二期若产品化，真试算放后端。
- 标识必须在结果区域内可见，不靠 tooltip / 折叠 / 页面外部说明。

### 决策 5：画像条目按现有结构补一条

在 `capability-profiles.ts` 增加一条 `CapabilityProfile`：`path: '/data-platform-metric-lineage'`，`positioning` 一句话定位，`needs` 写真实需求句（如"改一个指标的口径后看哪些看板受影响"、"追溯一个复合指标来自哪张事实表"），level 用 `fits`。不新增字段、不改接口。

## Risks / Trade-offs

- **[环检测误删合法边]** → depends 语义本就要求 DAG，成环即脏数据；剔除后图中该链路断开是正确行为，notes 中记录"环边被拒绝"便于排查。真实指标若确需互相引用属建模错误，不是本功能要兼容的场景。
- **[过滤后重布局的坐标跳动]** → 主题域切换时节点位置重排属预期（用户从稀疏错位变为均匀排布）；同一主题域内不重复布局，避免抖动。
- **[试算标识影响演示观感]** → 文案简短、样式克制但可见；诚实性优先于演示美观，这是本 change 的核心价值。
- **[tasks.md 加密导致编辑异常]** → 本机 E-SafeNet 环境下 Edit 可能报"内容与 old_string 不一致"；写前用 `head -c` 读明文，写后用 `tr -dc '\0' | wc -c` 复验为 0，异常时从 file-history 取明文快照写回，不用 sed。
- **[无单测框架落点]** → 环检测与布局为纯函数，但仓库无单测目录约定；以构造成环 mock 的手工验证 + ts-check + 四项 pre-commit 检查验收，不为此引入测试框架。

## Migration Plan

纯前端改动，无数据结构变更、无持久化迁移。按顺序实施：环检测 → 画像登记 → 试算标识 → 坐标重算 → 规格措辞修正 → 四项检查。回滚即 revert 对应提交；spec 措辞修正随 change 一起回退。实施在用户明确说"执行"后进行，本 change 产物冻结期间不改代码。

## Open Questions

无。所有影响 spec、方案或任务拆分的决策均已在上面确定；试算标识的具体中文措辞允许在实现时做等价调整，不改变行为契约。
