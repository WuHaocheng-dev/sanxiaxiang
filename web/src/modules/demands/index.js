/**
 * demands 模块注册表：实践地需求广场 + 需求详情 + 发布需求
 * 这是「村校对接」入口：发布方发需求，队伍认领。
 *
 * icon 字段已移除：导航图标统一由 App.vue 的 lucide 组件表决定，
 * 这里再留一份 emoji 只会在某些入口（Spotlight、抽屉）漏出彩色字形。
 */

export default {
  id: 'demands',
  name: '需求对接',
  order: 12,
  navTitle: '需求对接',
  routes: [
    {
      path: '/demands',
      name: 'demands',
      component: () => import('./DemandsListView.vue'),
      meta: { title: '乡约' }
    },
    // 放在 :id 之前：静态段优先匹配，避免 /demands/new 被当成详情 id
    {
      path: '/demands/new',
      name: 'demand-new',
      component: () => import('./DemandNewView.vue'),
      // 发布页自己吸底提交，全局发布钮要收起
      meta: { title: '发布需求', hideFab: true }
    },
    {
      path: '/demands/mine',
      name: 'demand-mine',
      component: () => import('./DemandMineView.vue'),
      meta: { title: '我发布的需求', hideFab: true }
    },
    {
      path: '/demands/:id',
      name: 'demand-detail',
      component: () => import('./DemandDetailView.vue'),
      // 详情页自己有一条底部主操作（申请对接），与全局"发布"凸起钮会叠在一起，
      // 两个红按钮抢同一个拇指位置，用户会点错。
      meta: { title: '需求详情', hideFab: true }
    }
  ]
}
