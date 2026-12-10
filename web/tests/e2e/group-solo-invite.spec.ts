import { expect, test } from '@playwright/test'
import { DEMO, openSignedIn } from './support/mockApi.ts'

test.use({ viewport: { width: 320, height: 740 }, isMobile: true, hasTouch: true })

test('criar grupo abre o grupo solo com faixa de convite a 320 px', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await openSignedIn(page, { path: '/' })

  await page.getByRole('button', { name: 'Criar grupo' }).first().click()
  const dialog = page.getByRole('dialog', { name: 'Criar grupo' })
  await expect(dialog).toBeVisible()
  await dialog.locator('#group-name').fill('Bolão Solo')
  await dialog.getByRole('button', { name: 'Criar grupo', exact: true }).click()
  await expect(dialog.getByRole('heading', { name: 'Grupo criado!' })).toBeVisible()
  await dialog.getByRole('button', { name: 'Ir para o grupo' }).click()

  await expect(page).toHaveURL(/\/grupos\/[0-9a-f-]+/i)
  const banner = page.getByRole('region', { name: 'Convite do bolão' })
  await expect(banner).toBeVisible()
  await expect(banner).toContainText(/ainda só tem você/)
  await expect(banner.getByRole('button', { name: 'WhatsApp' })).toBeVisible()
  await expect(banner.getByRole('button', { name: 'Copiar link' })).toBeVisible()
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)

  await banner.getByRole('button', { name: 'Copiar link' }).click()
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toContain('/convite/')
})

test('faixa de convite some quando o 2º membro entra', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await openSignedIn(page, { path: `/grupos/${DEMO.ownerGroupId}`, dataset: 'one' })

  const banner = page.getByRole('region', { name: 'Convite do bolão' })
  await expect(banner).toBeVisible()
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)

  await page.getByRole('button', { name: /1 pedido pendente|Opções do grupo/ }).click()
  await page.getByRole('menuitem', { name: /^Membros/ }).click()
  await expect(page).toHaveURL(/tab=members/)
  await page.getByRole('button', { name: 'Aprovar' }).click()

  await expect(page.getByRole('region', { name: 'Convite do bolão' })).toHaveCount(0)
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
})
