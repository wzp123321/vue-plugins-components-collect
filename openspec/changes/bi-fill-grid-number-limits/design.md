# Design

## Context

组件 `bi-fill-grid` 已完成抽取，校验集中在 `src/use-fill-rules.ts`：
- `checkRow` 负责单行逐列校验，`validateAll` / `revalidateRows` 都复用它；
- 实时标红由 `bi-fill-grid.vue` 监听 `revision` 后调用 `revalidateRows`（≤3000 行）；
- 保存级校验走 `validateRows()`。

数值列目前只有 `integer / min / max` 三类规则（`ColRule` 定义在 `utils/bi-entry.ts`，本次不改）。项目 / 分区列的值始终写固定三字段（`schema.setRecordValue` 与 `PICKER_META` 的 idKey/codeKey/nameKey），但列定义里的 `field` 可被抽屉改掉。详见 proposal.md。

## Goals / Non-Goals

**Goals:**
- 数值与百分比列在保存级校验中拒绝整数 >10 位或小数 >4 位的值，且不干扰录入过程。
- 项目 / 项目分区列的物理字段名与列类型在组件内固化，无论宿主怎么传都不漂移。

**Non-Goals:**
- 不做输入期截断或失焦截断（会静默改用户数据）。
- 不把 10/4 做成列级可配参数，也不扩 `ColRule`。
- 不改粘贴拦截规则、不改实时标红阈值、不改宿主页面调用方式。
- 不处理 Excel 导入（宿主已无此入口）。

## Decisions

### D1 校验分「普通档 / 严格档」，位宽只在严格档判定

`checkRow` 增加一个 `strict` 开关（默认 `false`）：
- `validateRows()` 传 `strict = true`，位宽规则参与；
- 实时增量校验 `revalidateRows` 与粘贴校验 `invalidReason` 保持 `false`，位宽不参与。

备选方案：新增独立 `validatePrecision()` 单独跑一遍。放弃原因：错误标红、错误集合合并、firstError 排序都要重复实现，且容易出现两套错误口径。

### D2 位宽按「归一后的文本」计数，不用 Number

判定流程（仅数值 / 百分比）：
1. 取单元格原始文本（百分比取 `12.3456%` 这类显示值，去掉尾部 `%`）；
2. 去掉千分位逗号与正负号，展开科学计数法（`1e5` → `100000`、`1.2e-3` → `0.0012`）；
3. 去前导零后按小数点切成整数段 / 小数段，分别与 10 / 4 比较。

用字符串计数的原因：`Number` 在 16 位以上会丢精度（`9999999999999999` → `10000000000000000`），且百分比必须先按显示值而非比值判定。备选方案：`toFixed(4)` 后比较，放弃原因是会把"超位"变成"静默舍入"，与需求相反。

### D3 项目类列结构在「入口处」固化，而不是只靠 UI 禁用

三层同时约束，任何一层都不能绕过（固定字段名取自 `PICKER_META`：`project__id` / `project_zone_id`）：
- `schema.toColDefs`：识别 `project` / `projectZone` 类型时，强制把 `field` 覆写为固定 idKey；
- `use-fill-ops`：新增 / 插入列时 picker 直接落固定字段名；`updateColumn` 对 picker 列的 `type` 与 `field` 变更一律返回 `{ ok: false, message }`（沿用现有 `isTypeLocked` 的拒绝通道，但不依赖宿主传 `lockColumnType`）；
- `column-setting-drawer.vue`：按列类型直接禁用「物理字段名」与「列类型」控件，提示文案与"已发布锁定"区分开。

备选方案：只在抽屉禁用。放弃原因：宿主通过 `setColumns` / `updateColumn` 仍能绕过，契约会破。

### D4 错误文案沿用现有风格

新增两类原因：`整数位最多 10 位`、`小数位最多 4 位`。错误结构仍是 `{ rowId, fieldId, message }`，宿主无需改解析逻辑。

## Risks / Trade-offs

- [保存才报会让用户一次看到大量位宽错误] → 错误集合按行合并、`firstError` 定位首个错误格，状态栏错误数已可见；演示页提供一个"超位数据"用例用于验收。
- [百分比按显示文本判位，与底层比值不一致] → 已知取舍，用户已确认；在 `checkRow` 注释中写明，避免后续误改。
- [科学计数法归一可能引入边界分歧] → 统一先展开再计数，并在 spec 场景中覆盖 `1e5` 类输入。
- [picker 字段被归一后，宿主若依赖自定义 field 会失效] → 与契约一致；`getColumns()` 返回的已归一字段，宿主读到什么就传什么，不会来回抖动。
- [位宽判定只在严格档，误以为实时校验也管] → 在 `use-fill-rules.ts` 顶部注释与开发文档中注明"位宽属于保存级规则"。

## Open Questions

- 后端对超位数据是"拒绝"还是"四舍五入"：当前按**拒绝**实现（保存级报错）。若后端改为四舍五入，只需调整本 change 的 spec 场景与 `checkRow` 分支，不涉及架构。
