# Tasks

## 1. 组件骨架与三形态

- [x] 1.1 新建 `src/components/bi-fill-grid/`（`index.ts`、`types.ts`、`src/`），导出占位组件与公共类型；执行 `npm run ts-check` 无报错
- [x] 1.2 在 `src/components/bi-fill-grid/src/schema.ts` 建立列与单元格模型，保留 `region/percent` 兼容分支，暂不改动页面侧 `univer-entry/schema.ts`；确认 `vue-tsc` 通过
- [x] 1.3 在 `src/use-fill-sheet.ts` 实现 Univer 装配与读写能力（参考 `useEntrySheet.ts`，去掉 hover 高亮与查找相关逻辑），页面侧实现暂不删除；在演示页挂载后能渲染表头与 100 空行
- [x] 1.4 在 `bi-fill-grid.vue` 实现 `mode`、`editable`、`structureEditable` 三个 prop 与 `canEditCell/canEditStructure/canOperateRows` 派生位，实现 `setMode`、`setPermissions`；验证三形态切换不重建实例、列序不丢失
- [x] 1.5 实现最小 API：`getColumns`、`getData`、`setColumns`、`setData`、`reset`、`destroy`、`focusCell`、`getSelection`；在演示页逐项调用并在控制台核对返回结构
- [x] 1.6 新建演示宿主页（复用 `/data-platform-univer-entry` 路由或新增示例入口），挂载组件并切换三形态；`npm run lint:html` 通过

## 2. 列能力与结构操作

- [x] 2.1 抽 `src/use-fill-ops.ts`，只保留行列与列 CRUD（去掉模板、批量填充、提交）；`vue-tsc` 与 ESLint 通过
- [x] 2.2 `column-setting-drawer.vue` 包装 `bi-column-drawer`，按 `structureEditable` 控制打开；验证设计态点表头可打开、填报态不可打开
- [x] 2.3 列配置项对齐契约：字段名、物理字段名、六类列类型、必填、默认值（仅勾选必填时显示）、数值 `dataFormat` 三档、日期格式、下拉选项（编码 + 名称）；抽屉不出现 `region/percent` 可选项，也不出现列宽与「删除该列」按钮
- [x] 2.4 表头右键增列/删列接回业务链路，保持表头行守卫；验证增删列后表头、列宽、校验范围同步
- [x] 2.5 `setPermissions({ lockColumnType })` 锁定已发布表单的列类型与物理字段名；验证锁定后抽屉对应项只读
- [x] 2.6 实现 `validateColumns()` 与 100 列上限，`SHEET_COLUMN_COUNT` 调整为 100；构造 101 列场景确认返回超限错误
- [x] 2.7 项目 / 项目分区各只允许一列：列设置抽屉按现有列定义禁用已占用的同类类型选项，操作层 `pickerTaken` 仍保留兜底校验
- [x] 2.8 下拉选项改为 `{ code, name }[]`：抽屉内可增删，最多 50 项；保存时校验编码必填、唯一、`^[A-Za-z0-9_]{1,20}$` 与名称必填；演示页示例数据同步为新结构

## 3. 校验与错误回填

- [x] 3.1 抽 `src/use-fill-rules.ts`，保留整行跳过与逐列校验口径；运行到演示页验证空行不报错、有值行逐列报错
- [x] 3.2 组件内维护 `rowId ⇄ 行号` 映射，`setData` 接收 rowId、插入行生成新 id、删除行同步清理；用两个已知 rowId 验证映射正确
- [x] 3.3 实现 `setErrors`、`clearErrors`、`getErrors` 与 `validateRows`，错误结构统一为 `{ rowId, fieldId, message }`；调用后确认单元格标红且能读回同一集合
- [x] 3.4 接入 3000 行阈值：≤3000 实时标红，>3000 关闭实时；用 3001 行数据确认录入过程不标红、调用 `validateRows` 后才标红
- [x] 3.5 `bi-fill-grid.vue` 派发 `change`、`selection-change`、`validation-change`、`cell-dblclick`，并保证设计态只派发 `columns-change`；在演示页监听事件核对参数
- [x] 3.6 下拉值映射：网格与数据验证保留名称，`getData` 输出编码，`setData` 把编码还原为名称；规则与粘贴校验同时接受名称或编码

## 4. 粘贴规则

- [x] 4.1 新增 `src/use-fill-paste.ts`，订阅粘贴命令并解析剪贴板矩阵；纯文本粘贴沿用原生行为，验证普通文本区域粘贴成功
- [x] 4.2 实现四类拒绝：超出列范围、覆盖表头、含项目/分区列、含非法值；逐类构造用例确认整次拒绝且首个非法格坐标正确
- [x] 4.3 拒绝时向宿主回传可读原因（行列与列名），组件不弹全局提示；验证宿主可自行展示

## 5. 宿主改造与回归

- [x] 5.1 改造 `univer-entry.vue` 为宿主：按确认口径去掉工具栏与查找替换，顶部保留保存入口，表格与底部汇总统一由组件提供；页面侧 schema、useEntrySheet 与状态栏计算不再被引用；`vue-tsc` 与 ESLint 通过
- [x] 5.2 逐项回归页面能力：100 空行、右键菜单裁剪、表头插入/删除列、项目/分区双击选择（组件内置弹框）、保存校验（工具栏/查找/导入导出已按确认不再保留）
- [x] 5.3 回归共用依赖未受影响：vxe 与 vtable 两套录入台仍引用同路径 `region-data.ts`、`RegionPickerDialog.vue`，两文件未改动
- [x] 5.4 检查全局样式（`html.univer-normal-rem`、`.univer-popup`）随组件迁移后宿主形态与改造前一致，离开页面根字号恢复（挂载加类、卸载移除）
- [x] 5.5 运行 `npm run check:components`、`npm run check:nav` 与 `npm run build`，确认无失效引用与构建错误（默认 4G 堆会 OOM，需 `NODE_OPTIONS=--max-old-space-size=8192` 才能完成）
- [x] 5.6 底部汇总（行数/选中/错误/选区统计）迁入 `bi-fill-grid.vue`，保存按钮移至宿主页面顶部；组件内统计随 revision、校验与选区自动刷新，`.bfg-root` 接入 `bi-entry.less` 色板作用域
- [x] 5.7 项目/项目分区列禁止手动改字：容器输入守卫按当前格拦截键盘与 cut，单格粘贴由 use-fill-paste 拒绝；双击选择器写入不受影响，destroy 补 paste.detach()
- [x] 5.8 删除拆分后无人引用的旧 univer-entry 副本（useEntry*、schema、univer-types、7 个弹层组件等），仅保留 vxe/vtable 共用的 region-data.ts 与 RegionPickerDialog.vue；类型垫片迁入组件目录
- [x] 5.9 合并重复实现：crossError 复用公共口径、dataFormat 换算单点、列操作合并、逐列校验与正则缓存共用、字段名与 picker 唯一性校验单点；修掉项目回显口径不一致
