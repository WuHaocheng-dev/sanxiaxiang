/**
 * articles 模块注册表
 */

export default {
  id: 'articles',
  name: '实践动态',
  order: 10,
  navTitle: '实践动态',
  routes: [
    {
      path: '/articles',
      name: 'articles',
      component: () => import('./ArticleListView.vue'),
      meta: { title: '实践动态' }
    },
    {
      path: '/articles/:id',
      name: 'article-detail',
      component: () => import('./ArticleDetailView.vue'),
      meta: { title: '动态详情' }
    }
  ]
}
