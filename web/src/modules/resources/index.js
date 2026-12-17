/**
 * resources 资料库+模板库 模块注册表
 */

export default {
  id: 'resources',
  name: '资料库',
  order: 30,
  navTitle: '资料库',
  routes: [
    {
      path: '/resources',
      name: 'resources',
      component: () => import('./ResourcesView.vue'),
      meta: { title: '资料库' }
    }
  ]
}
