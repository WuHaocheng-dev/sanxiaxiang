/**
 * newcomer 模块：新人专区
 *
 * 为什么单独开一页：
 *   /guide 是“已经决定参加、要写申报书”的立项指南；
 *   但每年最多的人是“想参加，不知道找谁、要花多少钱、要带什么”，
 *   他们需要的是一张从 0 到出发的路线图，而不是一上来就写申报书。
 *
 * 内容口径：往届经验整理，具体政策以学校/学院团委当年最新通知为准。
 */
export default {
  id: 'newcomer',
  name: '新人专区',
  order: 7,
  navTitle: '新人专区',
  routes: [
    {
      path: '/newcomer',
      name: 'newcomer',
      component: () => import('./NewcomerView.vue'),
      meta: { title: '新人专区', noFab: true }
    },
    {
      path: '/newcomer/advanced',
      name: 'newcomer-advanced',
      component: () => import('./AdvancedView.vue'),
      meta: { title: '老队伍反哺与进阶', noFab: true }
    }
  ]
}
