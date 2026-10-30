const { contextBridge, ipcRenderer } = require('electron')

/**
 * 渲染进程与主进程之间唯一的通道。
 * 只暴露「更新」相关的四个动作 + 一个状态订阅，其余一律不开放。
 * 渲染层拿到的是 Promise 与只读事件，无法触达 fs / child_process / Node 环境。
 */
contextBridge.exposeInMainWorld('sxDesktop', {
  platform: process.platform,
  getEnv: () => ipcRenderer.invoke('update:env'),

  check: () => ipcRenderer.invoke('update:check'),
  download: () => ipcRenderer.invoke('update:download'),
  install: () => ipcRenderer.invoke('update:install'),
  dismiss: (version) => ipcRenderer.invoke('update:dismiss', version),
  openDownloadPage: () => ipcRenderer.invoke('update:open-download'),

  /** 订阅状态变化，返回取消订阅函数 */
  onState: (cb) => {
    const handler = (_e, state) => cb(state)
    ipcRenderer.on('update:state', handler)
    return () => ipcRenderer.removeListener('update:state', handler)
  }
})
