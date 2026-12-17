# Proposal

## Why

能力地图（`/capability-map`）承诺「描述你的需求，而不是插件名」，但当前检索其实是字面匹配：`searchProfiles()` 把整句查询当成一个 term 去做 `profileText.includes(term)`，中文长句没有分词、没有容错，差一个字就 0 命中。

实测（esbuild 打包探针，75 条画像）：

- 输入「追溯复合指标来自哪张事实表」→ **0 命中**；画像原文是「追溯一个复合指标来自哪张事实表」→ 1 条命中。
- 输入「改了指标口径后看影响哪些看板」→ 命中 11 条，但目标页「指标血缘图谱」只排第 4：`/drag(20)`、`/pluginsLittle(12)` 在前（同义词组把「看板」并入了拖拽组）。
- 根因：`collect/src/utils/semantic-search.ts` 的 `searchProfiles` 只做「同义词扩展 + 子串包含」，没有句级近似度量。

## What Changes

- `searchProfiles()` 在现有精确子串/同义词命中之外，新增「字符二元组覆盖率」近似打分：
  - 查询与画像全文归一化（小写、去空白与中英文标点）后，计算查询二元组被画像全文覆盖的比例；
  - 覆盖率 ≥ 0.6 的画像计入命中，并按 `覆盖率 × 24` 加分（高于单个 term 命中的 4 分），使句级近似优先于零散同义词命中；
  - 不改既有 term 打分、同义词组、`semanticSearch`（Ctrl+K 命令面板）。
- 效果（探针模拟）：缺字句由 0 命中变为命中血缘图谱；「改了指标口径后看影响哪些看板」血缘图谱升至第 1；「飞机引擎维修」「订单管理」仍 0 命中；「断点续传」「二维码」「ai 流式输出」等既有查询榜首不变。

## Capabilities

### New Capabilities

- `capability-map-search`: 能力地图按需求句检索能力画像的行为契约——精确/同义词命中、句级近似召回与排序优先级、空查询行为

### Modified Capabilities

（无）

## Impact

- 代码：`collect/src/utils/semantic-search.ts`（仅新增私有常量/helper 并在 `searchProfiles` 打分；导出签名不变）
- 页面：`collect/src/pages/capability-map/capability-map.vue` 不直接修改，行为随 util 变化
- 无接口、无数据、无路由/导航变更；无新依赖
