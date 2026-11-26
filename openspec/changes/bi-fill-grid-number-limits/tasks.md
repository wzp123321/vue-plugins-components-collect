# Tasks

## 1. 位宽判定引擎

- [x] 1.1 在 `src/use-fill-rules.ts` 增加位宽判定工具：去千分位逗号与正负号、去百分比 `%`、展开科学计数法后按小数点切段计数；用 `1e5`、`1.2e-3`、`1234567890.1234` 三个样例确认归一结果正确
- [x] 1.2 `checkRow` 增加 `strict` 开关（默认 `false`），number 与 percent 分支在 `strict = true` 时判定整数 ≤10 位、小数 ≤4 位并给出原因；确认实时增量校验与粘贴校验（`strict = false`）行为与改造前完全一致
- [x] 1.3 `validateRows()` 以 `strict = true` 调用校验；在演示页录入 `12345678901`，确认录入期不标红，点击 validateRows 后报「整数位最多 10 位」

## 2. 保存级与粘贴口径

- [x] 2.1 演示页增加「超位数据」用例：写入 `12345678901`、`0.00001`、`12.3456%`、`1234567890.1234`，确认前三项保存校验报错、第四项通过
- [x] 2.2 验证粘贴含超位值时不被拒绝（不出现 `paste-rejected`），值正常写入，位宽问题只在 validateRows 报出

## 3. 项目类列结构固定

- [x] 3.1 `schema.toColDefs` 对 `project` / `projectZone` 类型强制覆写 `field` 为 `project__id` / `project_zone_id`；传入 `my_project` 后确认 `getColumns()` 返回固定字段名
- [x] 3.2 `use-fill-ops.updateColumn` 对 picker 列拒绝修改 `type` 与 `field`（返回 `{ ok: false, message }`）；确认拒绝后列定义不变
- [x] 3.3 `column-setting-drawer.vue` 按列类型禁用物理字段名与列类型控件，提示文案与「已发布锁定」区分；确认项目列两项禁用、列名与宽度仍可改

## 4. 回归与构建

- [x] 4.1 回归既有行为：实时标红（≤3000 行）、3001 行阈值、粘贴四类拒绝、查看态只读、`setData` / `validateRows` / `setErrors` 往返均不受影响
- [x] 4.2 运行 `npm run ts-check`、ESLint、`npm run check:components` 与 `NODE_OPTIONS=--max-old-space-size=8192 npm run build`，全部通过

## Workflow follow-up

- 评审通过后归档本 change，确认主 spec 已包含三条新增要求。
