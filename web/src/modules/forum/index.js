/**
 * forum 交流社区 模块注册表
 * 路由：/forum 列表 · /forum/new 发帖 · /forum/:id 详情 · /notifications 通知中心
 * 同时注册离线重放 handler（offline.js flush 时按 type 回调）。
 */
import api from '../../services/api.js'

// 弱网重放路由：离线时排队的 forum.createPost 在此消费（online 事件触发 flush）
if (typeof window !== 'undefined') {
  window.__offlineHandlers = window.__offlineHandlers || {}
  window.__offlineHandlers['forum.createPost'] = (payload) => api.createForumPost(payload)
}

export default {
  id: 'forum',
  name: '交流社区',
  order: 20,
  navTitle: '交流社区',
  routes: [
    {
      path: '/forum',
      name: 'forum',
      component: () => import('./ForumListView.vue'),
      meta: { title: '交流社区' }
    },
    {
      path: '/forum/new',
      name: 'forum-compose',
      component: () => import('./ForumComposeView.vue'),
      // hideFab：这个页面自己就是"发布"，全局发布钮压住提交按钮只会让人误点
      meta: { title: '发布帖子', hideFab: true }
    },
    {
      path: '/forum/:id',
      name: 'forum-detail',
      component: () => import('./ForumDetailView.vue'),
      // noFab：详情页底部有回帖输入框，红圆钮正好压在发送区上
      meta: { title: '帖子详情', noFab: true }
    },
    {
      path: '/notifications',
      name: 'notifications',
      component: () => import('./NotificationsView.vue'),
      meta: { title: '通知中心' }
    }
  ]
}
