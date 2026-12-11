/**
 * 数据指标口径管理 —— 类型声明 + 请求层
 * ============================================================================
 * 本文件职责：
 *   1. 声明「指标口径管理」用到的全部类型（指标、维度、试算参数与结果）。
 *   2. 提供三个数据访问函数：fetchMetrics / fetchMetricDetail / queryMetric。
 *
 * 当前仓库是纯前端演示工程，没有后端，故三个函数内部走本地 mock（Promise + 延时模拟网络）。
 * ⚠️ 接入真实后端时，只需把函数体内注释标注的位置换成 axios 请求即可，调用方（hooks / 组件）无需改动。
 *    本仓库请求封装位于 src/services/request.ts（已注册 axios 拦截器），可直接 `import axios from 'axios'` 使用。
 * ============================================================================
 */

/** 指标类型：原子指标 / 派生指标 / 复合指标 */
export type MetricKind = 'atomic' | 'derived' | 'compound';

/** 指标上线状态 */
export type MetricStatus = 'online' | 'draft' | 'offline';

/** 指标可用维度 */
export interface MetricDimension {
  /** 维度英文标识，试算参数与结果列 key 使用它 */
  key: string;
  /** 维度中文名 */
  label: string;
  /** 维度层级路径，从祖先到自身，如 园区→台区→表计 */
  hierarchy?: string[];
}

/** 指标列表项（列表展示用的轻量结构） */
export interface MetricItem {
  id: string;
  /** 指标编码（全局唯一） */
  code: string;
  /** 指标名称 */
  name: string;
  /** 主题域（所属业务分类） */
  domain: string;
  kind: MetricKind;
  status: MetricStatus;
  /** 计量单位 */
  unit: string;
  /** 小数精度（展示位数） */
  precision: number;
  /** 责任人 */
  owner: string;
  /** 口径版本号 */
  version: string;
  /** 最近更新时间 */
  updateTime: string;
}

/** 指标详情（在列表项基础上补充口径信息） */
export interface MetricDetail extends MetricItem {
  /** 指标同义词/别名，供搜索与 AI 问数识别不同叫法 */
  synonyms?: string[];
  /** 业务定义 */
  definition: string;
  /** 计算口径表达式 */
  expr: string;
  /** 引用的指标 code 列表（显式血缘，避免从 expr 文本解析）；可选以兼容存量调用方 */
  refMetrics?: string[];
  /** 来源物理表 */
  sourceTable: string;
  /** 来源字段 */
  sourceField: string;
  /** 可用维度 */
  dimensions: MetricDimension[];
  /** 标签 */
  tags: string[];
  /** 口径说明 */
  description: string;
  /** 演示用基准值（仅本地 mock 试算时用于生成结果，真实后端无此字段） */
  sampleValue: number;
}

/** 试算查询参数 */
export interface MetricQueryParams {
  metricId: string;
  /** 勾选的维度 key 列表 */
  dimensions: string[];
  /** 统计区间（可选） */
  dateRange: [string, string] | null;
}

/** 试算结果列 */
export interface MetricResultColumn {
  key: string;
  label: string;
}

/** 试算结果 */
export interface MetricQueryResult {
  columns: MetricResultColumn[];
  rows: Record<string, string | number>[];
  /** 耗时（毫秒，演示用） */
  elapsedMs: number;
}

/** 类型 / 状态的中文文案，多处展示复用 */
export const metricKindLabel: Record<MetricKind, string> = {
  atomic: '原子指标',
  derived: '派生指标',
  compound: '复合指标',
};

export const metricStatusLabel: Record<MetricStatus, string> = {
  online: '已上线',
  draft: '草稿',
  offline: '已下线',
};

export const metricStatusTagType: Record<MetricStatus, 'success' | 'info' | 'warning'> = {
  online: 'success',
  draft: 'warning',
  offline: 'info',
};

/** 维度字典：维度的中文名与取值集合（mock 试算按此生成结果行） */
export const METRIC_DIMENSIONS: MetricDimension[] = [
  { key: 'date', label: '统计月份', hierarchy: ['年', '季度', '月份'] },
  { key: 'region', label: '园区', hierarchy: ['园区', '台区', '表计'] },
  { key: 'transformer', label: '台区', hierarchy: ['园区', '台区', '表计'] },
  { key: 'energyType', label: '用电类型' },
  { key: 'customerType', label: '客户类型' },
  { key: 'voltage', label: '电压等级' },
];

const DIMENSION_MEMBERS: Record<string, string[]> = {
  date: ['2026-08', '2026-09', '2026-10'],
  region: ['总部园区', '上海园区', '深圳园区', '成都基地'],
  transformer: ['1#配变', '2#配变', '3#配变'],
  energyType: ['照明用电', '动力用电', '空调用电'],
  customerType: ['商业', '办公', '工业'],
  voltage: ['220V', '380V', '10kV'],
};

const dimensionLabel = (key: string): string => METRIC_DIMENSIONS.find((d) => d.key === key)?.label ?? key;

/** mock 指标明细数据（演示用，含口径与维度） */
const mockMetricDetails: MetricDetail[] = [
  {
    id: 'm-1',
    code: 'MTR_ENERGY_DAILY',
    synonyms: ['售电量', '正向有功电量', '日用电量'],
    name: '日售电量',
    domain: '电量电费',
    kind: 'atomic',
    status: 'online',
    unit: 'kWh',
    precision: 2,
    owner: '张伟',
    version: 'v1.3.0',
    updateTime: '2026-10-12 09:20',
    definition: '统计口径下所有计量点在统计周期内的正向有功总电量之和。',
    expr: 'SUM(dwd_meter_read_d.daily_forward_kwh)',
    sourceTable: 'dwd_meter_read_d',
    sourceField: 'daily_forward_kwh',
    dimensions: [
      { key: 'date', label: '统计月份', hierarchy: ['年', '季度', '月份'] },
      { key: 'region', label: '园区', hierarchy: ['园区', '台区', '表计'] },
      { key: 'transformer', label: '台区', hierarchy: ['园区', '台区', '表计'] },
      { key: 'energyType', label: '用电类型' },
    ],
    tags: ['电量', '核心', '日更'],
    description: '按自然日汇聚计量点正向有功总电量；跨月统计时按月汇总后再相加，避免区间重叠重复计数。',
    sampleValue: 128000,
  },
  {
    id: 'm-2',
    code: 'MTR_ENERGY_TOTAL',
    synonyms: ['总售电量', '累计电量'],
    name: '累计售电量',
    domain: '电量电费',
    kind: 'derived',
    status: 'online',
    unit: 'kWh',
    precision: 2,
    owner: '张伟',
    version: 'v1.1.2',
    updateTime: '2026-10-10 15:40',
    definition: '统计区间内日售电量按维度累计求和。',
    expr: 'SUM([MTR_ENERGY_DAILY]) OVER(统计区间)',
    refMetrics: ['MTR_ENERGY_DAILY'],
    sourceTable: 'dws_meter_read_m',
    sourceField: 'sold_kwh',
    dimensions: [
      { key: 'date', label: '统计月份', hierarchy: ['年', '季度', '月份'] },
      { key: 'region', label: '园区', hierarchy: ['园区', '台区', '表计'] },
    ],
    tags: ['电量', '派生'],
    description: '派生自「日售电量」，继承其过滤条件与维度；区间起止由试算面板选择。',
    sampleValue: 3800000,
  },
  {
    id: 'm-3',
    code: 'MTR_LINE_LOSS_RATE',
    synonyms: ['线损率', '台区损耗率'],
    name: '台区线损率',
    domain: '线损分析',
    kind: 'compound',
    status: 'online',
    unit: '%',
    precision: 2,
    owner: '李娜',
    version: 'v2.0.1',
    updateTime: '2026-10-15 11:05',
    definition: '台区供电量与售电量之差占供电量的比重，反映配电网损耗水平。',
    expr: '([MTR_SUPPLY_ENERGY] - [MTR_ENERGY_DAILY]) / [MTR_SUPPLY_ENERGY] * 100',
    refMetrics: ['MTR_SUPPLY_ENERGY', 'MTR_ENERGY_DAILY'],
    sourceTable: 'dws_transformer_energy_m',
    sourceField: 'supply_kwh, sold_kwh',
    dimensions: [
      { key: 'date', label: '统计月份', hierarchy: ['年', '季度', '月份'] },
      { key: 'region', label: '园区', hierarchy: ['园区', '台区', '表计'] },
      { key: 'transformer', label: '台区', hierarchy: ['园区', '台区', '表计'] },
    ],
    tags: ['线损', '复合'],
    description: '供电量为台区关口表电量，售电量为台区下所有计量点电量；供电量为 0 时结果置空而非报错。',
    sampleValue: 4.2,
  },
  {
    id: 'm-4',
    code: 'MTR_AVG_LOAD',
    synonyms: ['平均功率', '日均负荷'],
    name: '平均负荷',
    domain: '负荷分析',
    kind: 'compound',
    status: 'draft',
    unit: 'kW',
    precision: 2,
    owner: '王强',
    version: 'v0.9.0',
    updateTime: '2026-10-16 17:30',
    definition: '统计区间内平均每小时的有功功率。',
    expr: '[MTR_ENERGY_TOTAL] / (统计天数 * 24)',
    refMetrics: ['MTR_ENERGY_TOTAL'],
    sourceTable: 'dws_meter_read_m',
    sourceField: 'sold_kwh',
    dimensions: [
      { key: 'date', label: '统计月份', hierarchy: ['年', '季度', '月份'] },
      { key: 'region', label: '园区', hierarchy: ['园区', '台区', '表计'] },
      { key: 'transformer', label: '台区', hierarchy: ['园区', '台区', '表计'] },
    ],
    tags: ['负荷', '草稿'],
    description: '口径待评审：是否剔除停电日、是否按实际运行小时数折算，尚需业务确认。',
    sampleValue: 5300,
  },
  {
    id: 'm-5',
    code: 'MTR_ENERGY_PER_HOUSEHOLD',
    synonyms: ['每户电量', '户均电量'],
    name: '户均用电量',
    domain: '客户分析',
    kind: 'derived',
    status: 'online',
    unit: 'kWh/户',
    precision: 1,
    owner: '李娜',
    version: 'v1.0.0',
    updateTime: '2026-10-09 10:10',
    definition: '统计区间内售电量与有效用户户数之比。',
    expr: '[MTR_ENERGY_TOTAL] / [MTR_CUSTOMER_COUNT]',
    refMetrics: ['MTR_ENERGY_TOTAL', 'MTR_CUSTOMER_COUNT'],
    sourceTable: 'dws_customer_energy_m',
    sourceField: 'sold_kwh, customer_id',
    dimensions: [
      { key: 'date', label: '统计月份', hierarchy: ['年', '季度', '月份'] },
      { key: 'region', label: '园区', hierarchy: ['园区', '台区', '表计'] },
      { key: 'customerType', label: '客户类型' },
    ],
    tags: ['客户', '派生'],
    description: '有效用户指区间内存在抄表记录的用户；销户用户不计入分母。',
    sampleValue: 420,
  },
  {
    id: 'm-6',
    code: 'MTR_FEE_RECOVERY_RATE',
    synonyms: ['回收率', '电费收缴率'],
    name: '电费回收率',
    domain: '电费管理',
    kind: 'compound',
    status: 'offline',
    unit: '%',
    precision: 2,
    owner: '周敏',
    version: 'v1.4.5',
    updateTime: '2026-09-28 08:45',
    definition: '实收电费占应收电费的比重，反映电费回收情况。',
    expr: '[MTR_FEE_PAID] / [MTR_FEE_RECEIVABLE] * 100',
    refMetrics: ['MTR_FEE_PAID', 'MTR_FEE_RECEIVABLE'],
    sourceTable: 'dws_fee_settle_m',
    sourceField: 'paid_amount, receivable_amount',
    dimensions: [
      { key: 'date', label: '统计月份', hierarchy: ['年', '季度', '月份'] },
      { key: 'region', label: '园区', hierarchy: ['园区', '台区', '表计'] },
      { key: 'customerType', label: '客户类型' },
      { key: 'voltage', label: '电压等级' },
    ],
    tags: ['电费', '复合'],
    description: '因结算规则调整已下线，新口径见 v2 版本；此处保留用于历史数据回溯。',
    sampleValue: 97.5,
  },
  {
    id: 'm-7',
    code: 'MTR_SALES_YOY',
    synonyms: ['同比增电量', '售电同比'],
    name: '售电量同比增量',
    domain: '电量电费',
    kind: 'derived',
    status: 'online',
    unit: 'kWh',
    precision: 2,
    owner: '张伟',
    version: 'v1.0.0',
    updateTime: '2026-10-18 14:20',
    definition: '本期累计售电量与上年同期累计售电量之差，衡量售电规模同比增长的绝对量。',
    expr: '[MTR_ENERGY_TOTAL] - [MTR_ENERGY_TOTAL]@同期',
    refMetrics: ['MTR_ENERGY_TOTAL'],
    sourceTable: 'dws_meter_read_m',
    sourceField: 'sold_kwh',
    dimensions: [
      { key: 'date', label: '统计月份', hierarchy: ['年', '季度', '月份'] },
      { key: 'region', label: '园区', hierarchy: ['园区', '台区', '表计'] },
    ],
    tags: ['电量', '同比', '派生'],
    description: '同期口径由上期映射规则自动对齐；上年同期数据缺失时结果置空，不按 0 处理。',
    sampleValue: 420000,
  },
  {
    id: 'm-8',
    code: 'MTR_LOSS_HEALTH',
    synonyms: ['线损健康度', '台区健康分'],
    name: '台区线损率健康度',
    domain: '线损分析',
    kind: 'compound',
    status: 'draft',
    unit: '%',
    precision: 2,
    owner: '李娜',
    version: 'v0.8.0',
    updateTime: '2026-10-19 09:30',
    definition: '综合台区线损率水平与售电量同比增量，衡量台区线损治理的健康程度。',
    expr: '100 - [MTR_LINE_LOSS_RATE] * 10 + [MTR_SALES_YOY] / 10000',
    refMetrics: ['MTR_LINE_LOSS_RATE', 'MTR_SALES_YOY'],
    sourceTable: 'dws_transformer_energy_m',
    sourceField: 'supply_kwh, sold_kwh',
    dimensions: [
      { key: 'date', label: '统计月份', hierarchy: ['年', '季度', '月份'] },
      { key: 'region', label: '园区', hierarchy: ['园区', '台区', '表计'] },
      { key: 'transformer', label: '台区', hierarchy: ['园区', '台区', '表计'] },
    ],
    tags: ['线损', '健康度', '复合'],
    description: '评分权重待业务评审；当前以线损率为主、售电量增量为辅做线性合成，仅用于演示三级血缘传递。',
    sampleValue: 82.6,
  },
  // 电费链：应收/实收 → 电费回收率 → 电费风险指数
  {
    id: 'm-9',
    code: 'MTR_FEE_RECEIVABLE',
    synonyms: ['应收电费额', '应收账单金额'],
    name: '应收电费',
    domain: '电费管理',
    kind: 'atomic',
    status: 'online',
    unit: '元',
    precision: 2,
    owner: '周敏',
    version: 'v1.0.0',
    updateTime: '2026-10-20 10:05',
    definition: '统计周期内按结算规则生成、应向客户收取的电费总额。',
    expr: 'SUM(dws_fee_settle_m.receivable_amount)',
    sourceTable: 'dws_fee_settle_m',
    sourceField: 'receivable_amount',
    dimensions: [
      { key: 'date', label: '统计月份', hierarchy: ['年', '季度', '月份'] },
      { key: 'region', label: '园区', hierarchy: ['园区', '台区', '表计'] },
      { key: 'customerType', label: '客户类型' },
    ],
    tags: ['电费', '应收', '原子'],
    description: '以账单出账口径统计，不含违约金；退补电费按冲正后净额计入。',
    sampleValue: 12500000,
  },
  {
    id: 'm-10',
    code: 'MTR_FEE_PAID',
    synonyms: ['实收电费额', '到账电费'],
    name: '实收电费',
    domain: '电费管理',
    kind: 'atomic',
    status: 'online',
    unit: '元',
    precision: 2,
    owner: '周敏',
    version: 'v1.0.1',
    updateTime: '2026-10-20 10:18',
    definition: '统计周期内实际到账的电费金额，含冲正后的净收款。',
    expr: 'SUM(dws_fee_settle_m.paid_amount)',
    sourceTable: 'dws_fee_settle_m',
    sourceField: 'paid_amount',
    dimensions: [
      { key: 'date', label: '统计月份', hierarchy: ['年', '季度', '月份'] },
      { key: 'region', label: '园区', hierarchy: ['园区', '台区', '表计'] },
      { key: 'customerType', label: '客户类型' },
    ],
    tags: ['电费', '实收', '原子'],
    description: '以资金到账时间为准，预收电费在账单核销时计入对应统计月。',
    sampleValue: 12180000,
  },
  {
    id: 'm-11',
    code: 'MTR_FEE_RISK',
    synonyms: ['欠费风险', '电费风险分'],
    name: '电费风险指数',
    domain: '运营分析',
    kind: 'compound',
    status: 'draft',
    unit: '%',
    precision: 2,
    owner: '周敏',
    version: 'v0.5.0',
    updateTime: '2026-10-21 16:40',
    definition: '以电费回收率的缺口衡量电费欠费风险水平，数值越高风险越大。',
    expr: '100 - [MTR_FEE_RECOVERY_RATE]',
    refMetrics: ['MTR_FEE_RECOVERY_RATE'],
    sourceTable: 'dws_fee_settle_m',
    sourceField: 'paid_amount, receivable_amount',
    dimensions: [
      { key: 'date', label: '统计月份', hierarchy: ['年', '季度', '月份'] },
      { key: 'region', label: '园区', hierarchy: ['园区', '台区', '表计'] },
      { key: 'customerType', label: '客户类型' },
    ],
    tags: ['电费', '风险', '运营', '复合'],
    description: '当前用 100 减回收率做线性映射，后续拟叠加欠费账龄权重；草稿态仅供演示。',
    sampleValue: 2.5,
  },
  // 负荷链：峰/谷负荷 → 平均负荷 → 负荷率、峰谷差
  {
    id: 'm-12',
    code: 'MTR_LOAD_PEAK',
    synonyms: ['最高负荷', '最大需量'],
    name: '最大负荷',
    domain: '负荷分析',
    kind: 'atomic',
    status: 'online',
    unit: 'kW',
    precision: 2,
    owner: '王强',
    version: 'v1.2.0',
    updateTime: '2026-10-22 09:10',
    definition: '统计周期内所有采样点中有功功率的最大值。',
    expr: 'MAX(dws_load_profile_m.peak_kw)',
    sourceTable: 'dws_load_profile_m',
    sourceField: 'peak_kw',
    dimensions: [
      { key: 'date', label: '统计月份', hierarchy: ['年', '季度', '月份'] },
      { key: 'region', label: '园区', hierarchy: ['园区', '台区', '表计'] },
      { key: 'transformer', label: '台区', hierarchy: ['园区', '台区', '表计'] },
    ],
    tags: ['负荷', '峰值', '原子'],
    description: '按 15 分钟粒度采样取月内最大值；采样缺失的日期不参与极值计算。',
    sampleValue: 8200,
  },
  {
    id: 'm-13',
    code: 'MTR_LOAD_VALLEY',
    synonyms: ['最低负荷', '谷段负荷'],
    name: '最小负荷',
    domain: '负荷分析',
    kind: 'atomic',
    status: 'online',
    unit: 'kW',
    precision: 2,
    owner: '王强',
    version: 'v1.2.0',
    updateTime: '2026-10-22 09:15',
    definition: '统计周期内所有采样点中有功功率的最小值。',
    expr: 'MIN(dws_load_profile_m.valley_kw)',
    sourceTable: 'dws_load_profile_m',
    sourceField: 'valley_kw',
    dimensions: [
      { key: 'date', label: '统计月份', hierarchy: ['年', '季度', '月份'] },
      { key: 'region', label: '园区', hierarchy: ['园区', '台区', '表计'] },
      { key: 'transformer', label: '台区', hierarchy: ['园区', '台区', '表计'] },
    ],
    tags: ['负荷', '谷值', '原子'],
    description: '与最大负荷共用采样口径，停电或通信中断产生的零值需先剔除。',
    sampleValue: 1850,
  },
  {
    id: 'm-14',
    code: 'MTR_LOAD_RATE',
    synonyms: ['负荷利用率', '平均负荷率'],
    name: '负荷率',
    domain: '负荷分析',
    kind: 'compound',
    status: 'online',
    unit: '%',
    precision: 2,
    owner: '王强',
    version: 'v1.0.0',
    updateTime: '2026-10-23 11:20',
    definition: '平均负荷占最大负荷的百分比，反映负荷曲线平稳程度。',
    expr: '[MTR_AVG_LOAD] / [MTR_LOAD_PEAK] * 100',
    refMetrics: ['MTR_AVG_LOAD', 'MTR_LOAD_PEAK'],
    sourceTable: 'dws_load_profile_m',
    sourceField: 'peak_kw, sold_kwh',
    dimensions: [
      { key: 'date', label: '统计月份', hierarchy: ['年', '季度', '月份'] },
      { key: 'region', label: '园区', hierarchy: ['园区', '台区', '表计'] },
      { key: 'transformer', label: '台区', hierarchy: ['园区', '台区', '表计'] },
    ],
    tags: ['负荷', '效率', '复合'],
    description: '平均负荷口径与最大负荷采样口径需保持一致；最大负荷为 0 时结果置空。',
    sampleValue: 64.6,
  },
  {
    id: 'm-15',
    code: 'MTR_PEAK_VALLEY_GAP',
    synonyms: ['峰谷负荷差', '日内负荷差'],
    name: '峰谷差',
    domain: '负荷分析',
    kind: 'compound',
    status: 'online',
    unit: 'kW',
    precision: 2,
    owner: '王强',
    version: 'v1.0.0',
    updateTime: '2026-10-23 11:35',
    definition: '统计周期内最大负荷与最小负荷之差，衡量负荷波动幅度。',
    expr: '[MTR_LOAD_PEAK] - [MTR_LOAD_VALLEY]',
    refMetrics: ['MTR_LOAD_PEAK', 'MTR_LOAD_VALLEY'],
    sourceTable: 'dws_load_profile_m',
    sourceField: 'peak_kw, valley_kw',
    dimensions: [
      { key: 'date', label: '统计月份', hierarchy: ['年', '季度', '月份'] },
      { key: 'region', label: '园区', hierarchy: ['园区', '台区', '表计'] },
      { key: 'transformer', label: '台区', hierarchy: ['园区', '台区', '表计'] },
    ],
    tags: ['负荷', '峰谷差', '复合'],
    description: '峰谷差越大说明调峰压力越高；最小负荷取剔零后的有效采样值。',
    sampleValue: 6350,
  },
  // 客户链：有效用户数 + 累计售电量 → 户均用电量 → 客户渗透率
  {
    id: 'm-16',
    code: 'MTR_CUSTOMER_COUNT',
    synonyms: ['用户数', '在册客户数'],
    name: '有效用户数',
    domain: '客户分析',
    kind: 'atomic',
    status: 'online',
    unit: '户',
    precision: 0,
    owner: '李娜',
    version: 'v1.0.0',
    updateTime: '2026-10-24 14:00',
    definition: '统计区间内存在有效抄表记录或生效合同的客户户数。',
    expr: 'COUNT(DISTINCT dwd_customer_d.customer_id)',
    sourceTable: 'dwd_customer_d',
    sourceField: 'customer_id',
    dimensions: [
      { key: 'date', label: '统计月份', hierarchy: ['年', '季度', '月份'] },
      { key: 'region', label: '园区', hierarchy: ['园区', '台区', '表计'] },
      { key: 'customerType', label: '客户类型' },
    ],
    tags: ['客户', '户数', '原子'],
    description: '同一客户在多个园区有账户时按客户编号去重；销户客户不计入。',
    sampleValue: 9050,
  },
  {
    id: 'm-17',
    code: 'MTR_CUSTOMER_PENETRATION',
    synonyms: ['客户渗透指数', '用电覆盖率'],
    name: '客户渗透率',
    domain: '客户分析',
    kind: 'compound',
    status: 'draft',
    unit: '%',
    precision: 2,
    owner: '李娜',
    version: 'v0.6.0',
    updateTime: '2026-10-24 16:25',
    definition: '户均用电量与有效用户数的相对比值，用于观察客户用电覆盖变化。',
    expr: '[MTR_ENERGY_PER_HOUSEHOLD] / [MTR_CUSTOMER_COUNT] * 100',
    refMetrics: ['MTR_ENERGY_PER_HOUSEHOLD', 'MTR_CUSTOMER_COUNT'],
    sourceTable: 'dws_customer_energy_m',
    sourceField: 'sold_kwh, customer_id',
    dimensions: [
      { key: 'date', label: '统计月份', hierarchy: ['年', '季度', '月份'] },
      { key: 'region', label: '园区', hierarchy: ['园区', '台区', '表计'] },
      { key: 'customerType', label: '客户类型' },
    ],
    tags: ['客户', '渗透率', '复合'],
    description: '当前为演示口径，业务含义待评审；分母为 0 时按空值处理。',
    sampleValue: 4.64,
  },
  // 供电链：供电量 + 日售电量 → 台区线损率 → 线损健康度
  {
    id: 'm-18',
    code: 'MTR_SUPPLY_ENERGY',
    synonyms: ['供电量', '关口供电量'],
    name: '供电量',
    domain: '供电质量',
    kind: 'atomic',
    status: 'online',
    unit: 'kWh',
    precision: 2,
    owner: '李娜',
    version: 'v1.0.0',
    updateTime: '2026-10-25 08:50',
    definition: '台区关口表在统计周期内计量的正向有功供电电量。',
    expr: 'SUM(dws_supply_energy_m.supply_kwh)',
    sourceTable: 'dws_supply_energy_m',
    sourceField: 'supply_kwh',
    dimensions: [
      { key: 'date', label: '统计月份', hierarchy: ['年', '季度', '月份'] },
      { key: 'region', label: '园区', hierarchy: ['园区', '台区', '表计'] },
      { key: 'transformer', label: '台区', hierarchy: ['园区', '台区', '表计'] },
    ],
    tags: ['供电', '关口', '原子'],
    description: '取自台区关口计量点，按月冻结后不再回改；与售电量统计周期需对齐。',
    sampleValue: 133800,
  },
];

/** mock 延时，模拟网络请求耗时 */
const delay = (ms = 300): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

/** 稳定散列：保证同一维度组合每次试算得到相同的演示数值 */
const hashString = (s: string): number => {
  let h = 0;
  for (let i = 0; i < s.length; i += 1) {
    h = (h * 31 + s.charCodeAt(i)) % 100000;
  }
  return h;
};

/** 四舍五入到指定小数位 */
const roundTo = (value: number, precision: number): number => Number(value.toFixed(precision));

/** 笛卡尔积：由勾选维度生成维度取值组合 */
const cartesian = (groups: string[][]): string[][] =>
  groups.reduce<string[][]>((acc, group) => acc.flatMap((row) => group.map((v) => [...row, v])), [[]]);

/**
 * 查询指标列表
 */
export const fetchMetrics = async (): Promise<MetricItem[]> => {
  // TODO 接入真实后端：const { data } = await axios.get('/api/metric/list'); return data.data;
  await delay(300);
  return mockMetricDetails.map((m) => ({ ...m }));
}

/**
 * 查询指标详情
 */
export const fetchMetricDetail = async (id: string): Promise<MetricDetail | null> => {
  // TODO 接入真实后端：const { data } = await axios.get(`/api/metric/${id}`); return data.data;
  await delay(200);
  const detail = mockMetricDetails.find((m) => m.id === id);
  return detail ? { ...detail } : null;
}

/**
 * 指标试算：按勾选维度对指标做聚合查询
 * 未勾选任何维度时返回单行「全量汇总」结果。
 */
export const queryMetric = async (params: MetricQueryParams): Promise<MetricQueryResult> => {
  // TODO 接入真实后端：const { data } = await axios.post('/api/metric/query', params); return data.data;
  const start = Date.now();
  await delay(400);

  const detail = mockMetricDetails.find((m) => m.id === params.metricId);
  if (!detail) {
    return { columns: [], rows: [], elapsedMs: 0 };
  }

  const keys = params.dimensions.filter((k) => detail.dimensions.some((d) => d.key === k));
  const columns: MetricResultColumn[] = keys.map((k) => ({ key: k, label: dimensionLabel(k) }));
  columns.push({ key: 'value', label: `${detail.name}（${detail.unit}）` });

  // 维度取值组合：未勾选维度时给一组空组合，得到单行全量汇总
  const combos = keys.length ? cartesian(keys.map((k) => DIMENSION_MEMBERS[k] ?? [])) : [[]];

  const rows: Record<string, string | number>[] = combos.map((combo) => {
    const row: Record<string, string | number> = {};
    keys.forEach((k, i) => {
      row[k] = combo[i];
    });
    const seed = hashString(`${detail.id}|${combo.join('/')}|${params.dateRange?.join('~') ?? ''}`);
    row.value = roundTo(detail.sampleValue * (0.6 + (seed % 80) / 100), detail.precision);
    return row;
  });

  return { columns, rows, elapsedMs: Date.now() - start };
}
