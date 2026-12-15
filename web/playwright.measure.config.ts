import { defineConfig } from '@playwright/test'
import base from './playwright.config'

const port = process.env.MEASURE_PORT || '5180'

export default defineConfig({
  ...base,
  use: { ...base.use, baseURL: `http://localhost:${port}` },
  webServer: [
    {
      command: `VITE_API_URL=http://localhost:${port}/api VITE_TBBC_SITE_KEY=e2e npm run dev -- --port ${port} --strictPort`,
      url: `http://localhost:${port}`,
      reuseExistingServer: false,
    },
  ],
})
