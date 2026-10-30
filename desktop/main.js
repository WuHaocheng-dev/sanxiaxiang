const { app, BrowserWindow, Menu, ipcMain, shell } = require('electron')
const path = require('path')
const fs = require('fs')

/**
 * ============================================================
 *  三下乡交流平台 · 桌面端主进程
 *  ------------------------------------------------------------
 *  职责只有三件：
 *   1. 开窗（带版本指纹的标题，便于确认「打开的是不是新版」）
 *   2. 自动更新（检查 → 下载 → 重启安装，全链路在主进程里跑）
 *   3. 把更新状态通过 preload 桥推给界面
 * ============================================================
 */

/* ---------------- 构建指纹 ---------------- */

function readBuildInfo() {
  try {
    return JSON.parse(fs.readFileSync(path.join(__dirname, 'dist', 'build-info.json'), 'utf8'))
  } catch {
    return null
  }
}

const buildInfo = readBuildInfo()
const APP_VERSION = buildInfo?.version || app.getVersion()
const APP_TITLE = buildInfo
  ? `三下乡交流平台 v${buildInfo.version} · 构建于 ${buildInfo.builtAt}`
  : `三下乡交流平台 v${APP_VERSION}`

/* ---------------- 更新源配置 ---------------- */

/** 当前探测成功的可用源（启动时在候选列表里挑一个真的能连上的） */
let activeBase = ''

function normalizeBase(u) {
  return String(u || '').trim().replace(/\/+$/, '')
}

/**
 * 更新源按优先级合并，后读到的排前面：
 *   1. 环境变量 SX_UPDATE_URL（可多个，逗号/分号分隔；测试与运维现场切换用）
 *   2. 用户级覆盖 %APPDATA%/<应用名>/update.config.json（安装目录不可写时的救急手段，
 *      不用重新打包就能换源）
 *   3. 打包内置的 update.config.json
 * 多个源的好处：主站被墙 / CDN 欠费时自动换备用源，不至于全员卡在旧版本。
 */
function readUpdateConfig() {
  const defaults = { baseUrl: '', baseUrls: [], channel: 'stable', checkOnStart: true, checkIntervalHours: 4 }
  const merged = { ...defaults }
  const collected = []

  const absorb = (raw) => {
    if (!raw || typeof raw !== 'object') return
    const single = normalizeBase(raw.baseUrl)
    if (single) collected.push(single)
    if (Array.isArray(raw.baseUrls)) {
      for (const u of raw.baseUrls) {
        const b = normalizeBase(u)
        if (b) collected.push(b)
      }
    }
    for (const k of ['channel', 'checkOnStart', 'checkIntervalHours']) {
      if (raw[k] !== undefined) merged[k] = raw[k]
    }
  }

  // 先读内置，再读用户覆盖（用户覆盖优先，所以后 push）
  try {
    absorb(JSON.parse(fs.readFileSync(path.join(__dirname, 'update.config.json'), 'utf8')))
  } catch { /* 配置缺失时保持默认：不启用远端检查 */ }
  try {
    absorb(JSON.parse(fs.readFileSync(path.join(app.getPath('userData'), 'update.config.json'), 'utf8')))
  } catch { /* 没有用户级覆盖是常态 */ }

  const envBase = String(process.env.SX_UPDATE_URL || '')
    .split(/[,;]/)
    .map(normalizeBase)
    .filter(Boolean)
    .reverse() // reverse 之后统一 unshift，保证环境变量排最前
  for (const b of envBase) collected.unshift(b)

  if (process.env.SX_UPDATE_CHANNEL) merged.channel = process.env.SX_UPDATE_CHANNEL

  merged.baseUrls = [...new Set(collected)]
  merged.baseUrl = merged.baseUrls[0] || ''
  return merged
}

const updateConfig = readUpdateConfig()

/** 便携版是自解压的单文件，无法自我替换 —— 只能引导用户手动下载。 */
const IS_PORTABLE = Boolean(process.env.PORTABLE_EXECUTABLE_DIR)

/** 频道目录地址，可指定源；不给就用已探测成功的源 */
function feedUrl(base = activeBase || updateConfig.baseUrl) {
  const b = normalizeBase(base)
  if (!b) return ''
  const channel = String(updateConfig.channel || 'stable').replace(/^\/+|\/+$/g, '')
  return `${b}/${channel}/`
}

/** 探活：只看清单文件能不能取到，4 秒超时，失败立刻换下一个源 */
function probeSource(base, channel, timeoutMs = 4000) {
  return new Promise((resolve) => {
    let settled = false
    const done = (v) => { if (!settled) { settled = true; resolve(v) } }
    try {
      const url = new URL(`${base}/${channel}/latest.json`)
      const mod = url.protocol === 'http:' ? require('http') : require('https')
      const req = mod.get(url, { timeout: timeoutMs, headers: { 'user-agent': `Sanxiaxiang/${APP_VERSION}` } }, (res) => {
        res.resume()
        done(res.statusCode >= 200 && res.statusCode < 400)
      })
      req.on('timeout', () => { req.destroy(); done(false) })
      req.on('error', () => done(false))
    } catch {
      done(false)
    }
  })
}

/** 依次探活候选源，返回第一个可用的 */
async function resolveFeedBase() {
  if (activeBase) return activeBase
  const channel = String(updateConfig.channel || 'stable').replace(/^\/+|\/+$/g, '')
  for (const base of updateConfig.baseUrls) {
    if (await probeSource(base, channel)) {
      activeBase = base
      return base
    }
    console.warn('[update] 更新源不可达，尝试下一个：', base)
  }
  return ''
}

/* ---------------- 更新状态机 ---------------- */

/**
 * status 取值：
 *   unsupported      环境不支持（便携版 / 开发模式 / 未配置更新源）
 *   idle             空闲
 *   checking         检查中
 *   available        有新版本，等待用户确认
 *   not-available    已是最新
 *   downloading      下载中（带 percent）
 *   downloaded       已下载完成，等待重启安装
 *   error            出错（带可读原因）
 */
let state = {
  status: 'idle',
  currentVersion: APP_VERSION,
  version: null,
  notes: [],
  releasedAt: null,
  percent: 0,
  bytesPerSecond: 0,
  transferred: 0,
  total: 0,
  canAutoUpdate: !IS_PORTABLE && app.isPackaged && Boolean(feedUrl()),
  manualDownloadUrl: feedUrl() ? `${feedUrl()}latest.json` : null,
  message: ''
}

let mainWindow = null
let updater = null
let checkTimer = null

function pushState(patch) {
  state = { ...state, ...patch }
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('update:state', state)
  }
}

function setStatus(status, extra = {}) {
  pushState({ status, ...extra })
}

/* 记住用户点过「稍后再说」的版本，避免每次启动都弹 */
function dismissFile() {
  return path.join(app.getPath('userData'), 'update-dismissed.json')
}
function readDismissed() {
  try {
    return JSON.parse(fs.readFileSync(dismissFile(), 'utf8')).version || null
  } catch {
    return null
  }
}
function writeDismissed(version) {
  try {
    fs.writeFileSync(dismissFile(), JSON.stringify({ version, at: new Date().toISOString() }))
  } catch { /* 无权写入时忽略，最多多弹一次 */ }
}

/* ---------------- 更新器装配 ---------------- */

async function setupUpdater() {
  if (IS_PORTABLE) {
    setStatus('unsupported', {
      message: '便携版无法自我替换。请下载新版安装包覆盖使用。'
    })
    return
  }
  if (!app.isPackaged) {
    setStatus('unsupported', {
      message: '开发模式下不检查更新（自动更新只在安装版中生效）。'
    })
    return
  }
  if (!updateConfig.baseUrls.length) {
    setStatus('unsupported', {
      message: '尚未配置更新源。请在 update.config.json 填入发布地址。'
    })
    return
  }

  // 多源：先挑一个真的能连上的，避免主站挂了就永远收不到更新
  const resolved = await resolveFeedBase()
  if (!resolved) {
    setStatus('error', {
      message: `更新源暂时无法访问（已尝试 ${updateConfig.baseUrls.length} 个地址）`
    })
    return
  }
  const url = feedUrl(resolved)

  // 延迟加载：开发模式下没必要拉起整个更新器
  const { autoUpdater } = require('electron-updater')
  updater = autoUpdater

  updater.autoDownload = false          // 由用户决定何时下载，不偷跑流量
  updater.autoInstallOnQuit = true      // 下载完成后正常退出会自动装
  updater.allowPrerelease = false
  updater.logger = null                 // 交给下面的事件统一呈现

  try {
    updater.setFeedURL({ provider: 'generic', url, channel: updateConfig.channel })
  } catch (err) {
    setStatus('error', { message: `更新源地址无效：${err.message}` })
    return
  }

  updater.on('checking-for-update', () => setStatus('checking', { message: '' }))

  updater.on('update-available', (info) => {
    const dismissed = readDismissed()
    setStatus('available', {
      version: info.version,
      releasedAt: info.releaseDate || null,
      notes: normalizeNotes(info.releaseNotes),
      // 用户明确点过「稍后」的版本，仍然记录状态但不主动横幅弹出（由界面判断）
      suppressed: dismissed === info.version,
      message: ''
    })
  })

  updater.on('update-not-available', () => {
    setStatus('not-available', { version: null, message: '已是最新版本' })
  })

  updater.on('download-progress', (p) => {
    pushState({
      status: 'downloading',
      percent: Math.round(p.percent || 0),
      bytesPerSecond: p.bytesPerSecond || 0,
      transferred: p.transferred || 0,
      total: p.total || 0
    })
  })

  updater.on('update-downloaded', (info) => {
    setStatus('downloaded', {
      version: info.version,
      percent: 100,
      message: '安装包已就绪，重启后完成更新'
    })
  })

  updater.on('error', (err) => {
    setStatus('error', {
      message: humanizeError(err),
      // 出错时保留版本信息，界面可以退化为「手动下载」
      version: state.version
    })
  })

  if (updateConfig.checkOnStart) {
    // 启动后 6 秒再查：不跟开屏动画和首屏请求抢带宽
    setTimeout(() => checkForUpdates('startup'), 6000)
  }
  const hours = Number(updateConfig.checkIntervalHours) || 0
  if (hours > 0) {
    checkTimer = setInterval(() => checkForUpdates('interval'), hours * 3600 * 1000)
  }
}

function normalizeNotes(notes) {
  if (!notes) return []
  const text = typeof notes === 'string'
    ? notes
    : Array.isArray(notes)
      ? notes.map((n) => n.note || '').join('\n')
      : ''
  return text
    .replace(/<[^>]+>/g, '')
    .split('\n')
    .map((s) => s.replace(/^[-*•]\s*/, '').trim())
    .filter(Boolean)
    .slice(0, 12)
}

function humanizeError(err) {
  const msg = String(err?.message || err || '')
  if (/ENOTFOUND|EAI_AGAIN|ERR_NAME_NOT_RESOLVED/i.test(msg)) return '无法连接更新服务器，请检查网络'
  if (/ETIMEDOUT|ECONNRESET|ECONNREFUSED/i.test(msg)) return '连接更新服务器超时'
  if (/404/.test(msg)) return '更新源上没有找到版本清单（latest.yml）'
  if (/sha512|checksum/i.test(msg)) return '安装包校验失败，可能下载不完整，请重试'
  if (/net::ERR/i.test(msg)) return '网络请求失败'
  return msg || '检查更新失败'
}

async function checkForUpdates(reason = 'manual') {
  if (!updater) {
    return { ok: false, reason: 'unsupported', message: state.message }
  }
  try {
    setStatus('checking', { message: '' })
    const result = await updater.checkForUpdates()
    if (!result?.updateInfo) return { ok: true, status: 'not-available' }
    return { ok: true, status: result.updateInfo.version !== APP_VERSION ? 'available' : 'not-available' }
  } catch (err) {
    setStatus('error', { message: humanizeError(err) })
    return { ok: false, message: humanizeError(err) }
  }
}

/* ---------------- IPC ---------------- */

ipcMain.handle('update:env', () => ({
  version: APP_VERSION,
  builtAt: buildInfo?.builtAt || null,
  platform: process.platform,
  portable: IS_PORTABLE,
  packaged: app.isPackaged,
  feedConfigured: Boolean(feedUrl()),
  feedUrl: feedUrl() || null,
  feedCandidates: updateConfig.baseUrls,
  channel: updateConfig.channel,
  state
}))

ipcMain.handle('update:check', () => checkForUpdates('manual'))

ipcMain.handle('update:download', async () => {
  if (!updater) return { ok: false, message: state.message }
  if (state.status === 'downloading') return { ok: true }
  try {
    // 下载失败（断网 / 校验不过）不应该把整个更新锁死，允许重试
    await updater.downloadUpdate()
    return { ok: true }
  } catch (err) {
    setStatus('error', { message: humanizeError(err) })
    return { ok: false, message: humanizeError(err) }
  }
})

ipcMain.handle('update:install', () => {
  if (!updater || state.status !== 'downloaded') {
    return { ok: false, message: '安装包尚未就绪' }
  }
  // isSilent=false：走正常安装向导的快捷路径；isForceRunAfter=true：装完自动拉起新版本
  setImmediate(() => {
    try {
      updater.quitAndInstall(false, true)
    } catch (err) {
      setStatus('error', { message: `启动安装失败：${err.message}` })
    }
  })
  return { ok: true }
})

ipcMain.handle('update:dismiss', (_e, version) => {
  if (version) writeDismissed(version)
  pushState({ suppressed: true })
  return { ok: true }
})

ipcMain.handle('update:open-download', () => {
  const url = feedUrl()
  if (!url) return { ok: false, message: '尚未配置下载地址' }
  shell.openExternal(url)
  return { ok: true }
})

/* ---------------- 窗口 ---------------- */

function createWindow() {
  const win = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 980,
    minHeight: 620,
    resizable: true,
    title: APP_TITLE,
    backgroundColor: '#FAF9F7',
    // 顶栏与页面底色一致，避免 Windows 上出现一条突兀的白边
    titleBarStyle: 'default',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      spellcheck: false
    }
  })

  win.on('page-title-updated', (e) => e.preventDefault())

  // 站内不应出现新窗口：外链一律交给系统浏览器，防止钓鱼页在应用内伪装
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url)
    return { action: 'deny' }
  })

  win.loadFile(path.join(__dirname, 'dist', 'index.html'))
  return win
}

app.whenReady().then(() => {
  Menu.setApplicationMenu(null)
  mainWindow = createWindow()
  mainWindow.on('closed', () => { mainWindow = null })

  // 先探活可用源（最多 4s×N），失败也不影响启动
  setupUpdater().catch((err) => {
    setStatus('error', { message: `更新模块初始化失败：${err?.message || err}` })
  })

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      mainWindow = createWindow()
      // 重开窗口时把当前状态补推一次，界面上不会因为错过事件而空白
      if (mainWindow) mainWindow.webContents.once('did-finish-load', () => {
        mainWindow.webContents.send('update:state', state)
      })
    }
  })
})

app.on('before-quit', () => {
  if (checkTimer) clearInterval(checkTimer)
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
