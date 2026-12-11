/**
 * 指标血缘图谱 —— 图数据契约
 * ============================================================================
 * 六类节点：事实表 / 维度 / 原子指标 / 派生指标 / 复合指标 / 主题域。
 * 四类边：depends（指标引用，参与传递闭包）/ fact-metric（来源事实表，参与上游补全与事实表下游起点）
 * / metric-dimension / domain-metric（后两类为分类边，不参与血缘追溯）。
 * node.x / node.y 为 dagre 计算出的节点中心点坐标，视图层按需换算为左上角。
 * ============================================================================
 */

export type LineageNodeType = 'fact' | 'dimension' | 'atomic' | 'derived' | 'compound' | 'domain';

export type LineageEdgeType = 'depends' | 'fact-metric' | 'metric-dimension' | 'domain-metric';

export interface LineageNode {
  /** 唯一标识：指标用 code，事实表用 'fact:'+表名，维度用 'dim:'+key，主题域用 'domain:'+名称 */
  id: string;
  type: LineageNodeType;
  /** 显示名 */
  label: string;
  /** 指标 code */
  code?: string;
  /** 关联 metric-catalog 的 m-N，供详情面板 fetchMetricDetail 使用 */
  metricId?: string;
  /** 主题域 */
  domain?: string;
  /** 口径表达式（仅指标节点） */
  expr?: string;
  /** 原子 / 派生 / 复合中文文案 */
  kindText?: string;
  /** 事实表表名 */
  table?: string;
  /** 事实表来源字段 */
  field?: string;
  /** dagre 布局中心点坐标 */
  x?: number;
  y?: number;
  /** 节点宽高：由 layoutGraph 按关联度算出，同时喂给 dagre 参与布局，避免放大后重叠 */
  width?: number;
  height?: number;
  /** 关联边数（depends / fact-metric / metric-dimension / domain-metric 入边 + 出边之和） */
  degree?: number;
}

export interface LineageEdge {
  id: string;
  source: string;
  target: string;
  type: LineageEdgeType;
}

export interface LineageGraph {
  nodes: LineageNode[];
  edges: LineageEdge[];
}

export interface TraceItem {
  nodeId: string;
  /** 距起点的跳数，起点为 0 */
  depth: number;
}

/** 节点类型中文映射，三个视图共用，避免各自复制造成文案漂移 */
export const lineageNodeTypeLabel: Record<LineageNodeType, string> = {
  fact: '事实表',
  dimension: '维度',
  atomic: '原子指标',
  derived: '派生指标',
  compound: '复合指标',
  domain: '主题域',
};

/** 边类型中文映射，三个视图共用 */
export const lineageEdgeTypeLabel: Record<LineageEdgeType, string> = {
  depends: '派生依赖',
  'fact-metric': '来源事实表',
  'metric-dimension': '可用维度',
  'domain-metric': '所属主题域',
};
