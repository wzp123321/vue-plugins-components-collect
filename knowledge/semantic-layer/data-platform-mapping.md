# 数据中台核心概念与系统落点对照

这份文档回答一个问题：**数据中台最重要的指标、事实、维度、语义、血缘，我们系统里到底有没有，各自落在哪。**

结论先行：**五个概念都有落点，其中"语义"是部分具备** —— 我们有语义定义，没有完整的语义中台执行引擎。血缘不是独立画出来的图，而是从语义定义里的引用关系推导出来的副产品。

概念通识的完整版见同目录 [`README.md`](./README.md)；本文只做"概念 → 本仓库代码"的对照与边界说明。

---

## 一、一页速览

| 概念 | 一句话定义 | 本质 | 系统落点 | 状态 |
|---|---|---|---|---|
| **指标** | 一句关于"怎么算数字"的话，不是数字本身 | 口径定义 | `metric-catalog` 页面 + `metric.api.ts` 的 `MetricDetail` | 完整 |
| **事实** | 不可再拆的一次业务发生 | 一行原始记录 | `MetricDetail.sourceTable` / `sourceField`；血缘图 `fact` 节点 | 完整 |
| **维度** | 描述数字"什么时候、在哪、属于谁"的角度 | 观察角度 | `METRIC_DIMENSIONS` 字典 + `dimensions[]`；血缘图 `dimension` 节点 | 完整 |
| **语义** | 业务口径定义 + 查询改写，夹在物理表和消费端之间 | 引擎 / 服务 | `definition` / `expr` / `description` 是定义部分；`knowledge/semantic-layer/` 是通识 | **部分** |
| **血缘** | 指标之间的引用依赖关系图 | 有向无环图（DAG） | `metric-lineage-graph` 页面 + `lineage.types.ts` / `lineage.api.ts` | 完整（指标级） |

最容易混的一句：**语义层负责"怎么算"，血缘负责"谁影响了谁"，Ossie 负责"怎么搬"。** 三件事互不替代。

---

## 二、指标：口径的最小载体

### 2.1 三级体系是复用层级，不是三种东西

```
度量 daily_forward_kwh
  │ SUM()
  ▼
原子指标  日售电量 = SUM(度量)            ← 口径的最小载体，只写一次
  │ + 时间/维度限定，引用 [原子]
  ▼
派生指标  累计售电量 = SUM([日售电量]) OVER(区间)
  │ 引用多个指标做算术
  ▼
复合指标  台区线损率 = ([供电量] - [售电量]) / [供电量]
```

派生不重写 `SUM`，复合不重新取数，全部靠**引用**。引用就是边，边连起来就是血缘 —— 这是理解血缘的起点。

### 2.2 代码落点

`collect/src/pages/data-platform/metric-catalog/metric.api.ts`：

| 类型 / 常量 | 作用 |
|---|---|
| `MetricKind = 'atomic' \| 'derived' \| 'compound'` | 三级指标分类 |
| `MetricStatus = 'online' \| 'draft' \| 'offline'` | 上线状态（指标特有的伴随物） |
| `MetricItem` | 列表轻量结构：`code`、`name`、`domain`、`unit`、`precision`、`owner`、`version`、`updateTime` |
| `MetricDetail extends MetricItem` | 补充口径：`definition`、`expr`、`synonyms`、`refMetrics`、`sourceTable`、`sourceField`、`dimensions`、`tags`、`description`、`sampleValue` |
| `metricKindLabel` / `metricStatusLabel` | 中文文案，多处复用避免漂移 |
| `fetchMetrics` / `fetchMetricDetail` / `queryMetric` | 数据访问函数，当前走 mock，接后端只换函数体 |

指标不是数字，是一句关于"怎么算数字"的话。它有三个度量永远没有的伴随物：**版本、责任人、上下线状态**。所以 `sourceField` 指的是度量，`expr` 写的是指标。

现有 mock 指标含三个分类，例如：日售电量（`MTR_ENERGY_DAILY`，原子）、累计售电量（`MTR_ENERGY_TOTAL`，派生）、台区线损率（`MTR_LINE_LOSS_RATE`，复合）、平均负荷（`MTR_AVG_LOAD`，复合）、供电量（`MTR_SUPPLY_ENERGY`）。

---

## 三、事实与维度

### 3.1 从一笔账说起

抄表本上的一行：

```
2026-10-12 | 上海园区 | 1#配变 | 动力用电 | 12800 kWh
```

- `12800 kWh` 是**度量**（measure）：一件已发生的事里，能相加的原始数字
- 前面四个词是**维度**（dimension）：描述这个数字"什么时候、在哪、属于谁"
- 整行是**事实**（fact）：不可再拆的一次业务发生

老板问"10 月卖了多少电"时，账本里没有这个数。要挑出 10 月的行（维度筛选）→ 把 kWh 加起来（聚合）。这个"筛哪些 + 怎么算"的规则，就是指标准（metric）。

### 3.2 代码落点

| 概念 | 落点 | 说明 |
|---|---|---|
| 事实 | `MetricDetail.sourceTable` / `sourceField` | 如 `dwd_meter_read_d.daily_forward_kwh`；血缘图里生成 `fact` 节点 |
| 维度字典 | `METRIC_DIMENSIONS` | 6 个维度：`date` / `region` / `transformer` / `energyType` / `customerType` / `voltage`，带 `hierarchy` 层级路径（如 园区→台区→表计） |
| 维度使用 | `MetricDetail.dimensions[]` | 每个指标声明自己可用哪些维度 |
| 维度取值 | `DIMENSION_MEMBERS` | mock 试算按此生成结果行 |
| 时间角色 | `hierarchy` 首层 | 时间维度标记与 datatype 相互独立（Ossie 规范同样如此） |

**注意区分**：维度字典是定义，指标的 `dimensions[]` 是使用。血缘图里只建一份维度节点，由指标的 `dimensions[]` 连边过去；不做成共享超级节点展开到所有指标（会退化成毛球）。

---

## 四、语义：唯一打星号的一项

### 4.1 语义层解决什么

语义层是在物理表和 BI/AI 之间插入的一层"业务口径定义 + 查询改写"。它治三个病：

| 病 | 症状 | 解法 |
|---|---|---|
| 口径漂移 | 同一指标在 CRM、数仓、BI 里各算一遍，三个数 | 定义只存一份，所有消费方引用同一定义 |
| N×N 集成债 | N 个工具两两对接，N² 个适配器 | 定义抽成中立格式，N 个工具各接一次 |
| AI 幻觉 | LLM 猜"营收"怎么算，编出个 SQL | 让模型**选**指标，让确定性编译器**写** SQL |

第三个是 2025 之后语义层重新变热的主因：指标不能是概率性的，语义层的作用是约束 AI 的动作空间，而不是"给 AI 一些背景知识"。

### 4.2 我们有什么、没有什么

| 九域能力 | 我们的状态 | 说明 |
|---|---|---|
| 语义建模 | **有（简化）** | 事实表 / 维度 / 层级 / 三级指标，星型关系的简化版 |
| 指标定义与治理 | **有** | 三层指标、版本、责任人、上下线、`synonyms`；缺审批流与口径唯一硬校验 |
| 查询与性能 | **无** | 无预聚合、缓存、查询改写、多方言 SQL 生成 |
| 权限治理 | **无** | 无行级（RLS）、列级（CLS）、脱敏 |
| 消费入口 | **有（展示层）** | `metric-catalog` 试算面板；无 API/JDBC/ODBC/MCP 供外部消费 |
| 协作运营 | **无** | 无指标市场统计、消费渠道登记、废弃流程 |
| 质量与可观测 | **部分** | 血缘有；无指标监控、漂移检测、健康度 |
| AI 集成 | **无** | `ai_context` 概念有文档，无 NL2SQL / 语义检索 / MCP Server |
| 开发运维 | **无** | 无 Git 集成、CI/CD、指标单测、环境隔离 |

**判断**：九域里真正决定成败的是 1（语义建模）、2（指标定义与治理）、7（质量与可观测），不是 3、8。我们的落点恰好在这三域，**方向是对的**；缺的是执行层和运营层，且当前是纯前端 mock 工程，没有后端。

### 4.3 三层不可互替

| 层 | 负责 | 代表 | 换掉它会发生什么 |
|---|---|---|---|
| 定义可携带 | 跨工具搬运语义 | Apache Ossie | 定义锁死在某个工具里 |
| 执行可治理 | 把定义变成 SQL，带权限、缓存 | dbt SL / Cube / AtScale | 定义对了，但没人能安全高效地查 |
| 含义可解释 | 本体、业务概念、AI 上下文 | 本体层、`ai_context` | 机器知道怎么算，不知道为什么算 |

---

## 五、血缘：把藏在字符串里的关系挖出来

### 5.1 为什么语义层不够，还要血缘

语义层是一份静态定义集，告诉你"有哪些指标、每个怎么算"，但答不了这四个问题：

1. 改 `日售电量` 的口径，**谁**跟着变？
2. `台区线损率` 追到根上是哪张表哪个字段？
3. 有没有两个指标在**重复定义**同一件事？
4. 上游表挂了，**哪些看板会黑**？

答案藏在 `expr` 字符串里。8 个指标可以人眼读，600 个读不过来；而且 `[MTR_ENERGY_DAILY]` 这种引用能 grep，`售电量` 这种中文口语 grep 不到 —— **这是必须显式建边、而不是靠搜文本的根本原因**。

### 5.2 三个粒度，我们做到哪

| 粒度 | 边是什么 | 用途 | 我们 |
|---|---|---|---|
| 表级 | 表 → 表（ETL 依赖、JOIN） | 调度依赖、故障影响面 | 含在 fact 节点里 |
| 字段级 | 列 → 列（`a.x` → `b.y`） | 精确定位、改字段看影响 | **下一期** |
| 指标级 | 指标 → 指标（引用关系） | 口径变更影响分析 | **本期主打** |

### 5.3 图模型：六类节点 + 四类边

`collect/src/pages/data-platform/metric-lineage-graph/lineage.types.ts`：

| 类型 | 取值 | 说明 |
|---|---|---|
| 节点 | `fact` / `dimension` / `atomic` / `derived` / `compound` / `domain` | 六类，指标节点类型与 `MetricKind` 保持一致 |
| 边 | `depends` | 指标引用，**参与传递闭包** |
| 边 | `fact-metric` | 来源事实表，参与上游补全与事实表下游起点 |
| 边 | `metric-dimension` | 可用维度，分类边，**不参与血缘追溯** |
| 边 | `domain-metric` | 所属主题域，分类边，**不参与血缘追溯** |

边统一存"引用方 → 被引用方"（派生指标 → 原子指标），不存双向冗余边，避免两份数据漂移。主题域边必须排除，否则传递闭包会把同域无关指标全部卷入。

### 5.4 显式引用，不解析表达式

`MetricDetail.refMetrics: string[]` 记录引用指标的 code。`m-2` 的 `SUM([MTR_ENERGY_DAILY])` 对应 `refMetrics: ['MTR_ENERGY_DAILY']`。

- `expr` 里的 `[CODE]` 形式可正则匹配，但复合指标用中文口语（"售电量""供电量"）无法可靠解析，**显式字段是唯一可靠来源**
- `expr` 本期不移除，仍用于详情展示，但**不参与建图**
- 血缘是语义定义的副产品，不该手工维护：写了 `refMetrics`，边就存在了。手工画血缘图的项目，三个月后必然和图对不上

### 5.5 必须 DAG，不能成环

`A` 引用 `B`、`B` 引用 `A` —— 这在 SQL 里算不出结果，在血缘图里会让遍历死循环。两道防线：

1. 建边前校验：新增引用时跑可达性检查，有环直接拒绝
2. 遍历时兜底：BFS 带 `visited` 集合，即使数据脏了也不会挂

同一张图，遍历方向不同，用途不同：

```
        正向（我依赖谁）= 溯源
  原子 ──► 派生 ──► 复合
  ◄──      ◄──      ◄──
        反向（谁依赖我）= 影响面
```

### 5.6 血缘的四个用法

1. **变更影响分析**：改口径前先看下游有多少指标受影响，决定要不要走审批
2. **来源追溯**：从末端指标一路追到源表字段，回答"这个数可信吗"
3. **重复口径检测**：两个原子指标指向同一个 `sourceField` + 同一个聚合 → 疑似重复
4. **故障定位**：上游表延迟/污染，反查受影响的指标清单

### 5.7 界面与交互

`metric-lineage-graph` 页面挂在 `data-platform` 路由模块下，三个视图共享同一份节点/边数据：

| 视图 | 内容 |
|---|---|
| 血缘视图 | dagre 分层（`rankdir: 'LR'`）+ AntV G6 渲染；图 / 表双切换，表格列出上下游节点、深度、口径 |
| 语义模型视图 | 限制为"一个事实表 + 其直接关联的维度与原子指标" |
| 主题域全景视图 | 按主题域分组，主题域不作为血缘边参与追溯 |

交互：中心聚焦 + 上下游按层展开、上下游深度控制、点节点高亮链路 + 复用 `MetricDetailPanel` 看口径、缩放/适应屏幕/缩略图、按主题域过滤。

视觉编码：**大小表示关联度**（归一化边数映射 0.8~1.5 倍），**形状表示类型**（事实表=直角矩形、维度=椭圆、原子=胶囊、派生=切角矩形、复合=六边形、主题域=菱形），颜色只做辅助。默认视口聚焦当前链路而非整图。

**本期只读**：不做图上编辑口径、时间窗口过滤、字段级血缘、导出。

### 5.8 代码索引

| 文件 | 职责 |
|---|---|
| `metric-lineage-graph.vue` | 页面入口，视图切换与状态 |
| `lineage.types.ts` | 节点/边类型、中文映射 |
| `lineage.api.ts` | `fetchLineageGraph()` + 纯函数转换层，预留接后端 TODO |
| `components/LineageGraphView.vue` | G6 血缘图 |
| `components/ImpactTableView.vue` | 影响分析表格 |
| `components/SemanticModelView.vue` | 语义模型视图 |
| `components/DomainOverviewView.vue` | 主题域全景视图 |

---

## 六、Apache Ossie：语义定义的 USB-C

一句话定位：**厂商中立的语义模型交换规范（YAML/JSON），不是产品、不是引擎、不是运行时。**

原名 Open Semantic Interchange（OSI），2025-09 由 Snowflake 牵头发起，2026-06 被 Apache 基金会接纳为孵化项目，2026-07-10 改名 Apache Ossie（Incubating）—— 因为 OSI 与 Open Source Initiative 撞名。

它明确**不做**的事，比它做什么更重要：

| 不做 | 后果 |
|---|---|
| 不裁决口径争议 | 写进 YAML 只会把分歧固化并分发出去 |
| 不存数据、不连库 | 只携带 `source: db.schema.table` 位置引用 |
| 不执行查询 | 没有查询接口、不能强制行级安全 |
| 不做权限治理 | 身份、访问控制、租户规则留在各工具侧 |
| 不做推理 | `ontology/` 只声明概念，不含推理机 |
| **不做血缘** | 规范里没有 lineage 概念，引用关系靠使用方自己推导 |

⚠️ 特别记住：**Ossie 里没有 `owner` 字段**。谁拥有定义、谁批准变更，规范不管。写在 Ossie 里 ≠ 口径被裁决了。

Ossie 最有前瞻性的设计是 `ai_context`，三个推荐键：`instructions`（告诉 AI 怎么用）、`synonyms`（别名/黑话/缩写）、`examples`（示例自然语言问题）。我们的 `MetricDetail.synonyms` 与此同源。

官方类比：**Parquet 定义列式字节布局但不开查询；Iceberg 定义表元数据但不替代 Spark/Trino；Ossie 定义语义但不生成方言 SQL、不提供指标 API。**

---

## 七、现状边界与下一步

**已经有的**：

- 指标三级分类、口径表达式、版本/责任人/上下线状态/同义词
- 事实表、维度字典与层级、指标与维度的关联
- 指标级血缘（显式 `refMetrics` 建边）+ 三级传递链 + 图/表双视图 + 三视图切换
- 完整的概念通识文档（`knowledge/semantic-layer/README.md`）

**明确没有的**：

- 后端：全部走 mock，`fetchXxx()` 只是预留了替换边界
- 语义执行层：查询改写、SQL 编译、缓存、预聚合
- 权限治理：RLS / CLS / 脱敏
- AI 集成：NL2SQL、语义检索、MCP Server
- 字段级血缘、血缘变更审批、指标监控与漂移检测
- 运营层：指标市场统计、消费渠道登记、废弃流程

**如果要补齐，优先级**：

1. 接后端，把 mock 换成真实数据源（依赖边界已留好）
2. 字段级血缘（当前只到指标级 + 事实表节点）
3. 权限治理与口径审批（治理的地基）
4. 语义执行层与 AI 集成（性能与体验层，地基没打好之前做这个 = 错得更快）

---

## 八、相关文件路径

| 路径 | 用途 |
|---|---|
| `knowledge/semantic-layer/README.md` | 语义中台、血缘与 Ossie 通识（一页速览、九域能力、三层不可互替） |
| `knowledge/semantic-layer/data-platform-mapping.md` | 本文：概念到系统落点的对照 |
| `openspec/changes/metric-lineage-graph/` | 血缘图谱的 proposal / design / spec / tasks |
| `collect/src/pages/data-platform/metric-catalog/metric.api.ts` | 指标与维度的数据模型、mock、访问函数 |
| `collect/src/pages/data-platform/metric-lineage-graph/` | 血缘图谱页面与组件 |
| `collect/src/router/modules/data-platform.ts` | 数据中台板块路由 |
