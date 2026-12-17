# Proposal

## Why

数据中台板块已有指标口径管理、指标血缘图谱、四套录入台、报表与孪生，九域能力中的「质量与可观测」却只有血缘一块——指标是否新鲜、是否漂移、口径是否完整、血缘是否断链，没有一个统一看板。知识库把「质量与可观测」列为决定成败的三域之一，且它是当前唯一「部分具备」的域。

## What Changes

- 新增页面「指标健康看板」：路由 `/data-platform-metric-health`，纯前端 mock，健康度从现有 mock 指标与血缘数据派生（新鲜度、口径完整、血缘完整、漂移与健康分）。
- 健康度（质量态）与 `MetricStatus`（治理态 online/draft/offline）保持独立，不混淆。
- 页面显式标注「演示数据由 mock 生成」，延续一期试算披露口径，不伪装真实监控。
- 同步补路由、导航项（数据中台 → 指标与口径分组）与能力画像条目，使看板可被能力地图检索命中。
- 不接后端；不改现有页面行为；不含能力地图检索字面匹配修复与字段级血缘。

## Capabilities

### New Capabilities

- `metric-health-observability`: 指标健康度看板——健康度派生规则（新鲜度、口径完整、血缘完整、漂移），总览与明细，主题域筛选，演示数据披露，能力索引登记。

### Modified Capabilities

> 无

## Impact

- 新增：`collect/src/pages/data-platform/metric-health/`（`metric-health.vue`、`health.api.ts`、`hooks/useMetricHealth.ts`、`components/*`）
- 修改：`collect/src/router/modules/data-platform.ts`（+1 路由）、`collect/src/views/layout/aside-box/constant.ts`（+1 导航项）、`collect/src/config/capability-profiles.ts`（+1 画像）
- 复用：`metric-catalog/metric.api.ts` 的指标 mock、`metric-lineage-graph/lineage.api.ts` 的血缘关系、`hooks/useChartContainer` + `config/echarts/theme` 的 echarts 封装、`SparkLine.vue` 迷你走势思路
- 无后端改动、无新依赖
