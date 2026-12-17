/**
 * 指标健康看板 —— 健康度派生层
 * ============================================================================
 * 本文件职责：
 *   1. 声明健康看板用到的类型（HealthLevel / HealthCheck / MetricHealth）。
 *   2. 从既有公开入口只读取数（fetchMetrics / fetchMetricDetail / fetchLineageGraph），
 *      派生每一项指标的 4 类检查项（新鲜度 / 口径完整 / 血缘完整 / 漂移）、健康分与近 12 点走势。
 *
 * 口径来源：openspec/changes/metric-health-dashboard/design.md 决策 1~4。
 *   - 派生式健康度：不另起一份 mock，保证同一指标在 catalog / lineage / health 三页一致。
 *   - 演示可复现：新鲜度对比固定基准日 HEALTH_AS_OF（不用 Date.now），漂移与分数由 code 哈希确定性生成。
 *   - 本文件仅做只读消费，不修改 metric.api.ts / lineage.api.ts。
 * ============================================================================
 */
import { fetchMetricDetail, fetchMetrics } from '../metric-catalog/metric.api';
import type { MetricDetail, MetricItem, MetricKind } from '../metric-catalog/metric.api';
import { fetchLineageGraph } from '../metric-lineage-graph/lineage.api';
import type { LineageEdge } from '../metric-lineage-graph/lineage.types';

export type HealthLevel = 'healthy' | 'warning' | 'critical';
export type HealthCheckStatus = 'pass' | 'warn' | 'fail';
export type HealthCheckKey = 'freshness' | 'definition' | 'lineage' | 'drift';

export interface HealthCheck {
  key: HealthCheckKey;
  label: string;
  status: HealthCheckStatus;
  detail: string;
}

export interface MetricHealth {
  id: string;
  code: string;
  name: string;
  domain: string;
  owner: string;
  kind: MetricKind;
  updateTime: string;
  level: HealthLevel;
  /** 0-100，由检查项结果与 code 哈希抖动聚合而成 */
  score: number;
  /** 固定 4 项，顺序 freshness → definition → lineage → drift */
  checks: HealthCheck[];
  /** 近 12 个点的演示走势（0-100 量级），末点等于当前健康分 */
  trend: number[];
}

/**
 * 演示基准日：新鲜度一律对比此固定日期，而非当前时间。
 * 理由：mock 的 updateTime 是静态值，若对比 Date.now 会随真实日期整体变差且不可复现；
 * 改 mock 数据时间时需同步评估该基准日（design 决策 2）。
 */
export const HEALTH_AS_OF = '2026-10-31';

/** 新鲜度阈值（天）：≤14 通过，15~21 告警，>21 异常 */
const FRESH_PASS_DAYS = 14;
const FRESH_WARN_DAYS = 21;

/** 血缘与口径的展示用判定阈值（与 spec / design 决策 3、4 对应） */
const DRIFT_WARN_THRESHOLD = 70;
const SCORE_BASE = 100;
const SCORE_FAIL_PENALTY = 22;
const SCORE_WARN_PENALTY = 10;
const SCORE_JITTER_RANGE = 4;
const TREND_POINTS = 12;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

/** 口径完整检查覆盖的字段及中文名（任一 trim 后为空即判 fail） */
const DEFINITION_FIELDS: { key: 'definition' | 'expr' | 'sourceField'; label: string }[] = [
  { key: 'definition', label: '业务定义' },
  { key: 'expr', label: '计算口径' },
  { key: 'sourceField', label: '来源字段' },
];

/**
 * 稳定散列：与 metric.api.ts 的 hashString 同思路，但本地私有实现，
 * 不导出也不改 metric.api.ts 的导出面（design 决策 3）。
 * 同一字符串永远得到同一整数，保证漂移 / 分数抖动 / 走势可复现。
 */
const hashOf = (s: string): number => {
  let h = 0;
  for (let i = 0; i < s.length; i += 1) {
    h = (h * 31 + s.charCodeAt(i)) % 100000;
  }
  return h;
};

/** 健康分统一收敛到 [0, 100] 的整数 */
const clampScore = (value: number): number => Math.min(100, Math.max(0, Math.round(value)));

/**
 * 用 Date.UTC 解析 YYYY-MM-DD（忽略时间部分），
 * 避免用本地时区解析导致跨时区运行时相差一天。
 */
const parseUtcDay = (text: string): number | null => {
  const match = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(text.trim());
  if (!match) {
    return null;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const utc = Date.UTC(year, month - 1, day);
  return Number.isNaN(utc) ? null : utc;
};

/** 计算 from → to 的天数差（to 晚于 from 为正）；任一无法解析返回 null */
const diffDays = (from: string, to: string): number | null => {
  const fromTime = parseUtcDay(from);
  const toTime = parseUtcDay(to);
  if (fromTime === null || toTime === null) {
    return null;
  }
  return Math.round((toTime - fromTime) / MS_PER_DAY);
};

/** 新鲜度：updateTime 对比演示基准日；负天数（晚于基准日）按通过处理 */
const buildFreshnessCheck = (updateTime: string): HealthCheck => {
  const days = diffDays(updateTime, HEALTH_AS_OF);
  if (days === null) {
    return { key: 'freshness', label: '新鲜度', status: 'fail', detail: `更新时间「${updateTime}」无法解析` };
  }
  if (days < 0) {
    return { key: 'freshness', label: '新鲜度', status: 'pass', detail: `更新于 ${updateTime}，新于演示基准日` };
  }
  if (days <= FRESH_PASS_DAYS) {
    return {
      key: 'freshness',
      label: '新鲜度',
      status: 'pass',
      detail: `距演示基准日 ${days} 天（≤${FRESH_PASS_DAYS} 天）`,
    };
  }
  if (days <= FRESH_WARN_DAYS) {
    return {
      key: 'freshness',
      label: '新鲜度',
      status: 'warn',
      detail: `距演示基准日 ${days} 天（${FRESH_PASS_DAYS + 1}~${FRESH_WARN_DAYS} 天）`,
    };
  }
  return {
    key: 'freshness',
    label: '新鲜度',
    status: 'fail',
    detail: `距演示基准日 ${days} 天（超过 ${FRESH_WARN_DAYS} 天）`,
  };
};

/** 口径完整：definition / expr / sourceField 任一缺失 → fail（spec 要求此时等级必为 critical） */
const buildDefinitionCheck = (detail: MetricDetail | null): HealthCheck => {
  const missing = DEFINITION_FIELDS.filter((field) => !(detail?.[field.key] ?? '').trim()).map(
    (field) => field.label,
  );
  if (missing.length > 0) {
    return { key: 'definition', label: '口径完整', status: 'fail', detail: `缺少${missing.join('、')}` };
  }
  return {
    key: 'definition',
    label: '口径完整',
    status: 'pass',
    detail: '业务定义 / 计算口径 / 来源字段齐全',
  };
};

/**
 * 血缘完整：
 * lineage.api.ts 建 depends 边的方向为 source = 引用方指标 code、target = 被引用方 refCode
 * （见 buildLineageGraph 中 `${metric.code}->${refCode}|depends`），
 * 因此这里按 source === 本指标 code 匹配出边，再核对 refMetrics 是否都有对应 target。
 * - 有 refMetrics 但缺 depends 边（断链，如悬空引用 / 成环被拒）→ fail
 * - 无 refMetrics 的派生 / 复合指标 → warn（缺可追溯依赖）
 * - 原子指标无 refMetrics 属正常 → pass
 */
const buildLineageCheck = (
  code: string,
  kind: MetricKind,
  refMetrics: string[],
  dependsEdges: LineageEdge[],
): HealthCheck => {
  if (refMetrics.length > 0) {
    const targets = new Set(
      dependsEdges.filter((edge) => edge.source === code).map((edge) => edge.target),
    );
    const missing = refMetrics.filter((refCode) => !targets.has(refCode));
    if (missing.length > 0) {
      return {
        key: 'lineage',
        label: '血缘完整',
        status: 'fail',
        detail: `引用指标 ${missing.join('、')} 在血缘图中缺少 depends 边`,
      };
    }
    return {
      key: 'lineage',
      label: '血缘完整',
      status: 'pass',
      detail: `${refMetrics.length} 个引用指标均可找到 depends 边`,
    };
  }
  if (kind !== 'atomic') {
    return {
      key: 'lineage',
      label: '血缘完整',
      status: 'warn',
      detail: '派生/复合指标未声明引用指标，缺少可追溯依赖边',
    };
  }
  return { key: 'lineage', label: '血缘完整', status: 'pass', detail: '原子指标，无引用依赖' };
};

/** 漂移：演示用偏移幅度由 code 哈希决定，超阈值告警，否则通过 */
const buildDriftCheck = (code: string): HealthCheck => {
  const amplitude = hashOf(`${code}|drift`) % 100;
  if (amplitude >= DRIFT_WARN_THRESHOLD) {
    return {
      key: 'drift',
      label: '漂移',
      status: 'warn',
      detail: `演示漂移幅度 ${amplitude}%，超过阈值 ${DRIFT_WARN_THRESHOLD}%`,
    };
  }
  return {
    key: 'drift',
    label: '漂移',
    status: 'pass',
    detail: `演示漂移幅度 ${amplitude}%，未超阈值 ${DRIFT_WARN_THRESHOLD}%`,
  };
};

/** 等级判定：有 fail → critical；无 fail 有 warn → warning；全 pass → healthy */
const resolveLevel = (checks: HealthCheck[]): HealthLevel => {
  if (checks.some((check) => check.status === 'fail')) {
    return 'critical';
  }
  if (checks.some((check) => check.status === 'warn')) {
    return 'warning';
  }
  return 'healthy';
};

/** 健康分：基线 100，每个 fail 扣 22、每个 warn 扣 10，再叠加 code 哈希的 ±4 演示抖动 */
const computeScore = (code: string, checks: HealthCheck[]): number => {
  const failCount = checks.filter((check) => check.status === 'fail').length;
  const warnCount = checks.filter((check) => check.status === 'warn').length;
  const jitter = (hashOf(`${code}|score`) % (SCORE_JITTER_RANGE * 2 + 1)) - SCORE_JITTER_RANGE;
  const raw = SCORE_BASE - failCount * SCORE_FAIL_PENALTY - warnCount * SCORE_WARN_PENALTY + jitter;
  return clampScore(raw);
};

/**
 * 近 12 点演示走势：由 code 哈希 + 当前分数确定性生成。
 * 离当前越远的点波动越大，最后一个点直接等于当前健康分，保证走势与分数自洽；全程不使用随机数。
 */
const buildTrend = (code: string, score: number): number[] =>
  Array.from({ length: TREND_POINTS }, (_, index) => {
    const distance = TREND_POINTS - 1 - index;
    const wave = (hashOf(`${code}|trend|${index}`) % 21) - 10;
    return clampScore(score + Math.round((wave * distance) / (TREND_POINTS - 1)));
  });

/** 单个指标的健康度派生：检查项顺序固定 freshness → definition → lineage → drift */
const deriveMetricHealth = (
  item: MetricItem,
  detail: MetricDetail | null,
  dependsEdges: LineageEdge[],
): MetricHealth => {
  const refMetrics = detail?.refMetrics ?? [];
  const checks: HealthCheck[] = [
    buildFreshnessCheck(item.updateTime),
    buildDefinitionCheck(detail),
    buildLineageCheck(item.code, item.kind, refMetrics, dependsEdges),
    buildDriftCheck(item.code),
  ];
  const level = resolveLevel(checks);
  const score = computeScore(item.code, checks);
  return {
    id: item.id,
    code: item.code,
    name: item.name,
    domain: item.domain,
    owner: item.owner,
    kind: item.kind,
    updateTime: item.updateTime,
    level,
    score,
    checks,
    trend: buildTrend(item.code, score),
  };
};

/**
 * 取指标健康列表：从既有指标列表 / 详情 / 血缘图只读取数后派生，不复制任何 mock 数据。
 * 同一份 mock 数据下逐字段确定性一致（无 Date.now / Math.random）。
 */
export const fetchMetricHealthList = async (): Promise<MetricHealth[]> => {
  const items = await fetchMetrics();
  const [details, graph] = await Promise.all([
    Promise.all(items.map((item) => fetchMetricDetail(item.id))),
    fetchLineageGraph(),
  ]);
  const detailById = new Map<string, MetricDetail>();
  details.forEach((detail) => {
    if (detail) {
      detailById.set(detail.id, detail);
    }
  });
  const dependsEdges = graph.edges.filter((edge) => edge.type === 'depends');
  return items.map((item) => deriveMetricHealth(item, detailById.get(item.id) ?? null, dependsEdges));
};
