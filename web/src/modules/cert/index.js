/**
 * cert 模块：大学生考证 / 升学 / 就业官方网址导航
 *
 * 数据在 src/data/certLinks.js（纯静态、可搜索、可直接增删）。
 * 定位：三下乡平台进入“固定维护”阶段后，保留一个对大学生长期有用的
 * 官方入口数据库，不依赖后端表，发版即可更新。
 */
export default {
  id: 'cert',
  name: '考证导航',
  order: 8,
  navTitle: '考证导航',
  routes: [
    {
      path: '/cert',
      name: 'cert',
      component: () => import('./CertNavView.vue'),
      meta: { title: '考证与升学导航', noFab: true }
    }
  ]
}
