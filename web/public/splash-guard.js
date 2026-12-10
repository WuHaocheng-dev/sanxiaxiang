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
    // 图片走 jsDelivr（读公开的 sx-images 仓库），不走本站 —— *.pages.dev 这条
    // 链路在国内只有 8KB/s，而 jsDelivr 实测 78–104KB/s。必须和 <picture> 里
    // 拼出的地址完全一致，否则等于白下两份。
    l.href = 'https://cdn.jsdelivr.net/gh/WuHaocheng-dev/sx-images@main/gallery/hero-' + s + '-' + w + 'w.' + fmt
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

  // ③ 展示字体（300KB 思源宋体子集）延后加载。
  //
  //    缘由：浏览器一旦看到用 'SX Serif' 的文字就立刻发请求，于是开屏字标
  //    一出现，300KB 字体就和首屏大图（1200w AVIF，70KB）抢同一条跨境窄带。
  //    实测弱网下这条带只有 8KB/s 上下 —— 字体要 37 秒才完，首屏图被拖到
  //    半分钟不显。图片是用户第一眼要看的，字体只是字形的讲究，先后必须颠倒。
  //    做法：把 @font-face 声明从这里注入，注入时机取「首屏图已落地」；
  //    在此之前标题走系统宋体，注入后浏览器自动重排成思源宋体。
  var FONT_CSS =
    "@font-face{font-family:'SX Serif';" +
    "src:url('/fonts/sx-serif-display.woff2') format('woff2');" +
    'font-weight:600;font-style:normal;font-display:swap;unicode-range:U+0-10FFFF}'
  var fontInjected = false
  function loadDisplayFont() {
    if (fontInjected) return
    fontInjected = true
    try {
      var st = document.createElement('style')
      st.setAttribute('data-sx-display-font', '')
      st.appendChild(document.createTextNode(FONT_CSS))
      document.head.appendChild(st)
    } catch (e) {
      /* 注入失败就一直是系统宋体，可读性不受影响 */
    }
  }

  document.addEventListener('DOMContentLoaded', function () {
    var img = document.querySelector('.hero-bg img, .ph-bg img')
    if (!img) {
      // 非首页（详情页等）没有 Hero 图，直接放行
      loadDisplayFont()
      return
    }
    if (img.complete && img.naturalWidth) {
      loadDisplayFont()
    } else {
      img.addEventListener('load', loadDisplayFont)
      img.addEventListener('error', loadDisplayFont)
    }
  })

  // 兜底：图被 JS 换掉、事件丢失时，window.load 之后一定注入；
  // 再退一步 12 秒硬兜底，保证任何情况下都不会永远停在系统宋体。
  window.addEventListener('load', loadDisplayFont)
  window.setTimeout(loadDisplayFont, 12000)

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
