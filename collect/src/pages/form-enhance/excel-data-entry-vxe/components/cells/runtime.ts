// vxe 渲染管线桥：筛选面板在 vxe 弹层内，拿不到页面装配的 core。
// 因为弹层不受 Vue 组件树管辖，用模块级可变对象做单向数据桥：core 把筛选/排序/数据
// 的读写入口写进来，面板重绘时读最新值。
//
// 协作模块：
//   - useGridCore：把 columnFilters / 全量行 / 排序读写挂进来；
//   - ./FilterPanel.vue：读回显、读候选值、点排序与确认/清除时回调。

export interface RTRow {
  [field: string]: any;
}

export const RT: {
  /** 当前生效的列筛选（core.columnFilters 的引用），供筛选面板回显——面板在 vxe 弹层里，拿不到 core */
  filters: Record<string, string[]>;
  /** 全量行数据源（core.allRows），筛选面板取该列唯一值用 */
  rows?: () => RTRow[];
  /** 筛选面板排序按钮：单字段升降序（order 传 '' 表示清除该列排序） */
  applySort?: (field: string, order: 'asc' | 'desc' | '') => void;
  /** 读当前多列排序列表（面板按钮 active 态用） */
  getSort?: () => { field: string; order: 'asc' | 'desc' }[];
} = {
  filters: {},
};
