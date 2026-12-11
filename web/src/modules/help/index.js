/**
 * help 模块：帮助与资源
 *
 * 为什么单独一页：
 *   /newcomer 讲「三下乡怎么做」，/guide 讲「立项怎么写」，
 *   但新用户第一次打开这个平台，最常问的是「这网站怎么用、遇到问题找谁、
 *   实践成果要投到哪里」。这一页把「上手路径 + 问题自助 + 投稿/官方外链 + 申诉」
 *   收在一处，减少到处问、私信轰炸。
 *
 * 外链均为公开官方入口，具体投稿要求以各平台当年通知与本校团委文件为准。
 */
export default {
  id: 'help',
  name: '帮助与资源',
  order: 9,
  navTitle: '帮助与资源',
  routes: [
    {
      path: '/help',
      name: 'help',
      component: () => import('./HelpView.vue'),
      meta: { title: '帮助与资源', noFab: true }
    }
  ]
}
