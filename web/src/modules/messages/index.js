/**
 * messages 模块注册表：私信中心
 * 说明：读会话列表不拦登录（空态自己会引导），
 *       发消息这一步才要求登录（由页面内联登录面板处理）。
 */

export default {
  id: 'messages',
  name: '私信',
  order: 16,
  navTitle: '私信',
  routes: [
    {
      path: '/messages',
      name: 'messages',
      component: () => import('./MessagesView.vue'),
      meta: { title: '私信' }
    }
  ]
}
