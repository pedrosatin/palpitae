import { defineConfig, devices } from '@playwright/test'

const consentPort = process.env.CONSENT_TEST_PORT || '5174'
const consentUrl = `http://localhost:${consentPort}`
const smoke = !!process.env.E2E_SMOKE
const e2eBaseUrl = process.env.E2E_BASE_URL || 'http://localhost:5173'
const e2ePort = new URL(e2eBaseUrl).port || '5173'

export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: 1,
  failOnFlakyTests: true,
  workers: process.env.CI ? 4 : undefined,
  reporter: [['list'], ['html', { outputFolder: 'playwright-report', open: 'never' }]],
  use: {
    baseURL: e2eBaseUrl,
    trace: 'on-first-retry',
  },
  projects: [
    {
      name: 'chromium',
      testIgnore: /cookie-consent-layout/,
      use: { ...devices['Desktop Chrome'] },
    },
    {
      name: 'chromium-consent',
      testMatch: /cookie-consent-layout/,
      use: { ...devices['Desktop Chrome'], baseURL: consentUrl },
    },
  ].slice(0, smoke ? 1 : undefined),
  webServer: [
    {
      command: `VITE_API_URL=${e2eBaseUrl}/api VITE_TBBC_SITE_KEY=e2e npm run dev -- --port ${e2ePort} --strictPort --bypass-lock`,
      url: e2eBaseUrl,
      reuseExistingServer: !process.env.CI,
    },
    {
      command: `VITE_GA_MEASUREMENT_ID=${process.env.REAL_GTAG_ID || 'G-TEST123'} VITE_API_URL=${consentUrl}/api VITE_AUTH_URL=${consentUrl} npm run dev -- --port ${consentPort} --strictPort --bypass-lock`,
      url: consentUrl,
      reuseExistingServer: !process.env.CI,
    },
  ].slice(0, smoke ? 1 : undefined),
})
