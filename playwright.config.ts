import { defineConfig } from '@playwright/test'
export default defineConfig({
  testDir: './tests',
  testMatch: '**/*.spec.ts',
  workers: 1,
  timeout: 40000,
  use: {
    baseURL: 'http://127.0.0.1:8799',
    channel: process.env.CHROME_CHANNEL || 'chrome',
    trace: 'retain-on-failure',
  },
  webServer: {
    command: 'node ops/dev.mjs --isolated',
    url: 'http://127.0.0.1:8799/api/v1/state',
    timeout: 80000,
    reuseExistingServer: false,
  },
})
