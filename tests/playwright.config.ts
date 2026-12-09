import fs from 'node:fs';
import { defineConfig, devices } from '@playwright/test';

const localChrome =
  !process.env.CI && fs.existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : undefined;

export default defineConfig({
  testDir: '.',
  testMatch: ['**/*.spec.ts'],
  timeout: 120000,
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: 0,
  workers: 1,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: 'http://127.0.0.1:8766',
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    video: process.env.CI ? 'retain-on-failure' : 'off',
    viewport: { width: 390, height: 844 },
    launchOptions: localChrome ? { executablePath: localChrome } : undefined,
  },
  outputDir: '../test-results',
  webServer: {
    command: 'npm run preview',
    url: 'http://127.0.0.1:8766',
    reuseExistingServer: !process.env.CI,
    timeout: 30000,
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
});
