/**
 * 指标血缘图谱 —— 图数据转换与访问层
 * ============================================================================
 * 全部转换逻辑为纯函数：输入指标详情列表，输出图结构；不依赖 Vue / G6。
 * 指标传递闭包走 depends；上游末端由 fact-metric 补一层来源事实表，事实表下游由 fact-metric 起步；
 * 分类边（domain-metric / metric-dimension）不参与血缘追溯。
 * node.x / node.y 为 dagre 计算的中心点坐标，视图层按需换算为左上角。
 * ============================================================================
 */
import dagre from 'dagre';
import {
  fetchMetricDetail,
  fetchMetrics,
  metricKindLabel,
  type MetricDetail,
} from '../metric-catalog/metric.api';
import type { LineageEdge, LineageGraph, LineageNode, TraceItem } from './lineage.types';

/** 布局统一节点尺寸，视图层换算左上角时需用同一组常量 */
const NODE_WIDTH = 176;
const NODE_HEIGHT = 62;

/**
 * dagre 的类型声明会被 @antv/layout 传递引入的 dagre-compound 环境声明覆盖，
 * 这里用最小结构接口隔离两套声明差异，避免本文件与 G6 参考页互相影响。
 */
interface DagreGraphLike {
  setGraph(options: { rankdir: 'LR' | 'TB'; nodesep: number; ranksep: number }): void;
  setNode(id: string, value: { width: number; height: number }): void;
  setEdge(source: string, target: string, value: Record<string, never>): void;
  hasNode(id: string): boolean;
  node(id: string): { x?: number; y?: number } | undefined;
}

/**
 * 由指标详情列表构建全量血缘图。
 * 节点 / 边均按 id 去重，遍历顺序跟随输入顺序，结果稳定可复现。
 */
export const buildLineageGraph = (metrics: MetricDetail[]): LineageGraph => {
  const nodeMap = new Map<string, LineageNode>();
  const edgeMap = new Map<string, LineageEdge>();
  const metricCodes = new Set(metrics.map((metric) => metric.code));

  const addNode = (node: LineageNode): void => {
    if (!nodeMap.has(node.id)) {
      nodeMap.set(node.id, { ...node });
    }
  };

  const addEdge = (edge: LineageEdge): void => {
    if (!edgeMap.has(edge.id)) {
      edgeMap.set(edge.id, { ...edge });
    }
  };

  metrics.forEach((metric) => {
    addNode({
      id: metric.code,
      type: metric.kind,
      label: metric.name,
      code: metric.code,
      metricId: metric.id,
      domain: metric.domain,
      expr: metric.expr,
      kindText: metricKindLabel[metric.kind],
    });

    if (metric.sourceTable) {
      const factId = `fact:${metric.sourceTable}`;
      addNode({
        id: factId,
        type: 'fact',
        label: metric.sourceTable,
        table: metric.sourceTable,
        field: metric.sourceField,
      });
      addEdge({
        id: `${factId}->${metric.code}|fact-metric`,
        source: factId,
        target: metric.code,
        type: 'fact-metric',
      });
    }

    metric.dimensions.forEach((dimension) => {
      const dimensionId = `dim:${dimension.key}`;
      addNode({ id: dimensionId, type: 'dimension', label: dimension.label });
      addEdge({
        id: `${metric.code}->${dimensionId}|metric-dimension`,
        source: metric.code,
        target: dimensionId,
        type: 'metric-dimension',
      });
    });

    if (metric.domain) {
      const domainId = `domain:${metric.domain}`;
      addNode({ id: domainId, type: 'domain', label: metric.domain, domain: metric.domain });
      addEdge({
        id: `${domainId}->${metric.code}|domain-metric`,
        source: domainId,
        target: metric.code,
        type: 'domain-metric',
      });
    }

    (metric.refMetrics ?? []).forEach((refCode) => {
      // 悬空引用与自引用不入图，避免产生无对应节点的边
      if (!metricCodes.has(refCode) || refCode === metric.code) {
        return;
      }
      addEdge({
        id: `${metric.code}->${refCode}|depends`,
        source: metric.code,
        target: refCode,
        type: 'depends',
      });
    });
  });

  return { nodes: [...nodeMap.values()], edges: [...edgeMap.values()] };
};

/**
 * 沿 depends 边 BFS；reverse=true 时反向走（影响面），false 时正向走（上游溯源）。
 * 仅 depends 参与传递闭包，domain-metric / metric-dimension 分类边一律排除。
 * 可传多个起点（事实表下游场景）；同一节点被多条路径到达时保留最小 depth 并去重。
 */
const traceByDepends = (
  graph: LineageGraph,
  seeds: TraceItem[],
  reverse: boolean,
): TraceItem[] => {
  const adjacency = new Map<string, string[]>();

  graph.edges.forEach((edge) => {
    if (edge.type !== 'depends') {
      return;
    }
    const from = reverse ? edge.target : edge.source;
    const to = reverse ? edge.source : edge.target;
    const targets = adjacency.get(from) ?? [];
    targets.push(to);
    adjacency.set(from, targets);
  });

  const result: TraceItem[] = [];
  const itemById = new Map<string, TraceItem>();
  const queue: TraceItem[] = [];

  seeds.forEach((seed) => {
    const existing = itemById.get(seed.nodeId);
    if (!existing) {
      const item = { nodeId: seed.nodeId, depth: seed.depth };
      result.push(item);
      itemById.set(seed.nodeId, item);
      queue.push(item);
    } else if (seed.depth < existing.depth) {
      existing.depth = seed.depth;
      queue.push(existing);
    }
  });

  let cursor = 0;
  while (cursor < queue.length) {
    const current = queue[cursor];
    cursor += 1;
    (adjacency.get(current.nodeId) ?? []).forEach((nextId) => {
      const nextDepth = current.depth + 1;
      const existing = itemById.get(nextId);
      if (existing && existing.depth <= nextDepth) {
        return;
      }
      if (existing) {
        existing.depth = nextDepth;
        queue.push(existing);
        return;
      }
      const item = { nodeId: nextId, depth: nextDepth };
      result.push(item);
      itemById.set(nextId, item);
      queue.push(item);
    });
  }

  return result;
};

/** 上游溯源：先沿 depends 正向走指标链，再为每个原子指标补一层来源事实表；含起点 depth=0 */
export const traceUpstream = (graph: LineageGraph, nodeId: string): TraceItem[] => {
  const result = traceByDepends(graph, [{ nodeId, depth: 0 }], false);
  const nodeById = new Map(graph.nodes.map((node) => [node.id, node]));
  const itemById = new Map(result.map((item) => [item.nodeId, item]));

  // 用快照遍历，追加的事实表节点不会再次进入补全流程
  [...result]
    .filter((item) => nodeById.get(item.nodeId)?.type === 'atomic')
    .forEach((atomicItem) => {
      graph.edges.forEach((edge) => {
        if (
          edge.type !== 'fact-metric' ||
          edge.target !== atomicItem.nodeId ||
          !nodeById.has(edge.source)
        ) {
          return;
        }
        const factDepth = atomicItem.depth + 1;
        const existing = itemById.get(edge.source);
        if (existing && existing.depth <= factDepth) {
          return;
        }
        if (existing) {
          existing.depth = factDepth;
          return;
        }
        const item = { nodeId: edge.source, depth: factDepth };
        result.push(item);
        itemById.set(edge.source, item);
      });
    });

  return result;
};

/**
 * 下游影响面：指标沿 depends 反向走（谁依赖我）；事实表先从 fact-metric 正向取直接指标（depth=1），
 * 再沿 depends 反向扩展。含起点 depth=0，不追加事实表。
 */
export const traceDownstream = (graph: LineageGraph, nodeId: string): TraceItem[] => {
  const startType = graph.nodes.find((node) => node.id === nodeId)?.type;
  if (startType !== 'fact') {
    return traceByDepends(graph, [{ nodeId, depth: 0 }], true);
  }

  const seeds: TraceItem[] = [{ nodeId, depth: 0 }];
  graph.edges.forEach((edge) => {
    if (edge.type === 'fact-metric' && edge.source === nodeId) {
      seeds.push({ nodeId: edge.target, depth: 1 });
    }
  });
  return traceByDepends(graph, seeds, true);
};

/**
 * dagre 层级布局：把中心点坐标写回 node.x / node.y。
 * 返回全新对象，不修改入参；节点尺寸与 NODE_WIDTH / NODE_HEIGHT 保持一致。
 */
export const layoutGraph = (graph: LineageGraph, rankdir: 'LR' | 'TB' = 'LR'): LineageGraph => {
  const rawDagreGraph = new dagre.graphlib.Graph();
  const dagreGraph = rawDagreGraph as unknown as DagreGraphLike;
  dagreGraph.setGraph({ rankdir, nodesep: 48, ranksep: 96 });

  graph.nodes.forEach((node) => {
    dagreGraph.setNode(node.id, { width: NODE_WIDTH, height: NODE_HEIGHT });
  });
  graph.edges.forEach((edge) => {
    if (dagreGraph.hasNode(edge.source) && dagreGraph.hasNode(edge.target)) {
      dagreGraph.setEdge(edge.source, edge.target, {});
    }
  });

  dagre.layout(rawDagreGraph);

  return {
    nodes: graph.nodes.map((node) => {
      const layoutNode = dagreGraph.node(node.id);
      return layoutNode ? { ...node, x: layoutNode.x, y: layoutNode.y } : { ...node };
    }),
    edges: graph.edges.map((edge) => ({ ...edge })),
  };
};

/** 血缘图数据访问入口；接后端时仅需替换本函数的数据来源 */
export const fetchLineageGraph = async (): Promise<LineageGraph> => {
  // TODO: 接后端时改为 axios 请求 /api/metric-lineage/graph
  const metricItems = await fetchMetrics();
  const details = await Promise.all(metricItems.map((item) => fetchMetricDetail(item.id)));
  const metrics = details.filter((detail): detail is MetricDetail => detail !== null);
  return layoutGraph(buildLineageGraph(metrics));
};
