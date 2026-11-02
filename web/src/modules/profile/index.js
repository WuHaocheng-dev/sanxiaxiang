/**
 * profile 模块注册表：个人中心 + 实践报告页 + MVP 管理后台
 */

export default {
  id: 'profile',
  name: '个人中心',
  order: 30,
  navTitle: '个人中心',
  routes: [
    {
      path: '/profile',
      name: 'profile',
      component: () => import('./ProfileView.vue'),
      meta: { title: '个人中心' }
    },
    {
      path: '/profile/edit',
      name: 'profile-edit',
      component: () => import('./ProfileEditView.vue'),
      meta: { title: '编辑资料', requiresAuth: true }
    },
    {
      path: '/profile/report',
      name: 'profile-report',
      component: () => import('./ReportView.vue'),
      meta: { title: '我的实践报告' }
    },
    {
      path: '/profile/my-posts',
      name: 'profile-my-posts',
      component: () => import('./MyPostsView.vue'),
      meta: { title: '我的投稿' }
    },
    {
      path: '/profile/admin/verify',
      name: 'profile-admin-verify',
      component: () => import('./VerifyReviewView.vue'),
      meta: { title: '认证审核', requiresAuth: true }
    },
    {
      path: '/profile/admin/demands',
      name: 'profile-admin-demands',
      // 需求核实与内容审核共用同一道门，但判断对象不同，所以单独一页
      component: () => import('../demands/DemandVerifyView.vue'),
      meta: { title: '需求核实' }
    },
    {
      path: '/profile/admin',
      name: 'profile-admin',
      component: () => import('./AdminView.vue'),
      meta: { title: '管理后台' }
    }
  ]
}
