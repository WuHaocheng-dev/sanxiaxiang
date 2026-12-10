/* 开屏守护：抽成外部文件，避免内联脚本被 CSP（script-src 'self'）拦截 */
(function () {
  // ① 首屏大图按月预加载：四季 Hero 图随月份换景，静态 preload 会下错季。
  //    这里在 head 里同步执行（body 尚未解析），保证 LCP 图片尽早开始下载。
  //
  //    预加载必须和 <picture> 最终选中的那一个文件**完全一致**，否则就是白下两份。
  //    所以这里把选择规则写死成两边同一套：
  //      档位 = 视口宽 × DPR 向上取到 [800,1200,1600]；
  //      格式 = 能解 avif 就 avif，否则 webp。
  //    avif 支持度用 canvas.toDataURL 同步探测——这是少数不需要异步等 onload 的办法，
  //    而预加载恰恰必须在解析阶段就决定，等不了。
  try {
    var m = new Date().getMonth() + 1
    var s = m >= 3 && m <= 5 ? 'spring' : m >= 6 && m <= 8 ? 'summer' : m >= 9 && m <= 11 ? 'autumn' : 'winter'
    // 节气主题色：把季节写到 <html> 上，theme.css 据此切换点缀色（春青/夏绿/秋赭/冬灰蓝）。
    // 必须在这里同步执行：等 main.js 再设置会晚于首屏绘制，颜色会闪一下。
    document.documentElement.setAttribute('data-season', s)

    var need = (window.innerWidth || 390) * (window.devicePixelRatio || 1)
    var w = need > 1200 ? 1600 : need > 800 ? 1200 : 800
    var fmt = 'webp'
    try {
      var cv = document.createElement('canvas')
      cv.width = cv.height = 1
      if (cv.toDataURL('image/avif').indexOf('data:image/avif') === 0) fmt = 'avif'
    } catch (e2) {
      /* 探测失败按 webp 处理：webp 覆盖率比 avif 高得多 */
    }
    var l = document.createElement('link')
    l.rel = 'preload'
    l.as = 'image'
    l.href = '/content/gallery/hero-' + s + '-' + w + 'w.' + fmt
    l.setAttribute('fetchpriority', 'high')
    document.head.appendChild(l)
  } catch (e) {
    /* 预加载失败不影响开屏；图片仍会由 <picture> 正常请求 */
  }

  // ② 会话内二次进入用快速版：避免每次刷新都强迫看完 2 秒动画
  try {
    if (sessionStorage.getItem('sx:splash-seen')) {
      document.documentElement.className += ' splash-fast'
    }
  } catch (e) {
    /* 隐私模式禁用 storage 时按首次处理 */
  }

  // 兜底：无论 main.js 是否执行成功，2.8s 后必定退场，避免启动屏永久挡住用户
  window.setTimeout(function () {
    var el = document.getElementById('boot-splash')
    if (el && !el.classList.contains('is-done')) {
      el.classList.add('is-done')
      var app = document.getElementById('app')
      if (app) app.classList.add('is-live')
    }
  }, 2800)
})()
