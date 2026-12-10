import { expect, test } from '@playwright/test'
import { DEMO, openSignedIn } from './support/mockApi.ts'

test.use({ viewport: { width: 320, height: 740 }, isMobile: true, hasTouch: true })

test('dono continua o grupo na próxima temporada a 320 px', async ({ page }) => {
  await openSignedIn(page, { path: `/grupos/${DEMO.finishedGroupId}` })

  const banner = page.getByRole('region', { name: 'Próxima temporada' })
  await expect(banner).toBeVisible()
  await expect(banner).toContainText(/Continuar no Brasileirão/)
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)

  await banner.getByRole('button', { name: 'Continuar na próxima temporada' }).click()
  await expect(page).toHaveURL(new RegExp(`/grupos/${DEMO.nextSeasonGroupId}`))
  await expect(page.getByRole('heading', { name: 'Bolão da Temporada Passada' })).toBeVisible()
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)

  await page.goto(`http://localhost:5173/grupos/${DEMO.finishedGroupId}`)
  const again = page.getByRole('region', { name: 'Próxima temporada' })
  await expect(again).toContainText(/Grupo de 2027 já criado/)
  await again.getByRole('button', { name: 'Abrir grupo 2027' }).click()
  await expect(page).toHaveURL(new RegExp(`/grupos/${DEMO.nextSeasonGroupId}`))
})

test('membro aceita o convite da próxima temporada no painel a 320 px', async ({ page }) => {
  await openSignedIn(page, { path: '/', withSeasonInvite: true })

  const panel = page.getByRole('region', { name: 'Convites da próxima temporada' })
  await expect(panel).toBeVisible()
  await expect(panel).toContainText('Bolão da Temporada Passada')
  await expect(panel).toContainText(/Brasileirão Série A 2027/)
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)

  await panel.getByRole('button', { name: 'Aceitar' }).click()
  await expect(page).toHaveURL(new RegExp(`/grupos/${DEMO.nextSeasonGroupId}`))
  await expect(page.getByText(/Você entrou em Bolão da Temporada Passada/)).toBeVisible()
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
})
