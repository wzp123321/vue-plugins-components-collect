/**
 * 报表展示 —— 演示数据与聚合函数
 * ============================================================================
 * 口径与 data-platform/metric-catalog 保持一致的电力场景：
 *   园区 × 台区 × 用电类型 × 月份 → 售电量(kWh) 与同比。
 *
 * 数据用固定种子生成（不随刷新变化）。聚合逻辑全部收敛为接受 rows 的纯函数，
 * 由 report-filter 的 computed 调用，保证工具条筛选 / 下钻能驱动所有单元。
 */

export const MONTHS = ['2026-08', '2026-09', '2026-10'];
export const PARKS = ['总部园区', '上海园区', '深圳园区', '成都基地'];
export const TRANSFORMERS = ['1#配变', '2#配变', '3#配变'];
export const ENERGY_TYPES = ['照明用电', '动力用电', '空调用电'];

export interface ReportRow {
  month: string;
  park: string;
  transformer: string;
  energyType: string;
  kwh: number;
  /** 同比，单位 % */
  yoy: number;
}

/** 固定种子伪随机，保证每次进入页面数值一致 */
const noise = (seed: number): number => {
  const x = Math.sin(seed * 12.9898) * 43758.5453;
  return x - Math.floor(x);
};

const PARK_BASE: Record<string, number> = {
  总部园区: 168000,
  上海园区: 142000,
  深圳园区: 121000,
  成都基地: 96000,
};
const MONTH_FACTOR: Record<string, number> = { '2026-08': 1.08, '2026-09': 0.96, '2026-10': 1.0 };
const ENERGY_FACTOR: Record<string, number> = { 照明用电: 0.24, 动力用电: 0.48, 空调用电: 0.28 };
const TRANSFORMER_FACTOR: Record<string, number> = { '1#配变': 0.42, '2#配变': 0.35, '3#配变': 0.23 };

const buildRows = (): ReportRow[] => {
  const rows: ReportRow[] = [];
  let seed = 0;
  PARKS.forEach((park) => {
    TRANSFORMERS.forEach((transformer) => {
      ENERGY_TYPES.forEach((energyType) => {
        MONTHS.forEach((month) => {
          seed += 1;
          const base =
            PARK_BASE[park] *
            MONTH_FACTOR[month] *
            ENERGY_FACTOR[energyType] *
            TRANSFORMER_FACTOR[transformer];
          const kwh = Math.round((base * (0.88 + noise(seed) * 0.24)) / 100) * 100;
          const yoy = Math.round((noise(seed * 3.7) * 22 - 5) * 10) / 10;
          rows.push({ month, park, transformer, energyType, kwh, yoy });
        });
      });
    });
  });
  return rows;
};

export const REPORT_ROWS: ReportRow[] = buildRows();

export const sumKwh = (rows: ReportRow[]): number => rows.reduce((acc, row) => acc + row.kwh, 0);

export const fmtKwh = (value: number): string => value.toLocaleString('zh-CN');

export const fmtWan = (value: number): string => `${(value / 10000).toFixed(1)} 万`;

export const fmtPct = (value: number): string => `${value > 0 ? '+' : ''}${value.toFixed(1)}%`;

export const pickRows = (predicate: (row: ReportRow) => boolean): ReportRow[] => REPORT_ROWS.filter(predicate);

// ───────────────────────── 交叉表 ─────────────────────────
export interface CrossTableData {
  columns: string[];
  rows: { park: string; values: number[]; total: number }[];
  columnTotals: number[];
  total: number;
  max: number;
}

export const buildCrossTable = (rows: ReportRow[], months: string[], parks: string[]): CrossTableData => {
  const tableRows = parks.map((park) => {
    const values = months.map((month) => sumKwh(rows.filter((r) => r.park === park && r.month === month)));
    return { park, values, total: values.reduce((a, b) => a + b, 0) };
  });
  const columnTotals = months.map((month) => sumKwh(rows.filter((r) => r.month === month)));
  const flat = tableRows.flatMap((r) => r.values);
  return {
    columns: months,
    rows: tableRows,
    columnTotals,
    total: columnTotals.reduce((a, b) => a + b, 0),
    max: Math.max(1, ...flat),
  };
};

// ───────────────────────── 分组表 ─────────────────────────
export interface GroupRow {
  park: string;
  transformer: string;
  kwh: number;
  /** 占全量比 */
  share: number;
  /** 环比（末月对次末月） */
  mom: number;
}

export interface GroupBlock {
  park: string;
  total: number;
  share: number;
  mom: number;
  children: GroupRow[];
}

export const buildGroupTable = (rows: ReportRow[], months: string[], parks: string[]): GroupBlock[] => {
  const grandTotal = sumKwh(rows);
  const lastMonth = months[months.length - 1];
  const prevMonth = months[months.length - 2] ?? lastMonth;
  return parks.map((park) => {
    const parkRows = rows.filter((r) => r.park === park);
    const total = sumKwh(parkRows);
    const last = sumKwh(parkRows.filter((r) => r.month === lastMonth));
    const prev = sumKwh(parkRows.filter((r) => r.month === prevMonth));
    const children = TRANSFORMERS.map((transformer) => {
      const kwh = sumKwh(parkRows.filter((r) => r.transformer === transformer));
      const tLast = sumKwh(parkRows.filter((r) => r.transformer === transformer && r.month === lastMonth));
      const tPrev = sumKwh(parkRows.filter((r) => r.transformer === transformer && r.month === prevMonth));
      return {
        park,
        transformer,
        kwh,
        share: total ? (kwh / total) * 100 : 0,
        mom: tPrev ? ((tLast - tPrev) / tPrev) * 100 : 0,
      };
    });
    return {
      park,
      total,
      share: grandTotal ? (total / grandTotal) * 100 : 0,
      mom: prev ? ((last - prev) / prev) * 100 : 0,
      children,
    };
  });
};

// ───────────────────────── 明细表 ─────────────────────────
export interface DetailRow {
  month: string;
  park: string;
  transformer: string;
  energyType: string;
  kwh: number;
  yoy: number;
}

export const buildDetailRows = (rows: ReportRow[]): DetailRow[] =>
  rows.map((r) => ({
    month: r.month,
    park: r.park,
    transformer: r.transformer,
    energyType: r.energyType,
    kwh: r.kwh,
    yoy: r.yoy,
  }));

// ───────────────────────── 复杂表头 ─────────────────────────
export interface ComplexCell {
  month: string;
  kwh: number;
  yoy: number;
}

export interface ComplexRow {
  park: string;
  /** 与 months 对齐：每个月一个 电量 + 同比 */
  cells: ComplexCell[];
  quarter: number;
}

export const buildComplexRows = (rows: ReportRow[], months: string[], parks: string[]): ComplexRow[] =>
  parks.map((park) => {
    const cells = months.map((month) => {
      const cellRows = rows.filter((r) => r.park === park && r.month === month);
      const kwh = sumKwh(cellRows);
      const yoy = cellRows.length ? cellRows.reduce((acc, r) => acc + r.yoy, 0) / cellRows.length : 0;
      return { month, kwh, yoy };
    });
    return { park, cells, quarter: cells.reduce((acc, c) => acc + c.kwh, 0) };
  });

// ───────────────────────── 指标卡 + 图文报表 ─────────────────────────
export interface MonthSummary {
  month: string;
  kwh: number;
  yoy: number;
}

export interface ParkSummary {
  park: string;
  kwh: number;
  yoy: number;
}

export const buildMonthSummary = (rows: ReportRow[], months: string[]): MonthSummary[] =>
  months.map((month) => {
    const monthRows = rows.filter((r) => r.month === month);
    const kwh = sumKwh(monthRows);
    const yoy = monthRows.length ? monthRows.reduce((acc, r) => acc + r.yoy, 0) / monthRows.length : 0;
    return { month, kwh, yoy };
  });

export const buildParkSummary = (rows: ReportRow[], parks: string[]): ParkSummary[] =>
  parks.map((park) => {
    const parkRows = rows.filter((r) => r.park === park);
    return {
      park,
      kwh: sumKwh(parkRows),
      yoy: parkRows.length ? parkRows.reduce((acc, r) => acc + r.yoy, 0) / parkRows.length : 0,
    };
  });

/** 末月对次末月的环比 */
export const buildMom = (summary: MonthSummary[]): number => {
  const last = summary[summary.length - 1]?.kwh ?? 0;
  const prev = summary[summary.length - 2]?.kwh ?? 0;
  return prev ? ((last - prev) / prev) * 100 : 0;
};

export const buildTotalYoy = (rows: ReportRow[]): number => {
  const yoys = rows.map((r) => r.yoy);
  return yoys.length ? yoys.reduce((a, b) => a + b, 0) / yoys.length : 0;
};

export const buildPeakPark = (summary: ParkSummary[]): ParkSummary =>
  summary.length ? summary.reduce((acc, item) => (item.kwh > acc.kwh ? item : acc), summary[0]) : { park: '—', kwh: 0, yoy: 0 };

/** 某园区下 台区 × 月份 的明细（图文报表联动用） */
export const parkDetail = (rows: ReportRow[], park: string, months: string[]) =>
  TRANSFORMERS.map((transformer) => ({
    transformer,
    values: months.map((month) =>
      sumKwh(rows.filter((r) => r.park === park && r.transformer === transformer && r.month === month)),
    ),
    total: sumKwh(rows.filter((r) => r.park === park && r.transformer === transformer)),
  }));

// ───────────────────────── 新增：结构漏斗 / 负荷仪表 ─────────────────────────
export interface ShareSlice {
  name: string;
  value: number;
}

/** 用电类型结构（漏斗三段：动力 → 空调 → 照明，按电量降序） */
export const buildEnergyShare = (rows: ReportRow[]): ShareSlice[] =>
  ENERGY_TYPES.map((name) => ({ name, value: sumKwh(rows.filter((r) => r.energyType === name)) })).sort(
    (a, b) => b.value - a.value,
  );

/** 负荷率：当前电量 / 设计容量，设计容量按园区数 × 月份数 × 单园区月基准 */
const DESIGN_KWH_PER_PARK_MONTH = 240000;
export const buildLoadRate = (rows: ReportRow[], parkCount: number, monthCount: number): number => {
  const capacity = Math.max(1, parkCount * monthCount * DESIGN_KWH_PER_PARK_MONTH);
  return Math.min(100, Math.round((sumKwh(rows) / capacity) * 1000) / 10);
};
