export default {
  routes: [
    // 指南/帮助页里写的是 /mentors；当前只有申请页，先统一落到申请入口，
    // 避免旧链接和新指南点进 404。将来有导师列表页再把这里改成列表。
    { path: '/mentors', redirect: '/mentors/apply' },
    {
      path: '/mentors/apply',
      name: 'mentor-apply',
      component: () => import('./MentorApplyView.vue'),
      meta: { title: '师者同行 · 入驻申请', hideFab: true }
    }
  ]
}
