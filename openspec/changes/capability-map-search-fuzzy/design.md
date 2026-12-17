# Design

## Context

现状（`collect/src/utils/semantic-search.ts`）：

- `searchProfiles(keyword)`：`expandTerms` 按空白/标点分词（中文长句通常只有一个 token），再查 `SYNONYM_GROUPS` 命中则整组扩展；每个 term 在 `profileText(profile)` 中 `includes` 命中加 4 分；`score > 0` 为命中，按分降序（sort 稳定）。
- 探针实测：输入「追溯复合指标来自哪张事实表」0 命中；输入「改了指标口径后看影响哪些看板」命中 11 条，排序 `/drag(20)`、`/pluginsLittle(12)`、`/te-drag-design(4)`、`/data-vis-g6(4)`…，血缘页仅 4 分。
- 画像是纯数据（`capability-profiles.ts`，75 条）；项目无分词库、无后端、无单测框架（验证靠 esbuild 临时脚本 + 浏览器实测）。

## Goals / Non-Goals

**Goals:**

- 查询与画像原句有轻微差异（增删字）时能召回
- 句级近似的条目排在零散同义词命中之前
- 无关查询仍返回空；既有查询榜首不回归

**Non-Goals:**

- 不改 `semanticSearch`（Ctrl+K 命令面板的 nav 检索）
- 不改 `SYNONYM_GROUPS` / `INTENT_ALIASES` 内容
- 不引入分词依赖、向量、后端（保持零依赖纯函数）
- 不动 `capability-map.vue` / `capability-card.vue`

## Decisions

### 1. 近似度量用「查询侧字符二元组覆盖率」

`bigramCoverage(query, text)`：两边归一化（小写、去空白与中英文标点）后取长度为 2 的重叠切片集合；覆盖率 = 与画像全文共有的查询二元组数 ÷ 查询二元组总数。

- 为什么用二元组而不是整句 includes：中文没有空格分隔，差一个字就整体失配；二元组对句中插入/删除 1 个字最多损失 2 个 gram（「追溯一个复合…」vs「追溯复合…」实测覆盖 0.92）。
- 为什么不用编辑距离/子序列：编辑距离对长句偏严、子序列口径太宽；二元组覆盖天然落在 0–1，可用阈值控制。
- 为什么分母是查询侧 gram 数而不是并集（Dice）：画像全文（positioning + needs + notes + usage）数百字，并集分母会稀释信号；查询侧覆盖率直接回答「这句话有多少被该画像覆盖」。
- 长度 < 2 的查询没有二元组 → 覆盖率为 0，不触发近似召回（保持现有单字符子串行为）。

### 2. 阈值 0.6、加分 = coverage × 24

- 0.6 由探针标定：缺字句覆盖率 0.92；无关查询「飞机引擎维修」「订单管理」「表格管理」覆盖率 < 0.5；「渲染性能优化」边缘命中 2 条（0.6）可接受。
- 加分 ×24：句级近似是强信号，必须压过零散同义词累加（实测 `/drag` 得 20 分）；0.92×24≈22 → 血缘 4 + 22 = 26.2 > 20。精确 term 命中仍为每条 +4，不被替换。
- 常量置顶：`FUZZY_MIN_COVERAGE = 0.6`、`FUZZY_WEIGHT = 24`，注释写明标定依据。
- 模拟验证 17 条查询：既有命中集合不变或小幅增加；榜首仅「单元格编辑校验」由 inputFilter 改为 `/form-excel-data-entry-vxe`（更贴题）；「渲染性能优化」从 0 增至 2 条边缘命中。

### 3. 只在 `searchProfiles` 加性打分，不加新导出

- 现有 term 打分、过滤与排序逻辑不动，只是在 `score` 上叠加 fuzzy 分；`score > 0` 过滤沿用（coverage < 0.6 不加分，不会让无关画像进结果）。
- 新 helper/常量都在 `semantic-search.ts` 内部；导出签名 `searchProfiles(keyword: string): ProfileHit[]` 不变。
- 画像全文二元组集合在模块加载时预编译（`Map<path, Set<string>>`），避免每次按键重复切片；复用现有 `profileText`。
- `searchProfiles` 里画像全文仍是原文小写（`profileText` 已 toLowerCase），归一化函数对文本同样去掉标点/空白后再取 gram。

## Risks / Trade-offs

- [权重与阈值凭探针标定，不是调参最优] → 集中为命名常量 + 注释；要调整只改一处。
- [近似召回可能引入长尾结果] → 阈值 0.6 + 拟测矩阵（含无关查询）+ 浏览器实测对照。
- [画像全文改动后覆盖率漂移] → 该指标分母只看查询侧 gram 数，不受画像文本长短影响。

## Migration Plan

单文件纯函数改动，无数据迁移。回滚：删掉 `bigramCoverage` 调用与两个常量即可恢复原行为。
