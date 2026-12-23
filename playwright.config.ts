import { defineConfig } from '@playwright/test'
export default defineConfig({
  testDir: 'test',
  testMatch: '**/*.spec.ts',
  workers: 1,
  expect: { timeout: 15000 },
  webServer: {
    command: 'npm run dev -- --host 127.0.0.1 --port 5194 --strictPort --mode test',
    url: 'http://127.0.0.1:5194',
    reuseExistingServer: false,
    env: { VITE_PUSH_KEY: 'test' },
  },
  use: {
    actionTimeout: 15000,
    channel: 'chrome',
    baseURL: 'http://127.0.0.1:5194',
    timezoneId: 'Asia/Kolkata',
  },
})
