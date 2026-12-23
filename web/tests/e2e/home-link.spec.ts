import { expect, test, type Page } from '@playwright/test'
import { DEMO, openSignedIn } from './support/mockApi.ts'

function trackDocuments(page: Page) {
  const documents: string[] = []
  page.on('request', (request) => {
    if (request.isNavigationRequest() && request.frame() === page.mainFrame())
      documents.push(request.url())
  })
  return documents
}

test('logo do grupo volta ao painel sem recarregar e abre no topo', async ({ page }) => {
  await openSignedIn(page, { path: `/grupos/${DEMO.ownerGroupId}` })
  await expect(page.getByRole('button', { name: 'Rodada anterior' })).toBeVisible()
  await page.evaluate(() => window.scrollTo(0, 400))
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0)
  const documents = trackDocuments(page)

  await page.getByRole('link', { name: 'Palpitaê: voltar aos grupos' }).click()

  await expect(page).toHaveURL(/\/$/)
  await expect(page.getByRole('link', { name: 'Ir para a home' })).toBeVisible()
  expect(await page.evaluate(() => window.scrollY)).toBe(0)
  await page.getByRole('link', { name: 'Ir para a home' }).click()
  await expect(page.getByRole('link', { name: 'Ir para a home' })).toBeVisible()
  expect(documents).toEqual([])
})

test('palpite não salvo continua no grupo depois de sair pelo logo', async ({ page }) => {
  await openSignedIn(page, { path: `/grupos/${DEMO.ownerGroupId}` })
  const fields = page.locator('input[inputmode="numeric"]:enabled')
  const home = await fields.nth(0).getAttribute('id')
  const away = await fields.nth(1).getAttribute('id')
  await page.locator(`#${home}`).fill('7')
  await page.locator(`#${away}`).fill('6')

  await page.getByRole('link', { name: 'Palpitaê: voltar aos grupos' }).click()
  await expect(page.getByRole('link', { name: 'Ir para a home' })).toBeVisible()
  await page.goBack()

  await expect(page.locator(`#${home}`)).toHaveValue('7')
  await expect(page.locator(`#${away}`)).toHaveValue('6')
})
