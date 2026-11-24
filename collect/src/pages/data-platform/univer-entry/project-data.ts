// 项目 / 项目分区选择：值契约 + 选择弹框的数据源（mock）
// ============================================================================
// 本文件职责（与 region-data.ts 同构）：
//   1. 定义项目 / 项目分区单元格存的结构化对象，字段名按需求文档：
//        项目     → project__id / project__code / project__name
//        项目分区 → project_zone_id / project_zone_code / project_zone_name
//   2. 提供两棵独立的选择树（不联动），供弹框单选；
//   3. 提供按名反查，供导入 Excel / 批量填充把名称还原成结构化对象。
//
// 单元格里的存法（与院区一致）：
//   { v: 名称, custom: { ...业务字段 } }
// `v` 是字符串，直接走 Univer 原生文本渲染（字体、暗色反色、筛选、排序、复制粘贴全部自动兼容）；
// `custom` 存业务字段，提交 / 导出时直接取它，不用再按名字反查。
//
// 真实项目把两棵树换成接口返回即可，其余逻辑不用动。
// ============================================================================

/** 项目单元格值（字段名与后端对齐，双下划线是约定） */
export interface ProjectValue {
  project__id: string;
  project__code: string;
  project__name: string;
}

/** 项目分区单元格值 */
export interface ProjectZoneValue {
  project_zone_id: string;
  project_zone_code: string;
  project_zone_name: string;
}

/** 任一选择器的值 */
export type PickerValue = ProjectValue | ProjectZoneValue;

/** 选择器类型：项目 / 项目分区 */
export type PickerType = 'project' | 'projectZone';

/** 树节点：带 children 的是分组（不可选），叶子才是可选实体 */
export interface PickerNode {
  id: string;
  code: string;
  name: string;
  children?: PickerNode[];
}

/** 选择器的元信息：业务字段名 + 弹框文案，一处配置两边复用 */
export interface PickerMeta {
  /** 值对象里存 id 的字段名 */
  idKey: string;
  /** 值对象里存编码的字段名 */
  codeKey: string;
  /** 值对象里存名称的字段名 */
  nameKey: string;
  dialogTitle: string;
  dialogDesc: string;
  searchPlaceholder: string;
  emptyText: string;
  currentLabel: string;
  /** 弹「确定」时的必选提示 */
  requiredHint: string;
}

export const PICKER_META: Record<PickerType, PickerMeta> = {
  project: {
    idKey: 'project__id',
    codeKey: 'project__code',
    nameKey: 'project__name',
    dialogTitle: '选择项目',
    dialogDesc: '单选一个项目 · 回填名称，同时保存项目 id 与编码',
    searchPlaceholder: '搜索项目名称 / 编码',
    emptyText: '没有匹配的项目',
    currentLabel: '已选项目',
    requiredHint: '请先选择一个项目',
  },
  projectZone: {
    idKey: 'project_zone_id',
    codeKey: 'project_zone_code',
    nameKey: 'project_zone_name',
    dialogTitle: '选择项目分区',
    dialogDesc: '单选一个项目分区 · 回填名称，同时保存分区 id 与编码',
    searchPlaceholder: '搜索分区名称 / 编码',
    emptyText: '没有匹配的项目分区',
    currentLabel: '已选分区',
    requiredHint: '请先选择一个项目分区',
  },
};

/** 项目树：区域 → 项目（分组不可选，叶子可选） */
export const PROJECT_TREE: PickerNode[] = [
  {
    id: 'grp-north', code: 'GRP-N', name: '北方区域',
    children: [
      { id: 'p-bj-01', code: 'PRJ-BJ-001', name: '北京总部基地' },
      { id: 'p-bj-02', code: 'PRJ-BJ-002', name: '北京亦庄数据中心' },
      { id: 'p-tj-01', code: 'PRJ-TJ-001', name: '天津滨海项目' },
      { id: 'p-jn-01', code: 'PRJ-JN-001', name: '济南综合能源站' },
    ],
  },
  {
    id: 'grp-east', code: 'GRP-E', name: '华东区域',
    children: [
      { id: 'p-sh-01', code: 'PRJ-SH-001', name: '上海张江科技园' },
      { id: 'p-sh-02', code: 'PRJ-SH-002', name: '上海临港园区' },
      { id: 'p-hz-01', code: 'PRJ-HZ-001', name: '杭州西溪园区' },
      { id: 'p-nj-01', code: 'PRJ-NJ-001', name: '南京江北项目' },
      { id: 'p-sz-01', code: 'PRJ-SZ-001', name: '苏州工业园项目' },
    ],
  },
  {
    id: 'grp-south', code: 'GRP-S', name: '华南区域',
    children: [
      { id: 'p-gz-01', code: 'PRJ-GZ-001', name: '广州科学城项目' },
      { id: 'p-sz-02', code: 'PRJ-SZ-002', name: '深圳前海项目' },
      { id: 'p-dg-01', code: 'PRJ-DG-001', name: '东莞松山湖项目' },
    ],
  },
  {
    id: 'grp-west', code: 'GRP-W', name: '西部区域',
    children: [
      { id: 'p-cd-01', code: 'PRJ-CD-001', name: '成都天府项目' },
      { id: 'p-cq-01', code: 'PRJ-CQ-001', name: '重庆两江项目' },
      { id: 'p-xa-01', code: 'PRJ-XA-001', name: '西安高新项目' },
    ],
  },
];

/** 项目分区树：园区 → 分区（独立一棵树，不按项目联动） */
export const PROJECT_ZONE_TREE: PickerNode[] = [
  {
    id: 'zone-a', code: 'ZN-A', name: 'A 区',
    children: [
      { id: 'z-a-01', code: 'ZN-A-01', name: 'A1 生产区' },
      { id: 'z-a-02', code: 'ZN-A-02', name: 'A2 仓储区' },
      { id: 'z-a-03', code: 'ZN-A-03', name: 'A3 办公区' },
    ],
  },
  {
    id: 'zone-b', code: 'ZN-B', name: 'B 区',
    children: [
      { id: 'z-b-01', code: 'ZN-B-01', name: 'B1 制冷站' },
      { id: 'z-b-02', code: 'ZN-B-02', name: 'B2 配电房' },
      { id: 'z-b-03', code: 'ZN-B-03', name: 'B3 动力中心' },
    ],
  },
  {
    id: 'zone-c', code: 'ZN-C', name: 'C 区',
    children: [
      { id: 'z-c-01', code: 'ZN-C-01', name: 'C1 综合楼' },
      { id: 'z-c-02', code: 'ZN-C-02', name: 'C2 附属用房' },
    ],
  },
];

/** 每种选择器对应的树 */
export const PICKER_TREES: Record<PickerType, PickerNode[]> = {
  project: PROJECT_TREE,
  projectZone: PROJECT_ZONE_TREE,
};

/** 摊平所有可选叶子节点 */
export const pickerLeaves = (type: PickerType): PickerNode[] => {
  const out: PickerNode[] = [];
  const walk = (nodes: PickerNode[]) => {
    nodes.forEach((n) => {
      if (n.children?.length) walk(n.children);
      else out.push(n);
    });
  };
  walk(PICKER_TREES[type]);
  return out;
};

/** 值对象 → 朴素键值对：读写、拷贝、序列化都走它，避免到处写 Record 断言 */
export const pickerPlain = (v: unknown): Record<string, string> => {
  const out: Record<string, string> = {};
  if (v && typeof v === 'object' && !Array.isArray(v)) {
    Object.entries(v as Record<string, unknown>).forEach(([k, val]) => {
      if (typeof val === 'string') out[k] = val;
    });
  }
  return out;
};

/** 树节点 → 单元格值对象（按类型映射到各自的业务字段名） */
export const pickerNodeValue = (type: PickerType, node: PickerNode): PickerValue => {
  const meta = PICKER_META[type];
  const out: Record<string, string> = {
    [meta.idKey]: node.id,
    [meta.codeKey]: node.code,
    [meta.nameKey]: node.name,
  };
  return out as unknown as PickerValue;
};

/** 判定一个值是不是该类型的结构化对象（渲染 / 校验 / 导出共用） */
export const isPickerValue = (type: PickerType, v: unknown): v is PickerValue => {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return false;
  return typeof (v as Record<string, unknown>)[PICKER_META[type].nameKey] === 'string';
};

/** 取展示名：值对象 → 名称；标量原样转字符串 */
export const pickerNameOf = (type: PickerType, v: unknown): string => {
  if (isPickerValue(type, v)) return pickerPlain(v)[PICKER_META[type].nameKey] ?? '';
  if (v === null || v === undefined) return '';
  return String(v).trim();
};

/** 按名称精确反查（导入 Excel / 批量填充用；同名取第一个，查不到返回 null） */
export const findPickerLeafByName = (type: PickerType, name: unknown): PickerValue | null => {
  const key = String(name ?? '').trim();
  if (!key) return null;
  const hit = pickerLeaves(type).find((n) => n.name === key);
  return hit ? pickerNodeValue(type, hit) : null;
};
