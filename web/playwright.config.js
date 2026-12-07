// @ts-check
import { defineConfig, devices } from '@playwright/test'

/**
 * 集成测试配置：统一由 webServer 启动 dev server（5173），
 * 各模块 spec 可用相对路径（page.goto('/xxx')）或 E2E_BASE_URL 覆盖。
 * 运行：npm test（= playwright test）
 */
export default defineConfig({
  testDir: './tests',
  timeout: 30_000,
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  use: {
    baseURL: process.env.E2E_BASE_URL || 'http://127.0.0.1:5173',
    headless: true,
    viewport: { width: 1280, height: 800 },
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        // 2026-12-03：本地默认指定系统 Chrome。playwright 自带 chromium 的下载 CDN
        // 在国内经常拉不动（本机 ms-playwright 缓存里只有别的版本留下的
        // 1248，与项目要求的版本对不上号），而系统 Chrome 一定在
        // （update-source.spec.js 本来就依赖它跑 stable 频道）。
        // CI 用 PLAYWRIGHT_CHANNEL=chromium 跑安装好的 bundled Chromium。
        channel: process.env.PLAYWRIGHT_CHANNEL || 'chrome',
      },
    },
  ],
  webServer: {
    command: 'npm run dev -- --port 5173',
    url: 'http://127.0.0.1:5173',
    reuseExistingServer: true,
    timeout: 120_000,
    env: {
      // 集成测试用的本地管理口令（与 tests/profile.spec.js 注入值一致）
      VITE_SITE_ADMIN_TOKEN: 'e2e-admin-token',
      // 集成测试固定走本地演示模式。
      // 仓库里的 .env 带真实 Supabase 凭据，此时 isRemoteMode=true，
      // localStorage 里的 sx:mock-user 会被忽略，所有依赖演示登录的用例都会掉进登录页。
      // 清空这两个变量让 E2E 与线上数据彻底隔离，结果可复现、不产生真实写入。
      VITE_SUPABASE_URL: '',
      VITE_SUPABASE_ANON_KEY: '',
    },
  },
})
