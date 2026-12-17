import { RouteRecordRaw } from 'vue-router';

const dataPlatformRoutes: RouteRecordRaw[] = [
  {
    path: '/data-platform-metric-catalog',
    meta: {
      name: '指标口径管理',
    },
    component: () => import('../../pages/data-platform/metric-catalog/metric-catalog.vue'),
  },
  {
    path: '/data-platform-metric-lineage',
    meta: {
      name: '指标血缘图谱',
    },
    component: () => import('../../pages/data-platform/metric-lineage-graph/metric-lineage-graph.vue'),
  },
  {
    path: '/data-platform-metric-health',
    meta: {
      name: '指标健康看板',
    },
    component: () => import('../../pages/data-platform/metric-health/metric-health.vue'),
  },
  {
    path: '/data-platform-univer-entry',
    meta: {
      name: 'Univer BI 数据录入',
    },
    component: () => import('../../pages/data-platform/univer-entry/univer-entry.vue'),
  },
  {
    path: '/data-platform-bi-fill-grid',
    meta: {
      name: 'BI 填报组件示例',
    },
    component: () => import('../../pages/data-platform/bi-fill-grid-demo/bi-fill-grid-demo.vue'),
  },
  {
    path: '/data-platform-report-showcase',
    meta: {
      name: '报表展示',
    },
    component: () => import('../../pages/data-platform/report-showcase/report-showcase.vue'),
  },
  {
    path: '/data-platform-digital-twin',
    meta: {
      name: '数字孪生',
    },
    component: () => import('../../pages/data-platform/digital-twin/digital-twin.vue'),
  },
];

export default dataPlatformRoutes;
