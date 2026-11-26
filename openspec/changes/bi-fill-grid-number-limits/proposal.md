# Proposal

## Why

填报数据最终要落到后端的定长数值列与固定行结构上：数值一旦超过 10 位整数或 4 位小数，保存时会被截断或拒绝，用户却在录入阶段毫无提示；项目 / 项目分区列的物理字段名目前仍可被改，改完行结构就和后端契约对不上。两条都属于"数据契约"层面的约束，应该在组件内固化，而不是靠每个宿主自己兜底。

## What Changes

- 数值列与百分比列新增**位宽校验**：整数部分最多 10 位、小数部分最多 4 位，超出即判为非法值并给出可读原因。
- 位宽校验**只在保存级校验生效**（`validateRows`），录入过程与实时标红不判定，避免用户输入到一半就报红。
- 百分比列的位宽按**显示文本**判定（`12.3456%` = 2 位整数 + 4 位小数），不按底层比值。
- 粘贴**不做**位宽拦截：超位值先写入，保存时统一报错，与录入口径保持一致。
- 项目 / 项目分区列的**物理字段名与列类型固定**：列配置抽屉中两者均禁用；`setColumns` 传入的非固定字段名一律归一为 `project__id` / `project_zone_id`。
- 10 / 4 位为**全局硬限制**，不开放列级配置。

## Capabilities

### New Capabilities

- `bi-fill-grid`: 填报表格公共组件的对外行为。本次为其补充「数值位宽约束」与「项目类列结构固定」两项要求，与仍在推进中的 `extract-bi-fill-grid` 变更衔接。

### Modified Capabilities

（无：项目主 specs 目录当前为空，`bi-fill-grid` 能力尚未归档）

## Impact

- 代码：`collect/src/components/bi-fill-grid/src/use-fill-rules.ts`（校验位宽）、`src/use-fill-ops.ts`（picker 列字段/类型锁定）、`src/schema.ts`（`toColDefs` 字段归一）、`src/components/column-setting-drawer.vue`（禁用项与提示文案）、`types.ts`（如需新增校验结果原因常量）。
- 行为变化：`validateRows()` 的错误集合会新增位宽类错误；项目 / 分区列在抽屉中不再允许改字段名与类型。
- 不受影响：粘贴拦截规则、实时标红阈值（3000 行）、宿主页面 `univer-entry` 的调用方式、`utils/bi-entry.ts` 的 `ColRule`（本次不扩列级配置）。
- 验证：演示页补充超位数据用例，手工验证保存级报错与项目列锁定。
