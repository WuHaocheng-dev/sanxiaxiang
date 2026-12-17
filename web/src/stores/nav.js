/**
 * 导航状态 store：转场方向、路由进度条、实时在线人数、新内容提醒。
 * 由 router/index.js 的钩子驱动，App.vue 只负责渲染，避免把逻辑散在组件里。
 */
import { defineStore } from 'pinia'

export const useNavStore = defineStore('nav', {
  state: () => ({
    // 顶部进度条是否在跑（路由前置钩子置起，afterEach 置落）
    loading: false,
    // 转场方向：forward（进下一级）| back（返回）| fade（平级 Tab）
    direction: 'fade',
    // 实时：在线人数（Presence 或本地模拟）
    online: 0,
    // 实时：远端新发布内容计数（>0 时列表顶部出现"有新内容"气泡）
    fresh: 0,
    // 未读通知数（顶栏红点；由 App.vue 每次进入页面与收到 notify 事件时刷新）
    unread: 0,
    // 未读私信数（顶栏私信入口红点；由 MessagesView 与 App.vue 维护）
    dm: 0
  }),
  actions: {
    start() { this.loading = true },
    done() {
      // 留 180ms 让进度条自然收尾，避免"闪一下"造成的焦虑感
      setTimeout(() => { this.loading = false }, 180)
    },
    setDirection(d) { this.direction = d },
    setOnline(n) { this.online = Number(n) || 0 },
    bumpFresh(n = 1) { this.fresh += n },
    clearFresh() { this.fresh = 0 },
    setUnread(n) { this.unread = Number(n) || 0 },
    setDm(n) { this.dm = Number(n) || 0 }
  }
})
