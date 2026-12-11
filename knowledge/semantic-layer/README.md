# 语义中台、血缘与 Apache Ossie

一份从零开始的说明。读完你应该能回答四个问题：

1. 语义层/语义中台到底在解决什么问题，不在解决什么问题
2. 血缘为什么必须单独建，它和语义层是什么关系
3. Apache Ossie 是什么，为什么它既重要又还不能直接用
4. 我们的 `metric-catalog` + `metric-lineage-graph` 落在这一盘的哪个位置

---

## 一、一页速览

| 概念 | 一句话定义 | 本质 | 类比 |
|---|---|---|---|
| **语义层（semantic layer）** | 在物理表和 BI/AI 之间插入的一层「业务口径定义 + 查询改写」 | 引擎 / 服务 | 数据库的视图层，但懂业务 |
| **语义中台** | 组织级语义层的产品化形态，含建模、治理、消费、运维 | 平台 | 语义层 + 指标市场 + 权限 + 血缘 |
| **血缘（lineage）** | 数据/指标之间的引用依赖关系图 | 有向无环图（DAG） | 代码的调用图 |
| **Apache Ossie** | 语义定义的**厂商中立交换格式**（YAML/JSON） | **规范**，无引擎 | Parquet / Iceberg 之于存储 |

最容易混的一句：**语义层负责「怎么算」，血缘负责「谁影响了谁」，Ossie 负责「怎么搬」。** 三件事互不替代。

---

## 二、从一笔账说起

抄表本上的一行：

```
2026-10-12 | 上海园区 | 1#配变 | 动力用电 | 12800 kWh
```

- `12800 kWh` 是**度量**（measure）：一件已发生的事里，能相加的原始数字
- 前面四个词是**维度**（dimension）：描述这个数字「什么时候、在哪、属于谁」
- 整行是**事实**（fact）：不可再拆的一次业务发生

老板问「10 月卖了多少电」时，账本里没有这个数。你要：挑出 10 月的行（维度筛选）→ 把 kWh 加起来（聚合）。**这个「筛哪些 + 怎么算」的规则，就是指标准（metric）。**

指标不是数字，是一句关于「怎么算数字」的话。它有三个伴随物，是度量永远没有的：**版本、责任人、上下线状态**。所以：

> `sourceField` 指的是度量，`expr` 写的是指标。

指标的三级是**复用层级**，不是三种东西：

```
度量 daily_forward_kwh
  │ SUM()
  ▼
原子指标  日售电量 = SUM(度量)          ← 口径的最小载体，只写一次
  │ + 时间/维度限定，引用 [原子]
  ▼
派生指标  累计售电量 = SUM([日售电量]) OVER(区间)
  │ 引用多个指标做算术
  ▼
复合指标  台区线损率 = ([供电量] - [售电量]) / [供电量]
```

派生不重写 `SUM`，复合不重新取数，全部靠**引用**。引用就是边，边连起来就是血缘。

---

## 三、语义层：把「怎么算」从人脑里搬到机器里

### 3.1 它治的三个病

| 病 | 症状 | 语义层的解法 |
|---|---|---|
| **口径漂移（metric drift）** | 同一指标在 CRM、数仓、BI 里各算一遍，三个数 | 定义只存一份，所有消费方引用同一定义 |
| **N×N 集成债** | N 个工具两两对接，N² 个适配器 | 定义抽成中立格式，N 个工具各接一次 |
| **AI 幻觉** | LLM 猜「营收」怎么算，编出个 SQL | 让模型**选**指标，让确定性编译器**写** SQL |

第三个是 2025 之后语义层重新变热的主因。行业共识已经明确：**指标不能是概率性的**。语义层的作用不是「给 AI 一些背景知识」，而是「约束 AI 的动作空间」——它只能从已定义的指标里挑，不能自由发挥。

### 3.2 九域能力

市面上的产品（dbt Semantic Layer、Cube、AtScale、Looker、Snowflake Semantic Views、Databricks Metric Views、Quick BI、DataLeap）功能收敛成九域：

| # | 域 | 内容 | 谁做得最好 |
|---|---|---|---|
| 1 | **语义建模** | 事实/维度/层级/角色维度/SCD、星型雪花 | LookML、Cube |
| 2 | **指标定义与治理** | 三层指标、版本、审批、口径唯一硬校验、词根 | Quick BI、DataLeap、dbt |
| 3 | **查询与性能** | 预聚合、缓存、查询改写、多方言 SQL 生成 | Cube（CubeStore）、AtScale |
| 4 | **权限治理** | 行级（RLS）、列级（CLS）、脱敏 | Cube、Snowflake |
| 5 | **消费入口** | BI、API/JDBC/ODBC、Excel、MCP | dbt、Cube |
| 6 | **协作运营** | 指标市场、使用统计、消费渠道登记、废弃流程 | DataLeap、AtScale |
| 7 | **质量与可观测** | 指标监控、漂移检测、健康度、血缘 | DataHub、Collibra |
| 8 | **AI 集成** | NL2SQL、语义检索、agentic BI、MCP Server | Cube、dbt、Quick BI |
| 9 | **开发运维** | Git 集成、CI/CD、指标单测、环境隔离 | dbt（最强） |

**关键判断：九域里真正决定成败的是 1、2、7，不是 3、8。** 预聚合和 NL2SQL 都是性能/体验层，模型建错了，做得再快也是错得更快。

### 3.3 三层不可互替

这是 2026 年最重要的认知，很多方案讲不清区别：

| 层 | 负责 | 代表 | 换掉它会发生什么 |
|---|---|---|---|
| **定义可携带** | 跨工具搬运语义 | Apache Ossie | 定义锁死在某个工具里 |
| **执行可治理** | 把定义变成 SQL，带权限、缓存 | dbt SL / Cube / AtScale | 定义对了，但没人能安全高效地查 |
| **含义可解释** | 本体、业务概念、AI 上下文 | 本体层、`ai_context` | 机器知道怎么算，不知道为什么算 |

**Ossie 属于第一层，只做搬运。** 指望它替代 Cube 或 dbt SL 是常见误解。

---

## 四、血缘：把藏在字符串里的关系挖出来

### 4.1 为什么语义层不够，还要血缘

语义层是一份**静态定义集**。它告诉你「有哪些指标、每个怎么算」，但答不了这四个问题：

- 改 `日售电量` 的口径，**谁**跟着变？
- `台区线损率` 追到根上是哪张表哪个字段？
- 有没有两个指标在**重复定义**同一件事？
- 上游表挂了，**哪些看板会黑**？

答案藏在 `expr` 字符串里。8 个指标你可以人眼读，600 个读不过来；而且 `[MTR_ENERGY_DAILY]` 这种引用能 grep，`售电量` 这种中文口语 grep 不到——**这是必须显式建边、而不是靠搜文本的根本原因**。

### 4.2 三个粒度

| 粒度 | 边是什么 | 用途 | 实现难度 |
|---|---|---|---|
| **表级** | 表 → 表（ETL 依赖、JOIN 关系） | 调度依赖、故障影响面 | 低（解析调度配置） |
| **字段级** | 列 → 列（`a.x` → `b.y`） | 精确定位、改字段看影响 | 中（需 SQL 解析器） |
| **指标级** | 指标 → 指标（引用关系） | 口径变更影响分析 | 低（但要显式声明） |

我们做的是**指标级 + 事实表节点**，字段级留到下一期。

### 4.3 为什么必须 DAG，不能成环

`A` 引用 `B`，`B` 引用 `A`——这在 SQL 里不可能算出结果，在血缘图里会直接让遍历死循环。所以：

1. 建边前校验：新增引用时跑一次可达性检查，有环直接拒绝
2. 遍历时兜底：BFS 带 `visited` 集合，即使数据脏了也不会挂

两个方向各有用处，同一张图，遍历方向不同：

```
        正向（我依赖谁）= 溯源
  原子 ──► 派生 ──► 复合
  ◄──      ◄──      ◄──
        反向（谁依赖我）= 影响面
```

### 4.4 血缘与语义层的真实关系

| 维度 | 语义层 | 血缘 |
|---|---|---|
| 数据形态 | 定义集合（树状/扁平） | 引用关系（图） |
| 变更频率 | 低（口径审批后才改） | 随定义同步变 |
| 消费场景 | 查询、AI 问数 | 变更评审、故障定位、治理 |
| 能不能自动生成 | 靠人写 | **能**——从定义里的引用推导 |

最后一行是关键：**血缘不该手工维护，它是语义定义的副产品**。定义里写了 `refMetrics: ['MTR_ENERGY_TOTAL']`，边就存在了。手工画血缘图的项目，三个月后必然和图对不上。

### 4.5 血缘的四个用法

1. **变更影响分析**：改口径前先看下游有多少指标受影响，决定要不要走审批
2. **来源追溯**：从末端指标一路追到源表字段，回答「这个数可信吗」
3. **重复口径检测**：两个原子指标指向同一个 `sourceField` + 同一个聚合 → 疑似重复
4. **故障定位**：上游表延迟/污染，反查受影响的指标清单

---

## 五、Apache Ossie：语义定义的 USB-C

### 5.1 一句话定位

> **Apache Ossie 是一个厂商中立的语义模型交换规范（YAML/JSON）。它不是产品、不是引擎、不是运行时。**

原名 **Open Semantic Interchange（OSI）**，2025-09 由 Snowflake 牵头，联合 Salesforce、dbt Labs、RelationalAI、BlackRock 发起，17 家创始伙伴。2026-06 被 Apache 基金会接纳为孵化项目，2026-07-10 正式公布新名字 **Apache Ossie (Incubating)**——改名原因很实际：OSI 这个缩写和 Open Source Initiative 撞了。

吉祥物是只袋鼠，兜里装着语义元数据在数据栈里跳。

### 5.2 它解决什么

| 解决 | 说明 |
|---|---|
| 同一概念在各系统定义不一致 | 一份 YAML 分发到所有工具 |
| N×N 点对点适配 | 变成 N×1：每个工具只需接 Ossie |
| AI 缺乏可信的业务上下文 | `ai_context` 显式携带同义词、指令、示例 |
| 业务逻辑锁死在某个平台 | 定义可携带，换工具不重写 |

### 5.3 它明确不解决什么（**这一段最重要**）

这是所有误解的来源。官方和第三方资料高度一致：

| 不做 | 后果 |
|---|---|
| **不裁决口径争议** | 组织内部对「营收」有分歧，写进 YAML 不会解决，只会把分歧固化并分发出去 |
| **不存数据、不连库** | 只携带 `source: db.schema.table` 这种位置引用 |
| **不执行查询** | 没有查询接口、不能过滤、不能强制行级安全 |
| **不做权限治理** | 身份、访问控制、租户规则全留在各工具侧 |
| **不做推理** | `ontology/` 只声明概念（EntityType/relationship/多重性），不含推理机 |
| **不做血缘** | 规范里没有 lineage 概念，引用关系要靠使用方自己推导 |

用官方自己的类比：**Parquet 定义列式字节布局但不开查询；Iceberg 定义表元数据但不替代 Spark/Trino；Ossie 定义语义但不生成方言 SQL、不提供指标 API。**

⚠️ 特别记住第一条：**Ossie 里没有 `owner` 字段**。谁拥有每个定义、谁批准变更，规范不管。写在 Ossie 里 ≠ 口径被裁决了。

### 5.4 结构：五类对象 + 一个上下文

```
Semantic Model（顶层容器）
├── Datasets[]          逻辑表（事实表/维度表）
│   ├── source          物理位置（db.schema.table 或一段 SELECT）
│   ├── primary_key     支持复合键 [order_id, line_number]
│   ├── fields[]        行级属性
│   │   ├── expression  多方言表达式
│   │   ├── datatype    String/Integer/Decimal/Float/Boolean/Date/Time/DateTime/DateTimeTz/Opaque
│   │   └── dimension.is_time   时间角色标记（与 datatype 相互独立）
│   └── ai_context
├── Relationships[]     外键等值连接
│   ├── from / from_columns
│   └── to / to_columns
├── Metrics[]           聚合/派生计算
│   ├── expression      多方言
│   └── ai_context
├── ai_context          可挂 5 个层级：model / dataset / field / relationship / metric
└── nonportable_extensions  厂商私有扩展（不参与可移植性）
```

**`ai_context` 是 Ossie 最有前瞻性的设计**，三个推荐键：

| 键 | 类型 | 用途 |
|---|---|---|
| `instructions` | string | 告诉 AI 怎么使用这个实体 |
| `synonyms` | string[] | 别名、行业黑话、缩写（"CLV" / "LTV"） |
| `examples` | string[] | 示例自然语言问题 |

可以写成简写字符串 `ai_context: "orders, purchases, sales transactions"`，也可以写成结构化对象。

### 5.5 YAML 长什么样

当前 main 分支（`0.3.0.dev0`，扁平根）：

```yaml
version: "0.3.0.dev0"
name: sales_analytics
description: Sales and customer analytics
ai_context:
  instructions: "Use for sales analysis"

datasets:
  - name: orders
    source: sales.public.orders
    primary_key: [order_id]
    ai_context:
      synonyms: ["sales transactions", "purchase records"]
    fields:
      - name: order_date
        expression:
          sql: o_date
        dimension:
          is_time: true
        ai_context:
          synonyms: ["date", "calendar date"]
      - name: amount
        expression:
          sql: amount
        datatype: Decimal

relationships:
  - name: orders_to_customers
    from: orders
    to: customers
    from_columns: [customer_id]
    to_columns: [id]
    ai_context:
      synonyms: ["who bought"]

metrics:
  - name: order_revenue
    expression:
      sql: SUM(source.amount)
    datatype: Decimal
    ai_context:
      synonyms: ["revenue", "total sales"]
      examples:
        - "Show total revenue last month"

nonportable_extensions:
  - vendor_name: SNOWFLAKE
    data: { ... }
```

唯一正式发布版（`0.1.1`）形状不同——根级是 `semantic_model` 数组，表达式走 `dialects[]`：

```yaml
version: "0.1.1"
semantic_model:
  - name: sales
    datasets:
      - name: orders
        source: analytics.public.orders
        fields:
          - name: order_id
            expression:
              dialects:
                - dialect: ANSI_SQL
                  expression: order_id
    metrics:
      - name: order_count
        expression:
          dialects:
            - dialect: ANSI_SQL
              expression: COUNT(orders.order_id)
```

**两个形状并存，是今天最大的实操陷阱**——见 5.7。

### 5.6 与主流产品的关系：hub-and-spoke

Ossie 是**中心格式（hub）**，其余产品是**辐条（spoke）**，各写一个转换器接上来，避免 N×N 点对点适配。

| 维度 | Apache Ossie | dbt Semantic Layer | Cube | Snowflake Semantic Views | Databricks Metric Views |
|---|---|---|---|---|---|
| 本质 | **规范**（文件格式） | 引擎 + 托管 API | 无头语义层产品 | 仓库内原生对象 | UC 原生对象 |
| 治理 | ASF 孵化，Apache 2.0 | dbt Labs，MetricFlow Apache 2.0，托管商业 | 核心 Apache 2.0，云版商业 | 专有 | 专有 |
| 主要对象 | datasets/fields/relationships/metrics | semantic models/entities/dimensions/metrics | cubes/views/measures/joins/pre-aggregations | facts/dimensions/metrics+joins | source/fields/measures/filters |
| **是否执行查询** | **否** | 是 | 是（+缓存） | 是（Cortex Analyst） | 是 |
| 与 Ossie 互操作 | — | 官方双向转换器 | 官方无损双向转换器 | `SYSTEM$CREATE_SEMANTIC_VIEW_FROM_OSSIE_YAML` | 工作组参与，无原生桥接 |
| 成熟度 | **草案** | 生产可用 | 生产可用 | 生产可用 | 生产可用 |

**Ossie vs dbt**：MetricFlow 是引擎兼参考实现，Ossie 是交换契约。dbt 1.12 的原生路径读 `osi/` 下 0.1.0/0.1.1 JSON，**不读 0.3.0.dev0**。
**Ossie vs Cube**：两者都用 YAML 纯属巧合。Cube 的核心价值在执行与缓存（CubeStore 预聚合、低于 50ms），Ossie 完全不涉及。
**Ossie vs Snowflake**：往返保真度实测过——等值连接、主键、字段分类、`ai_context` 都保留；**非等值连接（ASOF/RANGE）被丢弃**，存储数据类型不保留，多方言只返回已解析的 SNOWFLAKE 方言。

### 5.7 当前状态与踩坑清单

| 项 | 状态（2026-12） |
|---|---|
| 唯一正式发布 | **0.1.1（2025-12-11）** |
| main 分支 | **0.3.0.dev0**，规范自称「不可用于生产」 |
| 0.2.0 | **不会发布**，直接跳 0.3 |
| Apache 正式 release | **无**（无 PGP 密钥、无分发区） |
| 参与方 | 50+（2026-07 口径），后续来源称 70~83 家，差异来自统计时间 |
| 转换器 | 约 33 个（dbt/Snowflake/Databricks/PowerBI/Cube/Looker/Sigma/Omni…） |

**版本碎片化（实战第一大坑）——四个目标吃四种形状：**

| 目标 | 只接受 |
|---|---|
| Snowflake 原生 SQL | `0.1.1`，根级 `semantic_model` |
| dbt Core 1.12 | `0.1.0` / `0.1.1`，根级 `semantic_model` |
| Microsoft Fabric Semantic Views | `0.2.0.dev0` |
| Apache CLI 转换器 | `0.3.0.dev0`，扁平根 |

**一份文件不可能同时喂饱所有工具。**

`0.3.0.dev0` 的破坏性变更（相对 0.1.1）：

1. `custom_extensions` → `nonportable_extensions`，`data` 改为对象
2. 文档根扁平化，删掉 `semantic_model` 数组
3. 引入 `OSSIE_SQL_2026` 数值语义（`ROUND` 半离零、`/` 真除法 `5/2=2.5`）
4. 指标/键/关系列名解析到 dataset 字段而非源列
5. 键中同一字段不得重复（大小写不敏感，`[email, EMAIL]` 算重复）

**转换后必查两件事**（否则会静默错）：

1. 数一遍进出的指标数量——丢的容易发现
2. 对每个累计/过滤/时间偏移类指标与源引擎逐周对账——**算错的不会报错**

实测：MetricFlow → Ossie 转换，16 个指标样本只有 9 个完整通过，**过滤、累计窗口、时间偏移类损失最严重**。

### 5.8 今天能怎么用

| 能用 | 不能用 |
|---|---|
| 把 Ossie 当 GitOps 里的**中立契约层**：手写/导出 YAML → CI 里跑 validator → 分发到下游 | 指望它替代现有语义层做查询 |
| 用 `ai_context` 承载同义词，服务 AI 问数 | 指望它裁决口径、管权限 |
| 用官方转换器做「定义搬运」 | 当成生产级、跨版本无损的通道 |

一句话：**保留原有语义层做执行，Ossie 只做定义搬运。**

---

## 六、三者的位置关系

```
┌─────────────────────────────────────────────────────┐
│  消费入口：BI 看板 / AI Agent / API / Excel          │
└──────────────────────┬──────────────────────────────┘
                       │ 问「本月售电量」
┌──────────────────────▼──────────────────────────────┐
│  语义层（执行可治理）                                 │
│  口径 → SQL、权限、缓存、预聚合                       │
│  dbt SL / Cube / AtScale / Snowflake SV              │
└──────────────────────┬──────────────────────────────┘
                       │ 引用定义
┌──────────────────────▼──────────────────────────────┐
│  指标定义 + 血缘（同一份数据的两个投影）              │
│  节点：指标 / 维度 / 事实表 / 主题域                  │
│  边  ：引用（depends）、来源（fact-metric）           │
│  产物：三视图（血缘 / 语义模型 / 主题域全景）          │
└──────────────────────┬──────────────────────────────┘
                       │ 导出 / 导入
┌──────────────────────▼──────────────────────────────┐
│  Apache Ossie（定义可携带）                           │
│  只表达「定义是什么」，不执行、不裁决、不存数据        │
└──────────────────────┬──────────────────────────────┘
                       │ 转换器
        ┌──────────────┴──────────────┐
     其他工具的语义模型            其他厂商的语义层
```

注意箭头方向：**Ossie 在定义层，不在执行链上。** 它不参与「查一个数」的过程，只在「把定义搬到别处」时出现。

---

## 七、对照我们的实现

### 7.1 九域覆盖

| 域 | 现状 | 说明 |
|---|---|---|
| 1 语义建模 | 🟡 部分 | 有维度字典 + `hierarchy` 层级路径，无角色维度/SCD/关系定义 |
| 2 指标定义治理 | 🟡 部分 | 三层指标 + version/owner/status + `synonyms`，**无口径唯一性硬校验、无词根** |
| 3 查询与性能 | ❌ 无 | 演示页无真实查询压力，不做 |
| 4 权限治理 | ❌ 无 | 单人系统，无场景 |
| 5 消费入口 | ❌ 无 | 需要后端才能真接 |
| 6 协作运营 | 🟡 雏形 | 主题域全景视图 |
| 7 质量与血缘 | 🟢 血缘已做 | 指标级血缘三视图；健康度评分可做未做 |
| 8 AI 集成 | ❌ 无 | `synonyms` 是 `ai_context` 的最小子集，方向对 |
| 9 开发运维 | 🟢 已有 | `check:nav` / `check:components` / pre-commit 四项 |

### 7.2 字段映射到 Ossie

| Ossie 对象 | 我们的对应物 | 差距 |
|---|---|---|
| `Semantic Model` | 整份 `mockMetricDetails` | 无顶层容器概念 |
| `Datasets` | `sourceTable`（8 张 dwd/dws 表） | 只存表名，无 `source` 物理路径、无 `primary_key` |
| `Fields` | `sourceField` | 只有单字段，无类型、无 `is_time` 标记 |
| `Relationships` | **无** | 最大缺口——我们没表达「表之间怎么 JOIN」 |
| `Metrics` | `MetricDetail.expr` + `refMetrics` | `expr` 是展示文本不是多方言 AST |
| `ai_context.synonyms` | `MetricDetail.synonyms` | 已对齐，但只在 metric 层，没下沉到 field |
| `ai_context.examples` | **无** | 容易补 |
| 血缘（Ossie 不定义） | `refMetrics` → `depends` 边 | **我们比 Ossie 多做的部分** |

### 7.3 三个判断

1. **血缘是我们相对标准格式的增量，不是存量。** Ossie 不表达 lineage，`refMetrics` 这种显式引用声明是使用方自己的事。所以血缘图这块没有「照标准改」的压力，反而是可以对外输出的能力。
2. **最大缺口是 `Relationships`。** 有了表间关系，语义模型视图才能从「一个事实表 + 一跳邻域」升级成真正的星型模型；也能支撑 Ossie 导出。这比加更多指标更有价值。
3. **别急着做 Ossie 导出。** 版本碎片化严重（四个目标四种形状），做出来只能对着一个目标。等 0.3.0 正式发布再说。当前值得做的是把 `synonyms` / `examples` 这类 `ai_context` 子集补齐，格式对齐但先不产出文件。

---

## 八、术语表

| 术语 | 含义 |
|---|---|
| 度量（measure） | 事实里能聚合的原始数字，如 `daily_forward_kwh` |
| 维度（dimension） | 描述度量的角度：时间、地域、分类 |
| 事实（fact） | 一次不可再拆的业务发生 |
| 原子指标 | 度量 + 聚合规则，口径的最小载体 |
| 派生指标 | 引用原子指标 + 时间/维度限定 |
| 复合指标 | 引用多个指标做算术 |
| 语义层 | 业务口径定义 + 查询改写的执行层 |
| 语义中台 | 组织级语义层的产品化形态 |
| 血缘 | 数据/指标间的引用依赖 DAG |
| 传递闭包 | 沿边一直走到头的全部可达节点集合 |
| 影响分析 | 反向遍历血缘，看改动波及谁 |
| RLS / CLS | 行级 / 列级权限 |
| 预聚合 | 提前算好并缓存，换查询速度 |
| 本体（ontology） | 业务概念及其关系的声明式描述 |
| `ai_context` | Ossie 里挂在五层上的 AI 上下文（instructions/synonyms/examples） |

---

## 九、参考资料

- Apache Ossie 官网与改名公告：`https://ossie.incubator.apache.org/`、`/updates/ossie-enters-apache-incubator`
- Apache 孵化状态页：`https://incubator.apache.org/projects/ossie.html`
- Core Metadata Specification（0.3.0.dev0）：`https://github.com/apache/ossie` 下 `core-spec/spec.md`
- DataHub 对比文档（Ossie vs MetricFlow / LookML / Cube）：`https://docs.datahub.com/docs/standards/apache-ossie-vs-metricflow-lookml-cube`
- 本项目实现：`collect/src/pages/data-platform/metric-catalog/`（定义层）、`collect/src/pages/data-platform/metric-lineage-graph/`（血缘层）
- 本次变更规划：`openspec/changes/metric-lineage-graph/`
