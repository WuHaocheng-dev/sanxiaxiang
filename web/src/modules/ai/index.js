/**
 * ai AI 材料助手 模块注册表（全站最后集成模块，order=90 排在导航末尾）
 */

export default {
  id: 'ai',
  name: 'AI助手',
  order: 90,
  navTitle: 'AI助手',
  routes: [
    {
      path: '/ai',
      name: 'ai',
      component: () => import('./AiView.vue'),
      meta: { title: 'AI 材料助手' }
    }
  ]
}
