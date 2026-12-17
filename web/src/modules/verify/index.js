/**
 * verify 模块：校园身份认证（不进主导航，入口在个人中心与各处写操作拦截处）
 */

export default {
  id: 'verify',
  name: '身份认证',
  order: 25,
  navTitle: null,
  routes: [
    {
      path: '/verify',
      name: 'verify',
      component: () => import('./VerifyView.vue'),
      meta: { title: '身份认证', requiresAuth: true, hideFab: true }
    }
  ]
}
