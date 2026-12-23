import type { Page } from '@playwright/test'

export async function gate(page: Page, pattern: RegExp) {
  let release!: () => void
  const open = new Promise<void>((done) => {
    release = done
  })
  await page.route(pattern, async (route) => {
    await open
    await route.fallback()
  })
  return release
}
