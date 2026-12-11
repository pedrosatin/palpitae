import { readFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'
import { DEMO, openSignedIn } from './support/mockApi.ts'

test.use({ viewport: { width: 320, height: 640 }, isMobile: true, hasTouch: true })

const predictions = (id: string) => `/grupos/${id}?tab=predictions`
const saveButton = (page: Page) => page.locator('[data-save-bar] > button').last()

async function fillGame(page: Page, home: string, away: string) {
  await page.getByRole('button', { name: `Aumentar placar ${home}` }).tap()
  await page.getByRole('button', { name: `Aumentar placar ${away}` }).tap()
}

async function expectFits(page: Page) {
  const panel = page.getByRole('region', { name: 'Palpite salvo' })
  const overflow = await panel.evaluate((el) => el.scrollWidth - el.clientWidth)
  expect(overflow).toBeLessThanOrEqual(1)
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
    .toBeLessThanOrEqual(320)
}

test('salvar → compartilhar o palpite → PNG do card a 320 px', async ({
  page,
  context,
}, testInfo) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await openSignedIn(page, { path: predictions(DEMO.ownerGroupId) })
  await fillGame(page, 'Flamengo', 'Palmeiras')
  await saveButton(page).tap()
  await expect(saveButton(page)).toHaveText('Tudo salvo')

  const panel = page.getByRole('region', { name: 'Palpite salvo' })
  await expect(panel).toBeVisible()
  await expect(panel).toContainText('Manda pro grupo e começa a resenha')
  const panelHeight = await panel.evaluate((el) => el.getBoundingClientRect().height)
  expect(panelHeight).toBeLessThanOrEqual(64)
  await expect(panel.getByRole('button', { name: 'WhatsApp' })).toHaveCount(0)
  await expectFits(page)

  const downloaded = page.waitForEvent('download')
  await panel.getByRole('button', { name: 'Compartilhar palpite' }).tap()
  const download = await downloaded
  expect(download.suggestedFilename()).toMatch(/^palpitae-palpite-[a-z0-9-]+\.png$/)
  const capture = testInfo.outputPath('palpite-salvo.png')
  await download.saveAs(capture)
  const png = await readFile(capture)
  expect(png.subarray(1, 4).toString()).toBe('PNG')
  expect(png.readUInt32BE(16)).toBe(1080)
  expect(png.readUInt32BE(20)).toBe(1350)
  await testInfo.attach('Card do palpite salvo', { path: capture, contentType: 'image/png' })

  await expect(panel.getByRole('status').last()).toContainText(/Imagem baixada/)
  await expectFits(page)

  const toggle = panel.getByRole('button', { name: /^Palpite salvo/ })
  await expect(toggle).toHaveAttribute('aria-expanded', 'false')
  await toggle.tap()
  await expect(toggle).toHaveAttribute('aria-expanded', 'true')
  await expect(panel.getByRole('img', { name: 'Prévia do card com os seus palpites' })).toBeVisible()
  await expectFits(page)
})

test('grupo solo: card do palpite e convite no mesmo painel a 320 px', async ({ page }) => {
  await openSignedIn(page, { path: predictions(DEMO.ownerGroupId), dataset: 'one' })
  await fillGame(page, 'Flamengo', 'Palmeiras')
  await saveButton(page).tap()

  const panel = page.getByRole('region', { name: 'Palpite salvo' })
  await expect(panel).toBeVisible()
  await expect(panel).toContainText('Manda o card e chama a galera')
  await expect(panel.getByRole('button', { name: 'Compartilhar palpite' })).toBeVisible()
  await expect(panel.getByRole('button', { name: 'WhatsApp' })).toBeHidden()
  await panel.getByRole('button', { name: /^Palpite salvo/ }).tap()
  await expect(panel.getByRole('button', { name: 'WhatsApp' })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Palpite salvo' })).toHaveCount(1)
  await expectFits(page)
})
