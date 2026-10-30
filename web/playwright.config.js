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
      use: { ...devices['Desktop Chrome'] },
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
    },
  },
})
