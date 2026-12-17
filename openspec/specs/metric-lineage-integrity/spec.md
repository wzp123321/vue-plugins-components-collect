# metric-lineage-integrity Specification

## Purpose

Guarantee that the metric lineage graph stays trustworthy as a dependency structure and a discovery surface: edges must never introduce cycles, filtering must produce a coherent layout, depth control must not silently drop nodes, and the lineage page must be discoverable in the capability index.

## Requirements

### Requirement: 建边拒绝成环依赖

系统在把指标间依赖加入血缘图前 MUST 校验该边是否会与已有边构成有向环；会成环的边 MUST 被丢弃，且不得报错或污染图的节点集合。

#### Scenario: 新增边形成环

- **WHEN** 待加入的依赖边与图中已有边构成有向环（例如 A→B 已存在，再加入 B→A）
- **THEN** 该边被丢弃且不进入图数据，页面正常渲染，溯源与影响面结果基于无环图计算

#### Scenario: 自引用与悬空边同样被拒绝

- **WHEN** 待加入边的两端指向同一指标，或引用了不存在的指标
- **THEN** 该边被丢弃且不进入图数据

#### Scenario: 无环边正常加入

- **WHEN** 待加入的依赖边不形成环、非自引用、两端指标均存在
- **THEN** 该边正常加入图，溯源与影响面可沿该边遍历

### Requirement: 过滤后重新布局

系统在任何导致节点集合变化的过滤操作后 MUST 对过滤结果重新计算图布局坐标，MUST NOT 让节点沿用过滤前的坐标。

#### Scenario: 按主题域过滤节点

- **WHEN** 用户切换主题域过滤，图中节点集合发生变化
- **THEN** 过滤后的节点重新计算布局坐标并均匀排布，不出现稀疏错位或坐标聚集

#### Scenario: 过滤结果为空

- **WHEN** 过滤后没有匹配节点
- **THEN** 图区域显示空状态，且不抛坐标计算异常

### Requirement: 深度控制只调整高亮

深度控制 MUST 仅改变高亮与表格聚焦的范围，MUST NOT 从图中隐藏或淡化非链路节点；图的结构始终完整呈现。

#### Scenario: 调小深度阈值

- **WHEN** 用户把深度从较大值调小
- **THEN** 仅高亮范围收缩为更近的邻居，图中所有节点与边仍完整可见

#### Scenario: 调大深度阈值

- **WHEN** 用户把深度调大
- **THEN** 高亮范围扩大到更远链路，节点集合与布局不发生变化

### Requirement: 血缘页可被能力索引发现

血缘页 MUST 登记一条能力画像，需求描述使用真实业务语句，使能力倒排索引能以用户诉求命中该页面。

#### Scenario: 以业务诉求检索血缘能力

- **WHEN** 用户以「改一个口径后看影响哪些看板」这类诉求检索能力地图
- **THEN** 指标血缘图页面作为命中结果出现
