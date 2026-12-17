# Tasks

## 1. 数据层（health.api.ts）

- [ ] 1.1 在 `collect/src/pages/data-platform/metric-health/health.api.ts` 定义 `HealthLevel` / `HealthCheckStatus` / `HealthCheckKey` / `HealthCheck` / `MetricHealth` 类型与 `HEALTH_AS_OF = '2026-10-31'` 常量，并导出 `fetchMetricHealthList()` 签名；验证：`pnpm ts-check` 无错误。
- [ ] 1.2 实现本地 `hashOf(code)` 与派生逻辑：调用 `fetchMetrics()` + `fetchLineageGraph()`，按 design 决策 2/3/4 生成 freshness / definition / lineage / drift 四项检查、健康分、等级与 12 点 trend；验证：连续两次调用返回结果完全一致（确定性），且不修改 `metric.api.ts` / `lineage.api.ts`。
- [ ] 1.3 核对派生等级分布：口径字段缺失 → definition fail 且 level critical；存在 fail → critical，无 fail 有 warn → warning，全 pass → healthy；验证：对 18 条 mock 输出「等级 + 触发项」清单，三种等级均有样本、健康+告警+异常计数之和 = 18。

## 2. 页面与组件（metric-health/）

- [ ] 2.1 `hooks/useMetricHealth.ts`：加载数据、主题域列表、`domainFilter` 筛选、`selected` 选中、KPI 汇总 computed；验证：筛选后列表与汇总同步变化。
- [ ] 2.2 `components/HealthSummaryCards.vue` 与 `components/HealthDomainChart.vue`：四项 KPI 计数卡 + 按主题域健康度分布；验证：组件渲染后三项计数之和等于总数。
- [ ] 2.3 `components/HealthTable.vue` 与 `components/HealthSpark.vue`：明细表列含名称/主题域/健康等级/健康分/近期走势/责任人/最近更新，行点击选中；迷你走势本地纯 SVG 实现、不跨页 import；验证：表格数据行数等于当前筛选结果数。
- [ ] 2.4 `components/HealthDetailPanel.vue`：选中指标的趋势图（`useChartContainer` + `chartToken`）与检查项清单；验证：点选不同指标时趋势图与清单随之更新。
- [ ] 2.5 `metric-health.vue` 页面拼装：标题 + 常驻 el-alert 披露「演示数据由 mock 生成，非真实监控」（warning、不可关闭）+ 主题域 el-select（可清空）+ 组件组合；验证：全页文案无「实时监控中」等暗示真实监控的措辞。

## 3. 注册与可发现性

- [ ] 3.1 `collect/src/router/modules/data-platform.ts` 新增 `/data-platform-metric-health` 路由（`meta.name: '指标健康看板'`，组件为 `../../pages/data-platform/metric-health/metric-health.vue`）；验证：路由文件存在该 path 且 import 目标存在。
- [ ] 3.2 `collect/src/views/layout/aside-box/constant.ts` 数据中台「指标与口径」分组追加 `{ path: '/data-platform-metric-health', label: '指标健康' }`；验证：在 `collect/` 下 `pnpm check:nav` 通过。
- [ ] 3.3 `collect/src/config/capability-profiles.ts` 新增条目（`path` 逐字符等于 `/data-platform-metric-health`，`positioning` 一句话，`needs` 至少两条真实需求句且 `level: 'fits'`）；验证：Grep 确认 path 与路由一致、needs 非占位。

## 4. 集成验证

- [ ] 4.1 在 `collect/` 下执行 `pnpm ts-check`；验证：退出码 0、0 error。
- [ ] 4.2 在 `collect/` 下执行 `pnpm check:nav` 与 `pnpm check:components`；验证：均退出码 0。
- [ ] 4.3 对本次改动的 `.ts`/`.vue` 文件手动跑 eslint 与 stylelint（按 lint-staged 的 glob）；验证：0 error，且无 eslint-disable 新增。
- [ ] 4.4 浏览器实测 `/data-platform-metric-health`：页面渲染无 console error；KPI 三计数和=总数；选择主题域后表格与分布收窄；点击行显示趋势图与检查项；披露文案可见；侧边栏「指标健康」可进入；验证：截图与观察记录。
- [ ] 4.5 能力地图页输入画像需求句（用 needs 原文，页面为字面匹配）命中「指标健康看板」卡片并可跳转；验证：命中结果含 path `/data-platform-metric-health`。

## Workflow follow-up

- Review 通过后归档 change 并把 `metric-health-observability` 同步为主 spec。
- 提交与推送按项目约定单独确认。
