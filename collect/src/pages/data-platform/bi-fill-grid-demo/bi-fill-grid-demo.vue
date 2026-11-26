<!--
  BI 填报表格（bi-fill-grid）演示宿主
  ============================================================================
  用途：验证公共组件的三形态切换与对外方法，不代表业务页面。
    查看态：mode=view（压制可录入 / 可改结构）
    设计态：mode=edit + editable=false + structureEditable=true
    填报态：mode=edit + editable=true + structureEditable=false
  ============================================================================ -->
<template>
  <div class="bfg-demo">
    <div class="demo-toolbar">
      <span class="grp">形态</span>
      <button
        v-for="item in MODES"
        :key="item.value"
        class="btn"
        :class="{ active: mode === item.value }"
        @click="mode = item.value"
      >
        {{ item.label }}
      </button>
      <span class="sep" />
      <label class="chk">
        <input v-model="editable" type="checkbox" :disabled="mode === 'view'" />
        可录入
      </label>
      <label class="chk">
        <input v-model="structureEditable" type="checkbox" :disabled="mode === 'view'" />
        可改结构
      </label>
      <span class="sep" />
      <button class="btn" @click="logCall('getColumns', gridRef?.getColumns())">getColumns</button>
      <button class="btn" @click="logCall('getData({ validOnly: false })', gridRef?.getData())">getData</button>
      <button class="btn" @click="logCall('getData({ validOnly: true })', gridRef?.getData({ validOnly: true }))">
        getData(validOnly)
      </button>
      <button class="btn" @click="fillSample">setData(示例)</button>
      <button class="btn" @click="fillBulk">setData(3001行)</button>
      <button class="btn" @click="fillPrecision">setData(位宽用例)</button>
      <button class="btn" @click="gridRef?.focusCell(1, 0)">focusCell(1,0)</button>
      <button class="btn" @click="logCall('getSelection', gridRef?.getSelection())">getSelection</button>
      <button class="btn" @click="logCall('validateRows', gridRef?.validateRows())">validateRows</button>
      <button class="btn" @click="callSetErrors">setErrors</button>
      <button class="btn" @click="logCall('getErrors', gridRef?.getErrors())">getErrors</button>
      <button class="btn" @click="gridRef?.clearErrors()">clearErrors</button>
      <button class="btn" @click="gridRef?.reset()">reset</button>
      <button class="btn" @click="simulatePaste(0, '甲\t乙\n丙\t丁')">模拟粘贴(项目列)</button>
      <button class="btn" @click="simulatePaste(6, '待确认\n已完成')">模拟粘贴(非法值)</button>
      <button class="btn" @click="simulatePaste(6, '进行中\t已完成')">模拟粘贴(超范围)</button>
      <button class="btn" @click="simulatePaste(2, '甲\t乙\n丙\t丁', 0)">模拟粘贴(表头)</button>
    </div>

    <div class="demo-grid">
      <BiFillGrid
        ref="gridRef"
        :columns="columns"
        :mode="mode"
        :editable="editable"
        :structure-editable="structureEditable"
        @change="onChange"
        @columns-change="onColumnsChange"
        @validation-change="onValidationChange"
        @cell-dblclick="onCellDblClick"
        @paste-rejected="onPasteRejected"
      />
    </div>

    <pre class="demo-log">{{ log }}</pre>
  </div>
</template>

<script lang="ts" setup>
import { ref } from 'vue';
import { BiFillGrid, type FillColumn, type FillGridMode, type FillPasteRejectedPayload, type FillRow } from '@/components/bi-fill-grid';

defineOptions({ name: 'BiFillGridDemo' });

const MODES: Array<{ value: FillGridMode; label: string }> = [
  { value: 'view', label: '查看态' },
  { value: 'edit', label: '编辑态' },
];

const gridRef = ref<InstanceType<typeof BiFillGrid>>();
const mode = ref<FillGridMode>('edit');
const editable = ref(true);
const structureEditable = ref(true);
const log = ref('点上方按钮查看组件返回结构。');

const columns = ref<FillColumn[]>([
  { field: 'project_id', label: '项目', type: 'project', width: 180 },
  { field: 'project_zone_id', label: '项目分区', type: 'projectZone', width: 160 },
  { field: 'name', label: '名称', type: 'text', width: 140, required: true },
  { field: 'amount', label: '金额', type: 'number', dataFormat: 'decimal', width: 120 },
  { field: 'rate', label: '完成率', type: 'number', dataFormat: 'percent', width: 110 },
  { field: 'day', label: '日期', type: 'date', width: 130 },
  {
    field: 'status',
    label: '状态',
    type: 'select',
    options: [
      { code: 'running', name: '进行中' },
      { code: 'done', name: '已完成' },
      { code: 'paused', name: '已暂停' },
    ],
    width: 110,
  },
]);

const logCall = (name: string, value: unknown) => {
  log.value = `${name} →\n${JSON.stringify(value, null, 2)}`;
};

const onChange = (rows: FillRow[]) => {
  log.value = `change 事件：当前 ${rows.length} 行`;
};

const onColumnsChange = (columns: FillColumn[]) => {
  log.value = `columns-change 事件：当前 ${columns.length} 列（${columns.map((c) => c.label).join(' / ')}）`;
};

const onValidationChange = (errors: Array<{ message: string }>) => {
  log.value = `validation-change 事件：${errors.length} 处错误\n${errors.map((e) => e.message).join('\n')}`;
};

const onCellDblClick = (payload: { row: number; col: number; column: FillColumn | null }) => {
  log.value = `cell-dblclick：第 ${payload.row} 行，第 ${payload.col} 列，列名「${payload.column?.label ?? '-'}」`;
};

const onPasteRejected = (payload: FillPasteRejectedPayload) => {
  log.value = `paste-rejected：${payload.reason}\n${payload.message}\n行 ${payload.row} 列 ${payload.col} 字段「${payload.fieldId || '-'}」`;
};

/**
 * 演示用：以合成 paste 事件驱动组件的粘贴拦截（真剪贴板在自动化环境拿不到权限）。
 * focusCell 定位起点后，向画布容器派发 TSV 文本，多格粘贴会走 use-fill-paste 的校验分支。
 */
const simulatePaste = (col: number, text: string, row = 1) => {
  gridRef.value?.focusCell(row, col);
  const el = document.querySelector('.bfg-canvas');
  if (!(el instanceof HTMLElement)) return;
  const data = new DataTransfer();
  data.setData('text/plain', text);
  el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
};

const callSetErrors = () => {
  const rows = gridRef.value?.getData() ?? [];
  const errors = rows
    .slice(0, 2)
    .map((r, i) => ({ rowId: r.rowId, fieldId: 'name', message: `后端错误示例 ${i + 1}` }));
  gridRef.value?.setErrors(errors);
  log.value = `setErrors → 已回填 ${errors.length} 条错误，观察「名称」列前两行是否标红`;
};

const fillSample = () => {
  const rows: FillRow[] = [
    { rowId: 'demo_1', project_id: '示例项目A', project_zone_id: '一号分区', name: '设备巡检', amount: '1280.5', rate: '90%', day: '2026-11-25', status: 'running' },
    { rowId: 'demo_2', project_id: '', project_zone_id: '', name: '', amount: '', rate: '', day: '', status: 'pending' },
    { rowId: 'demo_3', project_id: '', project_zone_id: '', name: '能耗统计', amount: '360', rate: '45.5%', day: '2026-11-26', status: 'done' },
  ];
  gridRef.value?.setData(rows);
  log.value = 'setData → 已写入 3 行示例数据';
};

/** >3000 行场景：实时标红应关闭，只有显式 validateRows 才产出错误 */
const fillBulk = () => {
  const rows: FillRow[] = Array.from({ length: 3001 }, (_, i) => ({
    rowId: `bulk_${i + 1}`,
    project_id: '',
    project_zone_id: '',
    name: `批量行${i + 1}`,
    amount: 100 + i,
    rate: '10%',
    day: '2026-11-25',
    status: 'running',
  }));
  rows[3000].status = 'pending';
  gridRef.value?.setData(rows);
  log.value = `setData → 已写入 ${rows.length} 行（>3000，录入过程不实时标红；点 validateRows 校验）`;
};

/**
 * 位宽用例（保存级规则）：前三行分别超整数位、超小数位、百分比合法；
 * 第四行为 10 位整数 + 4 位小数的边界值，应通过。
 */
const fillPrecision = () => {
  const rows: FillRow[] = [
    { rowId: 'prec_1', project_id: '', project_zone_id: '', name: '整数超位', amount: 12345678901, rate: '', day: '', status: '' },
    { rowId: 'prec_2', project_id: '', project_zone_id: '', name: '小数超位', amount: '0.00001', rate: '', day: '', status: '' },
    { rowId: 'prec_3', project_id: '', project_zone_id: '', name: '百分比合法', amount: '', rate: '12.3456%', day: '', status: '' },
    { rowId: 'prec_4', project_id: '', project_zone_id: '', name: '边界合法', amount: 1234567890.1234, rate: '', day: '', status: '' },
  ];
  gridRef.value?.setData(rows);
  log.value = 'setData → 位宽用例已写入；录入过程不应标红，点 validateRows 后第 1、2 行报错，第 3、4 行通过';
};
</script>

<style lang="less" scoped>
.bfg-demo {
  display: flex;
  flex-direction: column;
  gap: 8px;
  height: calc(100vh - 120px);
  min-height: 420px;
  padding: 12px;
  box-sizing: border-box;
}

.demo-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  padding: 8px 10px;
  border: 1px solid var(--el-border-color-lighter, #ebeef5);
  border-radius: 6px;
  background: var(--el-bg-color, #fff);
}

.grp {
  font-size: 12px;
  color: var(--el-text-color-secondary, #909399);
}

.sep {
  width: 1px;
  height: 18px;
  background: var(--el-border-color-lighter, #ebeef5);
  margin: 0 4px;
}

.btn {
  height: 26px;
  padding: 0 10px;
  border: 1px solid var(--el-border-color, #dcdfe6);
  border-radius: 4px;
  background: var(--el-bg-color, #fff);
  color: var(--el-text-color-regular, #606266);
  font-size: 12px;
  cursor: pointer;

  &.active {
    border-color: var(--el-color-primary, #409eff);
    color: var(--el-color-primary, #409eff);
    background: var(--el-color-primary-light-9, #ecf5ff);
  }
}

.chk {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 12px;
  color: var(--el-text-color-regular, #606266);
}

.demo-grid {
  flex: 1;
  min-height: 0;
  border: 1px solid var(--el-border-color-lighter, #ebeef5);
  border-radius: 6px;
  overflow: hidden;
}

.demo-log {
  height: 96px;
  margin: 0;
  padding: 8px 10px;
  overflow: auto;
  border-radius: 6px;
  background: #1f2430;
  color: #c8d0dc;
  font-size: 12px;
  line-height: 18px;
}
</style>
