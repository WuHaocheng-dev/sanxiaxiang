/**
 * dashboard 模块注册表
 */

export default {
  id: 'dashboard',
  name: '数据大屏',
  order: 30,
  navTitle: '数据大屏',
  routes: [
    {
      path: '/dashboard',
      name: 'dashboard',
      component: () => import('./DashboardView.vue'),
      meta: { title: '全国实践数据大屏' }
    }
  ]
}
