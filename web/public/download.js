/**
 * 下载页增强脚本（CSP 为 script-src 'self'，所以只能外链，不能内联）
 *
 * 只做两件事，且都不影响「JS 挂了也能下载」：
 *  1. 微信内置浏览器里提示改用系统浏览器 —— 微信会拦截 apk/exe 下载，
 *     而我们的宣传几乎全在微信群，这个提示是刚需。
 *  2. 从 /update/stable/latest.json 读真实版本号与文件体积，
 *     避免发版后页面还写着旧版本、旧大小。
 */
(function () {
  'use strict'

  // ---- 1. 微信内提示 ----
  if (/MicroMessenger/i.test(navigator.userAgent)) {
    var bar = document.getElementById('wxbar')
    if (bar) bar.hidden = false
    document.body.classList.add('in-wechat')
  }

  // ---- 2. 清单驱动版本信息 ----
  function setText(sel, text) {
    document.querySelectorAll(sel).forEach(function (el) { el.textContent = text })
  }

  fetch('/update/stable/latest.json', { cache: 'no-store' })
    .then(function (r) { return r.ok ? r.json() : null })
    .catch(function () { return null })
    .then(function (m) {
      if (!m || !m.version) return
      var ver = String(m.version)
      setText('[data-ver]', 'v' + ver)
      setText('[data-vernum]', ver)

      var size = function (n) { return (n / 1048576).toFixed(1) + ' MB' }
      var w = m.platforms && m.platforms.windows
      var a = m.platforms && m.platforms.android
      if (w && w.size) setText('[data-size="setup"]', size(w.size))
      if (a && a.size) setText('[data-size="apk"]', size(a.size))

      if (m.releasedAt) {
        var d = new Date(m.releasedAt)
        if (!isNaN(d.getTime())) {
          setText('[data-date]', d.getFullYear() + ' 年 ' + (d.getMonth() + 1) + ' 月 ' + d.getDate() + ' 日')
        }
      }
    })
})()
