/**
 * practices 模块注册表 —— 实践档案（全站 P0 核心模块）
 * 定位：不做管理审批（官方创青春承担报备/审核/立项），
 *       核心价值是填补「经验断层」——让每一次实践的经验，成为下一次实践的起点。
 */

export default {
  id: 'practices',
  name: '实践档案',
  order: 5,
  navTitle: '实践档案',
  routes: [
    // 静态路径必须排在动态 :id 之前，避免被 /practices/:id 捕获
    {
      path: '/practices',
      name: 'practices',
      component: () => import('./PracticesListView.vue'),
      meta: { title: '实践档案' }
    },
    {
      path: '/practices/new',
      name: 'practice-new',
      component: () => import('./PracticeNewView.vue'),
      meta: { title: '新建实践档案' }
    },
    {
      path: '/practices/map',
      name: 'practice-map',
      component: () => import('./PracticeMapView.vue'),
      meta: { title: '经验图谱' }
    },
    {
      path: '/practices/:id',
      name: 'practice-detail',
      component: () => import('./PracticeDetailView.vue'),
      meta: { title: '档案详情' }
    }
  ]
}
