/**
 * 下载页增强脚本（CSP 为 script-src 'self'，所以只能外链，不能内联）
 *
 * 只做一件事，且不影响「JS 挂了也能下载」：
 *  - 微信内置浏览器里提示改用系统浏览器 —— 微信会拦截 apk/exe 下载，
 *    而我们的宣传几乎全在微信群，这个提示是刚需。
 *
 * 版本号/日期由 deploy-cf.mjs 在装配时直接改写 HTML，不再请求更新清单。
 */
(function () {
  'use strict'

  // 微信内提示
  if (/MicroMessenger/i.test(navigator.userAgent)) {
    var bar = document.getElementById('wxbar')
    if (bar) bar.hidden = false
    document.body.classList.add('in-wechat')
  }
})()
