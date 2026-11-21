/**
 * 报表展示 —— 共享筛选状态（模块级单例）
 * ============================================================================
 * 工具条的园区 / 月份 / 用电类型筛选、下钻、密度都放这里，所有报表单元订阅同一份
 * computed，实现「一处筛选、全表联动」：点交叉表行或图文柱 → drillPark →
 * 六类单元一起收敛到该园区。数据口径仍来自 mock.ts，本文件只做状态与派生。
 */
import { computed, reactive } from 'vue';
import {
  ENERGY_TYPES,
  MONTHS,
  PARKS,
  REPORT_ROWS,
  buildComplexRows,
  buildCrossTable,
  buildDetailRows,
  buildEnergyShare,
  buildGroupTable,
  buildLoadRate,
  buildMonthSummary,
  buildMom,
  buildParkSummary,
  buildPeakPark,
  buildTotalYoy,
  fmtWan,
  sumKwh,
} from './mock';

export type Density = 'comfortable' | 'compact';

interface FilterState {
  /** 选中的园区，空数组 = 全部 */
  parks: string[];
  /** 选中的月份，空数组 = 全部 */
  months: string[];
  /** 选中的用电类型，空数组 = 全部 */
  energyTypes: string[];
  /** 下钻园区（优先级高于 parks 多选），'' = 未下钻 */
  drillPark: string;
  density: Density;
}

const state = reactive<FilterState>({
  parks: [],
  months: [],
  energyTypes: [],
  drillPark: '',
  density: 'comfortable',
});

const activeParks = computed(() => {
  if (state.drillPark) return [state.drillPark];
  return state.parks.length ? state.parks : PARKS;
});
const activeMonths = computed(() => (state.months.length ? state.months : MONTHS));
const activeEnergyTypes = computed(() => (state.energyTypes.length ? state.energyTypes : ENERGY_TYPES));

const filteredRows = computed(() =>
  REPORT_ROWS.filter(
    (row) =>
      activeParks.value.includes(row.park) &&
      activeMonths.value.includes(row.month) &&
      activeEnergyTypes.value.includes(row.energyType),
  ),
);

/** 仅按月份 / 用电类型过滤、不按园区过滤的行：供柱图始终展示全园区对比 */
const rowsAcrossParks = computed(() =>
  REPORT_ROWS.filter(
    (row) => activeMonths.value.includes(row.month) && activeEnergyTypes.value.includes(row.energyType),
  ),
);
const chartParks = computed(() => buildParkSummary(rowsAcrossParks.value, PARKS));

const crossTable = computed(() => buildCrossTable(filteredRows.value, activeMonths.value, activeParks.value));
const groupTable = computed(() => buildGroupTable(filteredRows.value, activeMonths.value, activeParks.value));
const detailRows = computed(() => buildDetailRows(filteredRows.value));
const complexRows = computed(() => buildComplexRows(filteredRows.value, activeMonths.value, activeParks.value));
const monthSummary = computed(() => buildMonthSummary(filteredRows.value, activeMonths.value));
const parkSummary = computed(() => buildParkSummary(filteredRows.value, activeParks.value));
const energyShare = computed(() => buildEnergyShare(filteredRows.value));
const loadRate = computed(() => buildLoadRate(filteredRows.value, activeParks.value.length, activeMonths.value.length));

const totalKwh = computed(() => sumKwh(filteredRows.value));
const totalYoy = computed(() => buildTotalYoy(filteredRows.value));
const mom = computed(() => buildMom(monthSummary.value));
const peakPark = computed(() => buildPeakPark(parkSummary.value));

/** 是否处于「已筛非全量」状态，用于工具条显示清除入口 */
const isFiltered = computed(
  () => Boolean(state.drillPark) || state.parks.length > 0 || state.months.length > 0 || state.energyTypes.length > 0,
);

/** 下钻到某园区；再次点同一园区则取消，回到全部 */
const toggleDrillPark = (park: string) => {
  state.drillPark = state.drillPark === park ? '' : park;
};

/** 清除全部筛选与下钻 */
const clearAll = () => {
  state.parks = [];
  state.months = [];
  state.energyTypes = [];
  state.drillPark = '';
};

/** 当前视图导出 CSV（带 BOM，Excel 打开不乱码） */
const exportCsv = () => {
  const header = ['月份', '园区', '台区', '用电类型', '售电量(kWh)', '同比(%)'];
  const lines = filteredRows.value.map((row) =>
    [row.month, row.park, row.transformer, row.energyType, row.kwh, row.yoy].join(','),
  );
  const blob = new Blob([`\uFEFF${[header.join(','), ...lines].join('\n')}`], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `售电报表_${new Date().toISOString().slice(0, 10)}.csv`;
  link.click();
  URL.revokeObjectURL(url);
};

/** 打印当前视图 */
const print = () => window.print();

/** 顶部概览文案（随筛选变化） */
const overview = computed(() => [
  { label: '售电量', value: fmtWan(totalKwh.value).replace(' 万', ''), unit: '万 kWh', delta: totalYoy.value },
  { label: '环比', value: mom.value.toFixed(1), unit: '%', delta: mom.value },
  { label: '峰值园区', value: peakPark.value.park, unit: fmtWan(peakPark.value.kwh), delta: peakPark.value.yoy },
  { label: '负荷率', value: loadRate.value.toFixed(1), unit: '%', delta: undefined as number | undefined },
]);

export const useReportFilter = () => ({
  state,
  activeParks,
  activeMonths,
  activeEnergyTypes,
  filteredRows,
  crossTable,
  groupTable,
  detailRows,
  complexRows,
  monthSummary,
  parkSummary,
  chartParks,
  energyShare,
  loadRate,
  totalKwh,
  totalYoy,
  mom,
  peakPark,
  isFiltered,
  overview,
  toggleDrillPark,
  clearAll,
  exportCsv,
  print,
});
