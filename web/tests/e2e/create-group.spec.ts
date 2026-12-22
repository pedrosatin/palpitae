import { expect, test, type Page } from '@playwright/test'
import { openGroupRules } from './support/createGroup.ts'
import { openSignedIn } from './support/mockApi.ts'

test.use({ viewport: { width: 320, height: 740 }, isMobile: true, hasTouch: true })

async function openFromEmptyDashboard(page: Page) {
  await openSignedIn(page, { path: '/', dataset: 'empty' })
  const main = page.getByRole('main')
  await expect(main.getByText(/Os bolões do Palpitaê são privados/)).toBeVisible()
  await main.getByRole('button', { name: 'Criar grupo' }).tap()
  const dialog = page.getByRole('dialog', { name: 'Criar grupo' })
  await expect(dialog).toBeVisible()
  await dialog.getByLabel('Nome do grupo').fill('Bolão da Firma')
  return dialog
}

async function createdBody(page: Page, submit: () => Promise<void>) {
  const request = page.waitForRequest(
    (candidate) => candidate.method() === 'POST' && candidate.url().endsWith('/api/groups'),
  )
  await submit()
  return (await request).postDataJSON() as Record<string, unknown>
}

test('sem grupo: cria com as regras padrão sem abrir a seção', async ({ page }) => {
  const dialog = await openFromEmptyDashboard(page)
  await expect(dialog.getByRole('button', { name: /^Regras do grupo/ })).toContainText(
    'Clássico (3/1 pts) · Oculto até o jogo · Dobro ligado',
  )
  await expect(dialog.locator('#points-exact')).toHaveCount(0)
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth)
  expect(overflow).toBe(320)

  const body = await createdBody(page, () =>
    dialog.getByRole('button', { name: 'Criar grupo', exact: true }).tap(),
  )
  expect(body).toMatchObject({
    points_exact: 3,
    points_winner: 1,
    predictions_visibility: 'hidden',
    double_match_enabled: true,
  })
  await expect(dialog.getByRole('heading', { name: 'Grupo criado!' })).toBeVisible()
})

test('regra personalizada vale mesmo com a seção fechada, e erro nela abre a seção', async ({
  page,
}) => {
  const dialog = await openFromEmptyDashboard(page)
  const toggle = dialog.getByRole('button', { name: /^Regras do grupo/ })
  await openGroupRules(dialog)
  await dialog.getByRole('button', { name: 'Personalizado' }).tap()
  await dialog.locator('#points-exact').fill('1')
  await dialog.locator('#points-winner').fill('2')
  await toggle.tap()
  await expect(dialog.locator('#points-exact')).toHaveCount(0)
  await expect(toggle).toContainText('Personalizado (1/2 pts)')

  await dialog.getByRole('button', { name: 'Criar grupo', exact: true }).tap()
  await expect(toggle).toHaveAttribute('aria-expanded', 'true')
  await expect(dialog.getByRole('alert')).toBeInViewport()
  await expect(dialog.getByRole('alert')).toContainText('deve ser maior ou igual')

  await dialog.locator('#points-exact').fill('5')
  await toggle.tap()
  await expect(dialog.locator('#points-exact')).toHaveCount(0)
  const body = await createdBody(page, () =>
    dialog.getByRole('button', { name: 'Criar grupo', exact: true }).tap(),
  )
  expect(body).toMatchObject({ points_exact: 5, points_winner: 2 })
})
