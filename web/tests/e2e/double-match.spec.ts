import { expect, test, type Page } from '@playwright/test'
import { DEMO, openSignedIn } from './support/mockApi.ts'

const doubled = (page: Page, home: string) =>
  page.getByRole('group', { name: new RegExp(`^${home} contra .*jogo em dobro$`) })
const picker = (page: Page) => page.getByRole('combobox', { name: 'Jogo em dobro da rodada' })

test.use({ viewport: { width: 320, height: 640 }, isMobile: true, hasTouch: true })

test('escolhe e troca o jogo em dobro a 320 px, sem rolar para o lado', async ({ page }) => {
  await openSignedIn(page, { path: `/grupos/${DEMO.ownerGroupId}?tab=predictions` })

  const select = picker(page)
  await expect(select).toBeAttached({ timeout: 10_000 })
  await select.scrollIntoViewIfNeeded()
  expect((await select.boundingBox())?.height).toBeGreaterThanOrEqual(44)

  const flamengo = await select.locator('option', { hasText: 'Flamengo' }).getAttribute('value')
  await select.selectOption(flamengo!)
  await expect(doubled(page, 'Flamengo')).toBeVisible()
  await expect(select).toHaveValue(flamengo!)

  const gremio = await select.locator('option', { hasText: 'Grêmio' }).getAttribute('value')
  await select.selectOption(gremio!)
  await expect(doubled(page, 'Grêmio')).toBeVisible()
  await expect(doubled(page, 'Flamengo')).toHaveCount(0)

  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  )
  expect(overflow).toBeLessThanOrEqual(0)
})
