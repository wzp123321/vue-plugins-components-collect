# Tasks

## 1. 血缘图环检测（spec: metric-lineage-integrity 建边拒绝成环依赖）

- [ ] 1.1 在 `collect/src/pages/data-platform/metric-lineage-graph/lineage.api.ts` 新增纯函数 `wouldCreateCycle(edges, from, to)`：仅沿 `depends` 边从 `to` 出发做可达性遍历，能到 `from` 则返回 true；自引用与悬空边由现有逻辑处理，本函数不重复。验收：函数无副作用、不改入参，ts-check 通过。
- [ ] 1.2 在 `buildLineageGraph` 建 `depends` 边处（约 110–119 行）调用 `wouldCreateCycle`，命中则跳过该边并记录一条开发可见的拒绝说明。验收：ts-check 通过，且不改 `fact-metric` / `domain-metric` / `metric-dimension` 分类边的生成逻辑。
- [ ] 1.3 手工验证：在 mock 指标中构造 `A→B→A` 成环数据，确认成环边被丢弃、页面正常渲染、正向溯源与反向影响面均基于无环图不挂死；再构造一条无环依赖边，确认正常加入图。验收：环边不入图、无环边入图、控制台无异常。

## 2. 血缘页能力画像登记（spec: metric-lineage-integrity 血缘页可被能力索引发现）

- [ ] 2.1 在 `collect/src/config/capability-profiles.ts` 的 `capabilityProfiles` 数组新增 `path: '/data-platform-metric-lineage'` 条目，`positioning` 一句话定位，`needs` 至少两条真实需求句（如"改了指标口径后看影响哪些看板"、"追溯复合指标来自哪张事实表"），`level: 'fits'`。验收：与 `constant.ts:189` 的路由 path 完全一致，类型检查通过。
- [ ] 2.2 在能力地图页用上述需求句检索，确认血缘页可被命中。验收：能力倒排索引返回结果包含 `/data-platform-metric-lineage`。

## 3. 试算结果诚实化（spec: metric-trial-calculation）

- [ ] 3.1 在 `collect/src/pages/data-platform/metric-catalog/components/MetricCalcPanel.vue` 的结果区增加可见标识"演示数值由 mock 生成，口径表达式未执行"（语义等价即可），与数值同处一个可见区域，不依赖 tooltip / 折叠。验收：打开任一指标试算，结果区肉眼可见该标识。
- [ ] 3.2 检查结果区文案与样式，移除或避免"计算结果""口径已执行"等暗示真实计算的措辞与视觉强调。验收：`grep` 结果区无暗示真实计算的成功态文案；不改 `metric.api.ts` 的取值逻辑。

## 4. 过滤后坐标重算（spec: metric-lineage-integrity 过滤后重新布局）

- [ ] 4.1 在 `metric-lineage-graph.vue` 的 `filteredGraph` computed 过滤分支返回前调用 `layoutGraph(result)`；未选主题域分支保持返回已布局的 source，不重复布局。验收：ts-check 通过，`layoutGraph` 纯函数不改入参。
- [ ] 4.2 手工验证：切换主题域过滤后节点重新均匀排布，无稀疏错位；过滤结果为空时显示空状态且不抛坐标异常；清空过滤后恢复全图布局。验收：三种情形界面表现符合预期，控制台无异常。

## 5. 深度口径统一（spec: metric-lineage-integrity 深度控制只调整高亮）

- [ ] 5.1 修正 `openspec/changes/metric-lineage-graph/tasks.md 3.3` 中与 design 决策 8 冲突的"深度=1 时图只显示一跳邻居"措辞，改为"深度只截断 traceItems 的高亮与表格聚焦范围，图中节点与边不隐藏、不淡化"。验收：措辞与 `metric-lineage-graph/design.md` 决策 8 一致；写前用 `head -c` 读明文，写后用 `tr -dc '\0' | wc -c` 复验为 0。
- [ ] 5.2 确认 `metric-lineage-graph.vue` 现有深度实现只过滤 `traceItems`（约 208 行）、未对 `filteredGraph` 节点做隐藏。验收：调小深度时仅高亮收缩，图结构与布局不变。

## 6. 集成验证

- [ ] 6.1 在 `collect/` 下执行 `pnpm ts-check`（即 `vue-tsc --noEmit`）确认 0 error。验收：命令退出码 0。
- [ ] 6.2 对本次改动文件手动跑 eslint 与 stylelint（按 lint-staged 的 glob：js/ts/vue 走 eslint、css/scss/vue/html 走 stylelint，只跑改动文件）。验收：0 error。
- [ ] 6.3 在 `collect/` 下执行 pre-commit 四项：`pnpm check:nav` / `pnpm check:components` / eslint / stylelint。验收：四项均通过；新增画像条目后导航路由校验无孤儿项。
- [ ] 6.4 复核 `openspec status --change data-platform-trust-hardening --json` 全部产物 done，且 `openspec validate data-platform-trust-hardening` 通过。验收：状态与校验均无误。

## Workflow follow-up

- 产物冻结后如需实施，用户明确说"执行"再交 `sdd-orchestrator` 接力（详设 → 波次并行 → 交叉评审 → 集成审计 → 提交）。
- 实施完成并经 review 后，按 OpenSpec 流程 archive 本 change 并 sync 两个新 capability 到主 specs。
