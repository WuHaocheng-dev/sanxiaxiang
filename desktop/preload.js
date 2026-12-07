const { contextBridge } = require('electron')

/**
 * 桌面端只是加载线上页面的外壳：这里只暴露运行环境标记。
 * 不提供任何更新检查 / 下载 / 安装 IPC，避免请求已下线的更新源。
 */
contextBridge.exposeInMainWorld('sxDesktop', {
  platform: process.platform,
  shell: true,
  // 兼容网页端 UpdateCenter 的环境判断：明确返回“不支持应用内更新”。
  getEnv: async () => ({
    version: null,
    packaged: true,
    state: {
      status: 'unsupported',
      currentVersion: null,
      message: '桌面端不提供应用内更新，请下载新安装包覆盖安装。'
    }
  }),
  onState: () => () => {}
})
