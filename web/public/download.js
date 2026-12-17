/**
 * 入口页增强脚本（CSP 为 script-src 'self'，所以只能外链，不能内联）
 *
 * 只做两件事：
 *  1. 拉 /content/updates.json，把最近 3 条更新记录渲染到「最近更新」；
 *  2. 拉不到就留一句兜底文案，页面其余部分照常可读（不依赖 JS）。
 *
 * 版本号/日期仍由 deploy-cf.mjs 在装配时改写 HTML，不在这里算。
 */
(function () {
  'use strict'

  var box = document.getElementById('notes-list')
  if (!box) return

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;')
  }

  function render(data) {
    var notes = data && Array.isArray(data.notes) ? data.notes.slice(0, 3) : []
    if (!notes.length) {
      box.innerHTML = '<div class="notes-empty">暂时还没有更新记录，先打开网页版逛逛吧。</div>'
      return
    }
    box.innerHTML = notes.map(function (n, i) {
      var v = n && n.version ? 'v' + n.version : '更新'
      var d = n && n.date ? n.date : ''
      var t = n && n.title ? n.title : ''
      var items = (n && Array.isArray(n.highlights)) ? n.highlights : []
      return '<article class="note">' +
        '<div class="note-h">' +
          '<span class="note-v' + (i > 0 ? ' old' : '') + '">' + esc(v) + '</span>' +
          (d ? '<span class="note-d">' + esc(d) + '</span>' : '') +
        '</div>' +
        (t ? '<h3>' + esc(t) + '</h3>' : '') +
        (items.length
          ? '<ul>' + items.map(function (h) { return '<li>' + esc(h) + '</li>' }).join('') + '</ul>'
          : '') +
      '</article>'
    }).join('')
  }

  fetch('/content/updates.json', { cache: 'no-store' })
    .then(function (r) { return r.ok ? r.json() : null })
    .then(function (data) { if (data) render(data) })
    .catch(function () { /* 拉不到就保留「正在载入」以外的静态兜底 */ })
})()
