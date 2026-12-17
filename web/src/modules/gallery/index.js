/**
 * gallery 模块注册表
 */

export default {
  id: 'gallery',
  name: '成果展厅',
  order: 20,
  navTitle: '成果展厅',
  routes: [
    {
      path: '/gallery',
      name: 'gallery',
      component: () => import('./GalleryView.vue'),
      meta: { title: '成果展厅' }
    }
  ]
}
