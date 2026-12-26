import {
    createRouter,
    createWebHashHistory,
    createWebHistory,
    type RouteRecordRaw,
} from 'vue-router';
import MainLayout from '@/app/layouts/MainLayout.vue';
import { installClearHistoryOnContextSwitch } from '@/utils/history/clearHistoryOnContextSwitch';

/**
 * 開發用路由；production build 時為空陣列。
 *
 * 必須以 `import.meta.env.DEV` 三元式包住整個陣列，不能只用 `beforeEnter` 擋導航：
 * 後者仍會讓 dynamic import 留在模組圖內，使 dev 頁面的 chunk 混入產物。
 */
const devRoutes: RouteRecordRaw[] = import.meta.env.DEV
    ? [
          {
              path: '/dev',
              component: () => import('@/app/dev/DevLayout.vue'),
              children: [
                  {
                      path: '',
                      redirect: '/dev/flow-engine',
                  },
                  {
                      path: 'flow-engine',
                      name: 'dev-flow-engine',
                      component: () => import('@/app/dev/FlowEngineTest.vue'),
                  },
                  {
                      /** V9-H1-4：退役；拓樸／preset 以 FlowEngine 測試頁為準 */
                      path: 'graph-viz',
                      name: 'dev-graph-viz',
                      redirect: { name: 'dev-flow-engine' },
                  },
                  {
                      path: 'history-replay',
                      name: 'dev-history-replay',
                      component: () => import('@/app/dev/HistoryReplay.vue'),
                  },
                  {
                      path: 'validation-test',
                      name: 'dev-validation-test',
                      component: () => import('@/app/dev/ValidationTest.vue'),
                  },
                  {
                      path: 'placement-demo',
                      name: 'dev-placement-demo',
                      component: () => import('@/app/dev/PlacementDemo.vue'),
                  },
                  {
                      path: 'layout-l1-preview',
                      name: 'dev-layout-l1-preview',
                      component: () => import('@/app/dev/LayoutL1Preview.vue'),
                  },
                  {
                      path: 'grid-viewport',
                      name: 'dev-grid-viewport',
                      component: () => import('@/app/dev/GridViewportDemo.vue'),
                  },
                  {
                      path: 'pipeline-polyline',
                      name: 'dev-pipeline-polyline',
                      component: () => import('@/app/dev/PipelinePolylineDemo.vue'),
                  },
                  {
                      path: 'l1-contract-lab',
                      name: 'dev-l1-contract-lab',
                      component: () => import('@/app/dev/L1ContractLab.vue'),
                  },
              ],
          },
          /** 獨立於 DevLayout 之外：不掛在左側 dev 工具導覽列，只能直接切換網址到達 */
          {
              path: '/dev/paper-fig-main-field',
              name: 'dev-paper-fig-main-field',
              component: () => import('@/app/dev/PaperFigMainField.vue'),
          },
      ]
    : [];

const router = createRouter({
    /** 離線包以 `file://` 開啟，瀏覽器不允許改寫路徑，只能用 hash */
    history: import.meta.env.MODE === 'offline' ? createWebHashHistory() : createWebHistory(),
    routes: [
        {
            path: '/',
            name: 'editor',
            component: MainLayout,
        },
        ...devRoutes,
        {
            path: '/:pathMatch(.*)*',
            redirect: '/',
        },
    ],
});

/** V17-H2／#58：跨正式／dev 清空 Undo／Redo（同區導航保留） */
installClearHistoryOnContextSwitch(router);

export default router;
