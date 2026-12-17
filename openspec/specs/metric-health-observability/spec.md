# metric-health-observability Specification

## Purpose

定义指标健康看板的行为契约：健康度如何从既有指标与血缘数据派生、看板如何呈现总览与明细、演示数据如何诚实披露，以及看板如何被导航与能力索引发现。

## Requirements

### Requirement: 健康度从既有数据派生

系统 MUST 为每个指标生成独立健康度评估（健康等级 healthy/warning/critical、0-100 健康分、检查项清单），并从既有 mock 指标与血缘数据派生：新鲜度取自 `updateTime`，口径完整取自 `definition`/`expr`/`sourceField`，血缘完整取自 `refMetrics` 引用关系，漂移与分数按 `code` 确定性计算。系统 MUST NOT 提供手工编辑健康度的入口。

#### Scenario: 同一数据多次加载结果一致

- **WHEN** 用户先后两次打开指标健康看板
- **THEN** 同一指标的健康等级、健康分与检查项结果完全相同

#### Scenario: 口径字段缺失判为异常

- **WHEN** 某指标的 `definition`、`expr` 或 `sourceField` 任一为空
- **THEN** 该指标的口径完整检查项判为 fail，且健康等级为 critical

### Requirement: 健康度与治理状态相互独立

健康度 MUST 与 `MetricStatus`（online / draft / offline）作为两个独立维度展示与计算；系统 MUST NOT 用治理状态代替健康度，也 MUST NOT 因治理状态为 offline 而隐藏其健康度。

#### Scenario: 已下线指标仍有健康度

- **WHEN** 某指标的治理状态为 offline
- **THEN** 该指标仍出现在健康看板中并展示自身健康等级，界面文案区分「治理状态」与「健康度」

### Requirement: 看板总览与主题域分布

看板 MUST 展示指标总数、健康、告警、异常四项计数，以及按主题域（`domain`）的健康度分布；健康、告警、异常三项计数之和 MUST 等于指标总数。

#### Scenario: 概览计数与总数一致

- **WHEN** 看板数据加载完成
- **THEN** 健康、告警、异常三项计数之和等于指标总数，且总览区同时显示按主题域的分布

### Requirement: 健康明细与主题域筛选

看板 MUST 以明细表列出每个指标的名称、主题域、健康等级、健康分、近期走势、责任人与最近更新时间，并支持按主题域筛选；选中指标后 MUST 展示该指标的趋势图与检查项明细。

#### Scenario: 按主题域筛选

- **WHEN** 用户选择一个主题域
- **THEN** 明细表只保留该主题域指标，总览计数与分布随筛选结果更新

#### Scenario: 选中指标查看详情

- **WHEN** 用户点击明细表中的某一行
- **THEN** 展示该指标的健康趋势图与逐项检查结果（新鲜度 / 口径完整 / 血缘完整 / 漂移）

### Requirement: 演示数据诚实披露

看板页面 MUST 在可见位置标注「演示数据由 mock 生成」；界面文案 MUST NOT 使用「实时监控中」等暗示数据来自真实监控的措辞或成功态视觉强调。

#### Scenario: 打开页面可见披露标识

- **WHEN** 用户打开指标健康看板
- **THEN** 页面可见「演示数据由 mock 生成」标识，且全页无暗示真实实时监控的措辞

### Requirement: 看板可被导航与能力索引发现

系统 MUST 注册路由 `/data-platform-metric-health` 并在侧边栏「数据中台 → 指标与口径」分组提供入口；`capability-profiles.ts` MUST 增加该页条目（`path` 与路由完全一致），使能力地图可用真实需求句检索命中。

#### Scenario: 侧边栏进入看板

- **WHEN** 用户点击侧边栏「指标健康」入口
- **THEN** 路由跳转到 `/data-platform-metric-health` 并渲染看板页面

#### Scenario: 能力地图检索命中

- **WHEN** 用户在能力地图输入画像中收录的需求句
- **THEN** 结果中出现指标健康看板卡片，链接指向 `/data-platform-metric-health`
