export default {
  routes: [
    {
      path: '/mentors/apply',
      name: 'mentor-apply',
      component: () => import('./MentorApplyView.vue'),
      meta: { title: '师者同行 · 入驻申请', hideFab: true }
    }
  ]
}
