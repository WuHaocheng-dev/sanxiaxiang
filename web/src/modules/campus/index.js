/**
 * campus 模块：内蒙古科技大学校园办事与经验查询
 *
 * 由原独立项目「内科大实评库」(nkd-guide) 的公开词条并入，
 * 纯静态数据 + 前端搜索，不依赖后端表，发版即可更新。
 * 数据在 src/data/campusGuide.json。
 */
export default {
  id: 'campus',
  name: '校园查询',
  order: 8.5,
  navTitle: '校园查询',
  routes: [
    {
      path: '/campus',
      name: 'campus',
      component: () => import('./CampusGuideView.vue'),
      meta: { title: '校园办事与经验查询', noFab: true }
    }
  ]
}
