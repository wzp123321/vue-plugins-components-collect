# Proposal

## Why

数据中台板块的三个页面已经能跑能看，但存在三处「名实不符」和一处工程约定违反：名为「试算」的功能从不执行口径表达式、名为「口径管理」的页面只读、design 承诺的环检测没落地；血缘页则漏登了能力画像。结果是演示站被当成产品名使用时，使用者误以为口径算过了、治理生效了、图永远可信——这些信任缺口不用上后端就能先止血。

本 change 只做「一期·止血」：纯前端、确定性修复，不改类型契约、不接后端、不实现表达式引擎。是否升级为真中台产品属另一决策，不在本 change 范围内。

## What Changes

- **补环检测（血缘完整性）**：新增纯函数 `hasCycle()`，建 `depends` 边前校验；成环的边不入图、不报错、不污染溯源结果。兑现 `metric-lineage-graph` design 决策 4.3 的承诺（当前 `lineage.api.ts:111` 只过滤自引用与悬空边）。
- **过滤后坐标重算**：主题域过滤后对结果节点重跑已有 `layoutGraph()`，消除带着旧 dagre 坐标返回造成的稀疏错位（`metric-lineage-graph.vue:192-195`）。
- **统一「深度」口径**：保持 design 决策 8 的语义——深度只改高亮范围、不隐藏非链路节点；修正 `metric-lineage-graph/tasks.md 3.3` 与之冲突的措辞。这是一个规格口径裁决，不是功能新增。
- **试算诚实化**：试算结果区明确标注「演示数值由 mock 生成，口径表达式未执行」（`metric.api.ts:695` 现为 `sampleValue * (0.6 + hash%80/100)`，`expr` 从不参与计算）。**不**在前端实现表达式引擎——那属于语义层编译器职责，放错地方。
- **补血缘页能力画像**：`capability-profiles.ts` 增加 `/data-platform-metric-lineage` 条目，needs 写真实需求句，让能力倒排索引能搜到血缘页（现在只有 catalog，739 行处）。

**非目标（明确不做）**：后端契约与 axios 接入；真表达式执行 / SQL 编译；指标 CRUD 与审批流；字段级血缘（非目标，20 指标规模无收益）；Ossie 导入导出；视口裁剪 / 虚拟渲染。

## Capabilities

### New Capabilities

- `metric-lineage-integrity`: 血缘图的构建与呈现正确性——建边拒绝成环、过滤后节点重新布局、深度控制的语义统一为「只改高亮不隐藏节点」，以及血缘页的能力画像可发现性。
- `metric-trial-calculation`: 指标试算结果的呈现与披露——当口径表达式未被真正执行时，结果必须显式标注为模拟值，不得让使用者误认为已按口径计算。

### Modified Capabilities

无。当前仓库 `openspec/specs/` 为空（历史 change 从未 sync），故本次新建以上两个 capability，不存在需要改写的既有 requirement。

## Impact

| 文件 | 改动性质 |
|---|---|
| `collect/src/pages/data-platform/metric-lineage-graph/lineage.api.ts` | 新增 `hasCycle()` 纯函数；建边前校验 |
| `collect/src/pages/data-platform/metric-lineage-graph/metric-lineage-graph.vue` | 过滤后重跑 layout；深度口径注释/实现对齐 |
| `collect/src/pages/data-platform/metric-catalog/MetricCalcPanel.vue`（或其结果渲染处） | 增加「mock 生成 / expr 未执行」披露文案 |
| `collect/src/config/capability-profiles.ts` | 新增血缘页画像条目 |
| `openspec/changes/metric-lineage-graph/tasks.md` | 修正 3.3 深度措辞，与 design 决策 8 一致 |
| `openspec/changes/data-platform-trust-hardening/specs/**` | 本次新增的增量规格 |

依赖：无新增 npm 依赖；复用现有 dagre 布局与 fetchMetric 本地数据。验证沿用 pre-commit 四项（check:nav / check:components / eslint / stylelint）+ `ts-check`。

证据来源（均已用 `head -c` / Read 实读核对）：`knowledge/semantic-layer/data-platform-mapping.md`、`openspec/changes/metric-lineage-graph/{design,tasks}.md`、`metric.api.ts`、`lineage.api.ts`、`metric-lineage-graph.vue`、`capability-profiles.ts`、`constant.ts`。
