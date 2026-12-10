import { expect, test } from '@playwright/test'
import { DEMO, openSignedIn } from './support/mockApi.ts'

const path = `/grupos/${DEMO.ownerGroupId}?tab=predictions`

test.use({ viewport: { width: 320, height: 640 }, isMobile: true, hasTouch: true })

test('card de fim de rodada a 320 px: rei, lanterna, cravadas e compartilhar', async ({
  page,
}) => {
  await openSignedIn(page, { path })
  await page.getByRole('button', { name: 'Rodada anterior' }).tap()

  const summary = page.getByRole('region', { name: 'Resumo da rodada' })
  await expect(summary).toBeVisible()
  await expect(summary.getByText(/Rafa levou o título de rei da rodada/)).toBeVisible()
  await expect(summary.getByText(/Bia ficou com a lanterna da rodada/)).toBeVisible()
  await expect(summary.getByText(/cravaram .+ placares? exatos/)).toBeVisible()
  await expect(summary.getByRole('button', { name: 'Compartilhar rodada' })).toBeVisible()

  const scrollWidth = await summary.evaluate((el) => el.scrollWidth)
  const clientWidth = await summary.evaluate((el) => el.clientWidth)
  expect(scrollWidth).toBeLessThanOrEqual(clientWidth + 1)

  const pageScroll = await page.evaluate(() => document.documentElement.scrollWidth)
  expect(pageScroll).toBeLessThanOrEqual(321)
})

test('rodada em andamento não mostra o resumo de fim de rodada', async ({ page }) => {
  await openSignedIn(page, { path })
  await expect(page.getByRole('region', { name: 'Resumo da rodada' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Compartilhar rodada' })).toHaveCount(0)
})
