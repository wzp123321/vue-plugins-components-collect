# Tasks

## 1. 检索实现（semantic-search.ts）

- [ ] 1.1 在 `collect/src/utils/semantic-search.ts` 新增模块内常量 `FUZZY_MIN_COVERAGE = 0.6`、`FUZZY_WEIGHT = 24`（注释写明标定依据）与私有纯函数 `bigramCoverage(query, text)`：归一化（小写、去空白与中英文标点）后对查询与文本各取 2 字符重叠切片集合，返回「查询 gram 被文本覆盖的比例」；查询长度 < 2 时返回 0。验证：导出面不变；eslint/ts-check 通过。
- [ ] 1.2 模块加载时预编译 75 条画像全文的二元组集合（复用 `profileText`，不改变其输出语义）。验证：`searchProfiles('')` 仍返回全部画像。
- [ ] 1.3 `searchProfiles` 打分叠加：`coverage >= FUZZY_MIN_COVERAGE` 时 `score += coverage * FUZZY_WEIGHT`；term 打分、`expandTerms`、过滤、排序不变。验证：探针矩阵符合设计预期（见 2.1）。
- [ ] 1.4 不修改 `semanticSearch`、`SYNONYM_GROUPS`、`INTENT_ALIASES`。验证：`git diff` 仅涉及 `searchProfiles` 邻近与新增常量/helper。

## 2. 验证

- [ ] 2.1 临时脚本验证（esbuild 打包到 `C:/Users/wanzh/AppData/Local/Temp/` 后 node 运行，跑完删除，不入仓库）：
  - 「追溯复合指标来自哪张事实表」→ 恰好命中 `/data-platform-metric-lineage`
  - 「改了指标口径后看影响哪些看板」→ 首条为 `/data-platform-metric-lineage`
  - 「哪些指标数据最近异常」→ 首条为 `/data-platform-metric-health`
  - 「断点续传」→ 首条 `/spark-upload`；「ai 流式输出」→ 首条 `/network-sse`
  - 「飞机引擎维修」「订单管理」→ 0 条
  - 单字符「表」→ 结果不因 fuzzy 新增条目（对比改前结果集）
  - 空字符串 → 75 条全量
- [ ] 2.2 静态检查（在 `collect/` 下）：`pnpm ts-check`、`pnpm exec eslint "src/utils/semantic-search.ts"`；验证：均退出码 0、0 error。
- [ ] 2.3 浏览器实测 `/capability-map`（dev server + 系统 Chrome）：输入缺字句验证命中血缘卡片；输入「改了指标口径后看影响哪些看板」验证血缘卡片在首位；输入无关词验证空态文案；清空恢复分组态；观察无 console error。

## Workflow follow-up

- 提交与推送按项目约定单独确认。
- Review 通过后归档 change 并把 `capability-map-search` 同步为主 spec。
