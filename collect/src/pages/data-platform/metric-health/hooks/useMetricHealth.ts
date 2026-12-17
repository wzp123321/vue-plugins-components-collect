/**
 * 指标健康看板 —— 加载 / 主题域筛选 / 选中态 / 总览汇总
 * ============================================================================
 * 说明：
 *   - 数据来源仅 health.api.ts 的 fetchMetricHealthList，健康度本身由既有 mock 派生。
 *   - summary 基于 filteredList 计算：总览计数与分布需随主题域筛选结果更新（spec 要求）。
 *   - domains 按列表出现的先后顺序去重，保持每次渲染顺序稳定。
 * ============================================================================
 */
import { computed, onMounted, ref } from 'vue';
import type { ComputedRef, Ref } from 'vue';
import { fetchMetricHealthList } from '../health.api';
import type { MetricHealth } from '../health.api';

export interface HealthSummary {
  total: number;
  healthy: number;
  warning: number;
  critical: number;
}

export interface UseMetricHealthReturn {
  loading: Ref<boolean>;
  error: Ref<string>;
  list: Ref<MetricHealth[]>;
  domains: ComputedRef<string[]>;
  domainFilter: Ref<string>;
  filteredList: ComputedRef<MetricHealth[]>;
  selected: Ref<MetricHealth | null>;
  selectMetric: (code: string) => void;
  summary: ComputedRef<HealthSummary>;
}

export const useMetricHealth = (): UseMetricHealthReturn => {
  const loading = ref(false);
  const error = ref('');
  const list = ref<MetricHealth[]>([]);
  const domainFilter = ref('');
  const selected = ref<MetricHealth | null>(null);

  /** 加载健康列表：loading 守卫避免重复请求，异常统一转成可展示字符串 */
  const load = async (): Promise<void> => {
    if (loading.value) {
      return;
    }
    loading.value = true;
    error.value = '';
    try {
      list.value = await fetchMetricHealthList();
    } catch (err) {
      error.value = err instanceof Error ? err.message : '指标健康数据加载失败';
    } finally {
      loading.value = false;
    }
  };

  onMounted(() => {
    // load 内部已捕获异常并转为 error 文案，不会产生未处理的 rejection
    load();
  });

  /** 主题域选项：按列表顺序去重，顺序稳定可复现 */
  const domains = computed<string[]>(() => {
    const seen = new Set<string>();
    const result: string[] = [];
    list.value.forEach((item) => {
      if (!seen.has(item.domain)) {
        seen.add(item.domain);
        result.push(item.domain);
      }
    });
    return result;
  });

  /** 筛选后列表：未选主题域时返回全量列表 */
  const filteredList = computed<MetricHealth[]>(() => {
    if (!domainFilter.value) {
      return list.value;
    }
    return list.value.filter((item) => item.domain === domainFilter.value);
  });

  /** 总览计数：基于筛选结果，保证 healthy + warning + critical === total */
  const summary = computed<HealthSummary>(() => {
    const result: HealthSummary = { total: 0, healthy: 0, warning: 0, critical: 0 };
    filteredList.value.forEach((item) => {
      result.total += 1;
      result[item.level] += 1;
    });
    return result;
  });

  /** 按 code 选中指标；找不到时置空，避免残留旧选中态 */
  const selectMetric = (code: string): void => {
    selected.value = list.value.find((item) => item.code === code) ?? null;
  };

  return {
    loading,
    error,
    list,
    domains,
    domainFilter,
    filteredList,
    selected,
    selectMetric,
    summary,
  };
};
