import { expect, test } from '@playwright/test'
import { DEMO, openSignedIn } from './support/mockApi.ts'

const group = `/grupos/${DEMO.ownerGroupId}`

test.use({ viewport: { width: 1440, height: 900 } })

test('desktop: ranking fixo à direita dos jogos, com 8 linhas e Como pontua', async ({ page }) => {
  await openSignedIn(page, { path: group, dataset: 'worst-case' })

  const column = page.getByRole('complementary', { name: 'Ranking' })
  await expect(column.getByRole('row')).toHaveCount(9)
  const tabs = page.getByRole('navigation', { name: 'Abas do grupo' })
  await expect(tabs.getByRole('link')).toHaveText(['Palpitar', 'Grupo', 'Tabela'])

  const match = page.getByRole('group', { name: / contra / }).first()
  await expect(match).toBeVisible()
  const columnBox = await column.boundingBox()
  const matchBox = await match.boundingBox()
  expect(columnBox?.width).toBe(360)
  expect((matchBox?.x ?? 0) + (matchBox?.width ?? 0)).toBeLessThan(columnBox?.x ?? 0)
  const save = await page.locator('[data-save-bar]').boundingBox()
  expect((save?.x ?? 0) + (save?.width ?? 0)).toBeLessThanOrEqual(columnBox?.x ?? 0)

  await page.mouse.wheel(0, 900)
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(300)
  await expect(column.getByRole('heading', { name: 'Ranking' })).toBeInViewport()

  await column.getByRole('button', { name: 'Ver ranking completo' }).click()
  await expect(column.getByRole('row')).toHaveCount(51)
  await column.getByRole('button', { name: 'Regras completas' }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
})

test('desktop: o link da aba Ranking abre os jogos com o ranking inteiro ao lado', async ({
  page,
}) => {
  await openSignedIn(page, { path: `${group}?tab=leaderboard`, dataset: 'worst-case' })

  const column = page.getByRole('complementary', { name: 'Ranking' })
  await expect(column.getByRole('row')).toHaveCount(51)
  await expect(page.getByRole('group', { name: / contra / }).first()).toBeVisible()
})

test('abaixo de 1120 px o ranking volta a ser aba', async ({ page }) => {
  await openSignedIn(page, { path: group })
  await expect(page.getByRole('complementary', { name: 'Ranking' })).toBeVisible()

  await page.setViewportSize({ width: 1119, height: 900 })

  await expect(page.getByRole('complementary', { name: 'Ranking' })).toHaveCount(0)
  await expect(page.getByRole('link', { name: 'Ranking', exact: true })).toBeVisible()
})

for (const width of [320, 390]) {
  test(`tabela do campeonato a ${width} px: P J V E D sem corte lateral`, async ({ page }) => {
    await page.setViewportSize({ width, height: 740 })
    await openSignedIn(page, { path: `${group}?tab=standings`, dataset: 'worst-case' })

    const table = page.getByRole('table').first()
    await expect(table).toBeVisible()
    for (const name of ['P', 'J', 'V', 'E', 'D']) {
      await expect(table.getByRole('columnheader', { name, exact: true })).toBeInViewport({
        ratio: 1,
      })
    }
    await expect(table.getByRole('columnheader', { name: 'SG', exact: true })).toHaveCount(0)
    const overflow = await table.evaluate((node) => {
      const wrap = node.parentElement as HTMLElement
      const team = node.querySelector('tbody td:nth-child(3)') as HTMLElement
      return { wrap: wrap.scrollWidth - wrap.clientWidth, team: team.clientWidth }
    })
    expect(overflow.wrap).toBe(0)
    expect(overflow.team).toBeGreaterThanOrEqual(width === 320 ? 96 : 120)
  })
}

for (const { dataset, query, name } of [
  { dataset: 'demo', query: '', name: 'demonstração' },
  { dataset: 'worst-case', query: '', name: 'pior caso' },
  { dataset: 'worst-case', query: '?tab=leaderboard', name: 'pior caso com o ranking inteiro' },
  { dataset: 'one', query: '', name: 'um membro, sem setas' },
] as const) {
  test(`desktop, ${name}: Regras completas não se move quando o ranking chega`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 })
    await openSignedIn(page, { dataset })
    const ranking = Promise.withResolvers<void>()
    await page.route(/\/api\/groups\/[^/]+\/(members|round-standings|live-partial)/, async (route) => {
      await ranking.promise
      await route.fallback()
    })
    await page.goto(`${group}${query}`)

    const column = page.getByRole('complementary', { name: 'Ranking' })
    const rules = column.getByRole('button', { name: 'Regras completas' })
    await expect(column.getByRole('status')).toHaveText('Carregando classificação...', {
      timeout: 15_000,
    })
    const loadingY = (await rules.boundingBox())?.y

    ranking.resolve()
    await expect(column.getByRole('button', { name: /^Ver palpites de/ }).first()).toBeVisible()
    expect((await rules.boundingBox())?.y).toBe(loadingY)
  })
}
