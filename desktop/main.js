const { app, BrowserWindow, Menu, shell } = require('electron')
const path = require('path')
const fs = require('fs')

/**
 * ============================================================
 *  三下乡交流平台 · 桌面端主进程
 *  ------------------------------------------------------------
 *  桌面端只做一件事：打开本地构建快照的窗口。
 *  不检查更新、不请求 release-channel、不加载 electron-updater。
 *  发新版本时直接替换安装包即可。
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

let mainWindow = null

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

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      mainWindow = createWindow()
    }
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
