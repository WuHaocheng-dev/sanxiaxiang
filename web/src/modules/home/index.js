/**
 * home 模块注册表
 * 新增模块时仿照本文件：导出 { id, name, icon, order, navTitle, routes }
 */

export default {
  id: 'home',
  name: '首页',
  order: 0,
  navTitle: '首页',
  routes: [
    {
      path: '/',
      name: 'home',
      component: () => import('./HomeView.vue'),
      meta: { title: '首页' }
    }
  ]
}
