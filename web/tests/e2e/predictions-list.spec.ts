import { expect, test, type Page } from '@playwright/test'
import { DEMO, openSignedIn } from './support/mockApi.ts'

const predictions = `/grupos/${DEMO.ownerGroupId}?tab=predictions`
const games = (page: Page) => page.getByRole('group', { name: / contra / })

function firstScreen(page: Page) {
  return page.evaluate(() => {
    const limit = document.querySelector('[data-save-bar]')!.getBoundingClientRect().top
    const boxes = [...document.querySelectorAll('[role="group"][aria-label*=" contra "]')].map(
      (element) => element.getBoundingClientRect(),
    )
    return {
      firstTop: boxes[0].top,
      wholeGames: boxes.filter((box) => box.bottom <= limit).length,
      sideScroll: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    }
  })
}

test.use({ isMobile: true, hasTouch: true })

test('primeiro jogo a até 215 px em 390x844', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await openSignedIn(page, { path: predictions })
  await expect(games(page)).toHaveCount(10)
  await expect(page.getByLabel(/Aplicar também em/)).toBeVisible()

  expect((await firstScreen(page)).firstTop).toBeLessThanOrEqual(215)
})

test('ao menos 3 jogos inteiros acima do botão em 360x740', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 })
  await openSignedIn(page, { path: predictions })
  await expect(games(page)).toHaveCount(10)

  expect((await firstScreen(page)).wholeGames).toBeGreaterThanOrEqual(3)
})

test('a 320 px o controle de placar mantém 44 px e o estado de erro não rola de lado', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 740 })
  await openSignedIn(page, { path: predictions, dataset: 'worst-case', latencyMs: 50 })
  await page.route('**/api/predictions/bulk', (route) => route.abort('connectionfailed'))
  const plus = page.getByRole('button', { name: /^Aumentar placar/ })
  await expect(plus.first()).toBeVisible()
  for (const index of [0, 1, 2, 3]) await plus.nth(index).tap()
  for (const step of await page.getByRole('button', { name: /placar/ }).all()) {
    const box = (await step.boundingBox())!
    expect([box.width, box.height]).toEqual([44, 44])
  }
  await page.getByRole('button', { name: /^Salvar \d+ palpites?$/ }).tap()
  await expect(page.getByRole('alert')).toHaveText('Erro de conexão. Tente novamente.')

  expect((await firstScreen(page)).sideScroll).toBeLessThanOrEqual(0)
})

test.describe('no computador', () => {
  test.use({ viewport: { width: 1440, height: 900 }, isMobile: false, hasTouch: false })

  test('o botão de salvar fica preso à coluna de jogos', async ({ page }) => {
    await openSignedIn(page, { path: predictions })
    await expect(games(page)).toHaveCount(10)
    const bar = page.locator('[data-save-bar]')
    const column = (await games(page).first().boundingBox())!
    const box = (await bar.boundingBox())!

    expect(box.width).toBeLessThanOrEqual(728)
    expect(box.x).toBeCloseTo(column.x, 0)
    expect(box.y + box.height).toBeCloseTo(900, 0)
    await page.evaluate(() => window.scrollTo(0, 200))
    await expect.poll(async () => Math.round((await bar.boundingBox())!.y + box.height)).toBe(900)
  })
})
