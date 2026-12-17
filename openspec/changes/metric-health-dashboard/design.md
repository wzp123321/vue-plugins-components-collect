# Design

## Context

见 `proposal.md` 的 Why。现状约束：

- 指标数据源 `metric-catalog/metric.api.ts` 已有 18 条 mock(`fetchMetrics`/`fetchMetricDetail`)，字段含 `code`、`domain`、`kind`、`status`、`owner`、`version`、`updateTime`、`definition`、`expr`、`sourceField`、`refMetrics`、`sampleValue`；`updateTime` 全部落在 2026-09-28 ~ 2026-10-25。
- 血缘关系 `metric-lineage-graph/lineage.api.ts` 已有 `fetchLineageGraph()`（节点 6 类、边 4 类，`depends` 为引用边）。
- 页面组织惯例：`src/pages/data-platform/<page>/` + 根 `api.ts`/`hooks/`/`components/`；路由 `src/router/modules/data-platform.ts`；导航 `src/views/layout/aside-box/constant.ts` 的 data-platform 分组「指标与口径」section；能力画像 `src/config/capability-profiles.ts`。
- 一期定下的诚实标注口径（`MetricCalcPanel.vue` 的 el-alert「演示数值由 mock 生成，口径表达式未执行」）在健康看板延续。
- 图表封装：`hooks/useChartContainer` + `config/echarts/theme` 的 `chartToken`（`TwinTrendChart.vue` 是现成范例）；迷你走势参考 `report-showcase/components/SparkLine.vue` 的纯 SVG 思路。
- 校验命令（在 `collect/` 下）：`pnpm ts-check`、`pnpm check:nav`、`pnpm check:components`、手动 eslint / stylelint。仓库硬约定：函数一律箭头函数，禁止 eslint-disable。

## Goals / Non-Goals

**Goals:**

- 单页 `/data-platform-metric-health`：KPI 总览、主题域分布、健康明细表（含主题域筛选）、选中指标详情（趋势图 + 检查项）。
- 健康度 100% 由既有 mock 数据**派生**，同数据同结果、刷新不跳动。
- 路由 + 导航 + 能力画像三处登记，能被能力地图检索。

**Non-Goals:**

- 不改 `metric.api.ts` / `lineage.api.ts` 的数据与类型（只做只读消费方）。
- 不接后端、不做真实监控、不做漂移算法（趋势为确定性生成的演示数据）。
- 不动 `metric-catalog` / `metric-lineage-graph` 页面行为。
- 不修复能力地图字面匹配；不做字段级血缘。

## Decisions

### 1. 派生式健康度，不另起一份 mock

`health.api.ts` 通过既有公开函数 `fetchMetrics()` 与 `fetchLineageGraph()` 取数后派生，不复制一份指标数组。

- 理由：同一指标在 catalog / lineage / health 三页必须一致；另起 mock 必然漂移。
- 备选：新建独立 health mock 数组——否决（双份数据、跨页不一致）。

### 2. 新鲜度用固定演示锚点，不用 `Date.now()`

`metric.api.ts` 的 `updateTime` 是 2026-09~10 的静态值。若对比当前时间，看板会随真实日期整体变差且不再可复现。

- 决策：在 `health.api.ts` 定义 `HEALTH_AS_OF = '2026-10-31'`（演示基准日），新鲜度 = `HEALTH_AS_OF - updateTime` 天数；`<= 14` pass，`15~21` warn，`> 21` fail。新于基准日的更新时间为负天数，按 pass 处理。
- 备选：用 `Date.now()`（不可复现）、或改 mock 的 `updateTime`（越界改已有数据）——均否决。

### 3. 漂移与健康分按 `code` 哈希确定性生成

- 与 `metric.api.ts` 的 `hashString` 同思路：在 `health.api.ts` 内实现本地 `hashOf(code)`（不导出内部私有函数，也不改 `metric.api.ts` 导出面）。
- 健康分 0–100：基线 100，每个 `fail` 扣分（如 -22），每个 `warn` 扣分（如 -10），按哈希叠加 ±4 的演示抖动，再 clamp 到 [0, 100]。
- 等级判定：存在 `fail` → `critical`；无 `fail` 有 `warn` → `warning`；全 `pass` → `healthy`。
- 趋势 `trend: number[]`（近 12 点）也由 `code` 哈希 + 当前分数生成，刷新不变。
- 理由：演示可复现；检查项本身是真实字段推导，分数只是聚合层。

### 4. 四类检查项口径

| 检查项 | 数据来源 | 判定 |
|---|---|---|
| 新鲜度 `freshness` | `updateTime` 对比 `HEALTH_AS_OF` | 见决策 2 |
| 口径完整 `definition` | `definition` / `expr` / `sourceField` 任一缺失 | 缺失 → fail；齐全 → pass |
| 血缘完整 `lineage` | 用血缘图 `edges` 中指向该指标的 `depends` 边 | 有引用（被派生指标引用）或为原子指标可追溯 → pass；`refMetrics` 非空但图里找不到对应边（断链）→ fail；派生/复合指标无任何依赖边 → warn |
| 漂移 `drift` | `code` 哈希决定的演示偏移幅度 | 超过阈值 → warn；否则 pass |

> 原子指标无 `refMetrics` 是正常的（不判 fail），避免把原子指标全部打成异常。落地时以「有 `refMetrics` 引用却无对应 depends 边」判断链。

### 5. 组件拆分与文件结构

```
collect/src/pages/data-platform/metric-health/
  metric-health.vue            # 页面骨架：标题 + 披露 el-alert + 筛选 + 概览 + 表格 + 详情
  health.api.ts                # 类型 + 派生逻辑（fetchMetricHealthList）
  hooks/useMetricHealth.ts     # 加载、筛选、选中、汇总 computed
  components/
    HealthSummaryCards.vue     # 4 个 KPI 计数卡
    HealthDomainChart.vue      # 按主题域健康度分布（条形）
    HealthTable.vue            # 明细表（列 + 迷你走势 + 行点击）
    HealthDetailPanel.vue      # 选中指标：echarts 趋势图 + 检查项清单
    HealthSpark.vue            # 表格内迷你走势（纯 SVG，参考 SparkLine 思路，不跨页 import）
```

- 不跨页 import `report-showcase` 的 `SparkLine.vue`（页面私有组件）——本地实现小号 SVG 版本。
- 趋势图用 `useChartContainer` + `chartToken`，颜色随主题切换。
- 明细表用 el-table（自动导入），筛选用 el-select + 清空。

### 6. 诚实披露放在页面顶部可见区

- 标题旁常驻 el-alert（warning，`:closable="false"`）：「演示数据由 mock 生成，非真实监控」。
- 不出现「实时监控中 / 正常采集」等措辞，等级样式不用 success 语义的强调（用状态色区分即可）。

### 7. 路由 / 导航 / 画像三处登记格式

- 路由：`path: '/data-platform-metric-health'`，`meta.name: '指标健康看板'`，懒加载 `metric-health.vue`。
- 导航：`aside-box/constant.ts` data-platform 分组「指标与口径」section 追加 `{ path: '/data-platform-metric-health', label: '指标健康' }`。
- 画像：`capability-profiles.ts` 新增条目，`path` 逐字符等于路由；`needs` 用真实需求句（如「哪些指标数据最近异常」「指标多久没更新了」），`level: 'fits'`。

## Risks / Trade-offs

- [健康分与漂移是合成的] → 页面常驻披露 + 检查项从真实字段派生；不展示伪造的采集时间序列来源。
- [`HEALTH_AS_OF` 固定，未来 mock 数据变动后可能整体偏旧] → 常量集中在 `health.api.ts` 顶部并注释「演示基准日，改 mock 时间需同步调整」。
- [能力地图是字面匹配，画像需求句措辞会影响命中] → needs 使用与大类需求相近的自然句（测试时用画像句子原文验证）。
- [新增导航/路由若漏登会触发 check:nav 失败] → 按「路由 + 导航 + 画像」一次补齐，提交前跑 check:nav / check:components。

## Migration Plan

纯新增页面，无数据迁移。回滚 = 删除 `metric-health/` 目录并撤销路由/导航/画像三处新增行。
