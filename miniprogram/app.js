// 小程序只干一件事：给网页当「扫码确认器」。
// 真正的小程序业务（实践档案、社区）都在网页和客户端里，这里刻意不做第二套。
App({
  onLaunch() {
    if (!wx.cloud) {
      console.error('请使用 2.2.3 或以上基础库以使用云能力')
      return
    }
    wx.cloud.init({ env: wx.cloud.DYNAMIC_CURRENT_ENV, traceUser: true })
  }
})
