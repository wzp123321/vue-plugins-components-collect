// BI 填报表格公共组件入口
// ============================================================================
// 一个组件覆盖查看 / 设计 / 填报三形态：宿主传 columns + mode/editable/structureEditable，
// 通过 ref 调用 FillGridApi 完成取列、取数、回填、校验与形态切换。
// ============================================================================
import BiFillGrid from './src/bi-fill-grid.vue';

export { BiFillGrid };
export default BiFillGrid;

export * from './types';

export {
  DEFAULT_COLS,
  DEFAULT_DATA_ROWS,
  HEADER_ROW,
  MAX_OPTION_COUNT,
  OPTION_CODE_PATTERN,
  SHEET_COLUMN_COUNT,
  makeEmptyRecord,
  optionCodeOfName,
  optionNameOfCode,
  recordIsEmpty,
  toColDefs,
  toFillColumns,
} from './src/utils/schema';
export type { ColDef, EntryRecord } from './src/utils/schema';
