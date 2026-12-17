/**
 * teams 模块注册表：组队大厅 + 队伍空间 + 活动日历
 */

export default {
  id: 'teams',
  name: '组队大厅',
  order: 15,
  navTitle: '组队大厅',
  routes: [
    {
      path: '/teams',
      name: 'teams',
      component: () => import('./TeamsListView.vue'),
      meta: { title: '组队大厅' }
    },
    {
      // 静态路由放在动态路由之前，避免被 /teams/:id 抢先匹配
      path: '/teams/calendar',
      name: 'team-calendar',
      component: () => import('./TeamCalendarView.vue'),
      meta: { title: '活动日历' }
    },
    {
      // 同样必须排在 /teams/:id 之前，否则 "mine" 会被当成队伍 id
      path: '/teams/mine',
      name: 'teams-mine',
      component: () => import('./MyTeamsView.vue'),
      meta: { title: '我的队伍' }
    },
    {
      path: '/teams/new',
      name: 'team-create',
      component: () => import('./TeamCreateView.vue'),
      meta: { title: '创建队伍', requiresAuth: true, noFab: true }
    },
    {
      path: '/teams/:id',
      name: 'team-detail',
      component: () => import('./TeamDetailView.vue'),
      meta: { title: '队伍空间' }
    }
  ]
}
