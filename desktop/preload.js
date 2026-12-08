const { contextBridge } = require('electron')

/**
 * 桌面端只是加载本地网页快照的外壳：这里只暴露运行环境标记。
 * 不提供任何更新检查 / 下载 / 安装 IPC——发新版直接换安装包。
 */
contextBridge.exposeInMainWorld('sxDesktop', {
  platform: process.platform,
  shell: true
})
