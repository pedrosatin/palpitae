import { expect, test } from '@playwright/test'
import { DEMO, openSignedIn } from './support/mockApi.ts'

const group = `/grupos/${DEMO.ownerGroupId}`
const ranking = `${group}?tab=leaderboard`

test('a 320 px o ranking alterna entre temporada, turno e mês sem rolar para o lado', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 740 })
  await openSignedIn(page, { path: ranking })

  const nav = page.getByRole('group', { name: 'Recorte do ranking' })
  await expect(nav.getByRole('button', { name: 'Temporada' })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await expect(nav.getByRole('button', { name: 'Turno' })).toBeVisible()
  await expect(nav.getByRole('button', { name: 'Mês' })).toBeVisible()
  await expect(page.getByRole('row').filter({ hasText: 'Marina' })).toContainText('57')

  await nav.getByRole('button', { name: 'Turno' }).click()
  const turnos = page.getByRole('group', { name: 'Qual turno' })
  await expect(turnos.getByRole('button', { name: '2º turno' })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await expect(page.getByText('Pontos das rodadas 11 a 20.')).toBeVisible()
  await expect(page.getByRole('row').filter({ hasText: 'Rafa' })).toContainText('20')

  await turnos.getByRole('button', { name: '1º turno' }).click()
  await expect(page.getByText('Pontos das rodadas 1 a 10.')).toBeVisible()
  await expect(page.getByRole('row').filter({ hasText: 'Marina' })).toContainText('33')

  await nav.getByRole('button', { name: 'Mês' }).click()
  const monthSelect = page.getByRole('combobox', { name: 'Mês do recorte' })
  await expect(monthSelect).toHaveValue('2026-11')
  await expect(monthSelect).toContainText('Novembro de 2026')
  await expect(monthSelect).toContainText('Outubro de 2026')
  await expect(page.getByRole('row').filter({ hasText: 'Marina' })).toContainText('18')

  await monthSelect.selectOption('2026-10')
  await expect(page.getByRole('row').filter({ hasText: 'Bia' })).toContainText('15')

  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  )
  expect(overflow).toBeLessThanOrEqual(0)
})

test('os controles do recorte têm alvo de 44 px a 320 px', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 })
  await openSignedIn(page, { path: ranking })

  const nav = page.getByRole('group', { name: 'Recorte do ranking' })
  await expect(nav).toBeVisible()
  for (const name of ['Temporada', 'Turno', 'Mês']) {
    const box = await nav.getByRole('button', { name }).boundingBox()
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(44)
  }

  await nav.getByRole('button', { name: 'Mês' }).click()
  const monthBox = await page.getByRole('combobox', { name: 'Mês do recorte' }).boundingBox()
  expect(monthBox?.height ?? 0).toBeGreaterThanOrEqual(44)
})

test('desktop: o seletor também funciona na coluna do ranking ao lado dos jogos', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await openSignedIn(page, { path: group, dataset: 'worst-case' })

  const column = page.getByRole('complementary', { name: 'Ranking' })
  const nav = column.getByRole('group', { name: 'Recorte do ranking' })
  await expect(nav).toBeVisible()

  await nav.getByRole('button', { name: 'Turno' }).click()
  await expect(column.getByRole('group', { name: 'Qual turno' })).toBeVisible()
  await expect(column.getByText('Pontos das rodadas 11 a 20.')).toBeVisible()
  const table = column.getByRole('table')
  expect(await table.getByRole('row').count()).toBeGreaterThan(1)
  const overflow = await column.evaluate((element) => element.scrollWidth - element.clientWidth)
  expect(overflow).toBeLessThanOrEqual(0)
})

test('a 320 px o esqueleto do recorte segura a altura até o turno chegar', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 })
  await openSignedIn(page, { path: ranking })

  let release = () => {}
  const held = new Promise<void>((resolve) => {
    release = resolve
  })
  const rules = page.getByRole('button', { name: 'Como pontua' })
  await expect(page.getByRole('row').filter({ hasText: 'Marina' })).toContainText('57')
  await page.route('**/period-standings', async (route) => {
    await held
    await route.fallback()
  })

  await page
    .getByRole('group', { name: 'Recorte do ranking' })
    .getByRole('button', { name: 'Turno' })
    .click()
  await expect(page.getByText('Carregando recorte...')).toBeAttached()
  await expect(page.getByRole('group', { name: 'Qual turno' })).toBeVisible()
  const whileLoading = await rules.boundingBox()
  release()

  await expect(page.getByText('Pontos das rodadas 11 a 20.')).toBeVisible()
  await expect(page.getByText('Carregando recorte...')).not.toBeAttached()
  const loaded = await rules.boundingBox()

  expect(Math.abs((loaded?.y ?? 0) - (whileLoading?.y ?? 0))).toBeLessThanOrEqual(1)
})
