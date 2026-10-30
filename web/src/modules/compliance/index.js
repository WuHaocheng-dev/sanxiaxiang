/**
 * compliance 模块：隐私政策 / 用户协议（footer 合规页，不进主导航）
 */

export default {
  id: 'compliance',
  name: '合规信息',
  order: 90,
  navTitle: null,
  routes: [
    { path: '/privacy', name: 'privacy', component: () => import('./PrivacyView.vue'), meta: { title: '隐私政策' } },
    { path: '/agreement', name: 'agreement', component: () => import('./AgreementView.vue'), meta: { title: '用户协议' } }
  ]
}
