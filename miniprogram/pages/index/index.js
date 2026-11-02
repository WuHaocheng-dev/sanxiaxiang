const TICKET_RE = /^[0-9a-f]{32}$/

Page({
  data: {
    ticket: '',
    state: 'init', // init | confirming | ok | error
    msg: '',
    brand: '三下乡交流平台'
  },

  onLoad(options) {
    // 扫小程序码进来时，ticket 放在 scene 里（getwxacodeunlimit 的约定）
    let scene = ''
    try {
      scene = decodeURIComponent(options.scene || '')
    } catch (e) {
      scene = ''
    }
    // 兼容直接带参数进入（开发调试用 ?ticket=xxx）
    const ticket = TICKET_RE.test(scene) ? scene : (options.ticket || '')

    if (!TICKET_RE.test(ticket)) {
      this.setData({ state: 'error', msg: '二维码无效或已过期，请回到网页重新获取。' })
      return
    }
    this.setData({ ticket })
  },

  async confirm() {
    if (this.data.state === 'confirming') return
    this.setData({ state: 'confirming', msg: '' })

    try {
      const res = await wx.cloud.callFunction({
        name: 'wxlogin',
        data: { ticket: this.data.ticket }
      })
      const r = (res && res.result) || {}
      if (r.ok) {
        this.setData({ state: 'ok' })
        wx.vibrateShort({ type: 'light' })
      } else {
        this.setData({ state: 'error', msg: r.message || '登录确认失败，请回网页刷新二维码后重试。' })
      }
    } catch (e) {
      this.setData({
        state: 'error',
        msg: '网络异常：' + ((e && e.errMsg) || '请稍后重试')
      })
    }
  },

  retry() {
    this.setData({ state: 'init', msg: '' })
  }
})
