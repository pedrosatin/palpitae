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

const progressLine = (page: Page) => page.locator('p').filter({ has: page.getByRole('status') })

async function progressLayout(page: Page) {
  return {
    height: (await progressLine(page).boundingBox())!.height,
    listTop: await games(page)
      .first()
      .evaluate((element) => element.getBoundingClientRect().top + window.scrollY),
  }
}

test.use({ isMobile: true, hasTouch: true })

test('primeiro jogo começa a até 260 px em 390x844', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await openSignedIn(page, { path: predictions })
  await expect(games(page)).toHaveCount(10)
  await expect(page.getByLabel(/Aplicar também em/)).toBeVisible()

  // 260 px = cabeçalho do grupo com abas de 44 px de toque (DESIGN.md), a linha
  // permanente de importação de palpites e o seletor de rodada com a linha de
  // progresso. A guarda de densidade real é o teste de 3 jogos inteiros abaixo
  // do botão, que continua valendo.
  expect((await firstScreen(page)).firstTop).toBeLessThanOrEqual(260)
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

for (const width of [320, 412]) {
  test(`a ${width} px a lista não muda de y quando o prazo vira "menos de 1 min"`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 640 })
    const start = Date.now()
    await page.clock.install({ time: start })
    await openSignedIn(page, { path: predictions })
    await expect(games(page)).toHaveCount(10)
    await page.clock.pauseAt(start + 27.5 * 60_000)

    const line = progressLine(page)
    await expect(line).toContainText('o próximo fecha em 2 min')
    await expect(line.getByRole('status')).toHaveCSS('font-variant-numeric', 'tabular-nums')
    await expect(line.locator('strong')).toHaveCSS('font-variant-numeric', 'tabular-nums')
    const initial = await progressLayout(page)

    for (const text of ['em 1 min', 'em menos de 1 min', /Faltam 7.*em 59 min/]) {
      await page.clock.fastForward('01:00')
      await expect(line).toContainText(text)
      expect(await progressLayout(page)).toEqual(initial)
    }
  })
}

test('a 320 px "Rodada completa" não muda a altura da linha', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 })
  await openSignedIn(page, { path: predictions, latencyMs: 50 })
  await expect(games(page)).toHaveCount(10)
  const line = progressLine(page)
  await expect(line).toContainText('Faltam 8')
  const initial = await progressLayout(page)

  for (const step of await page.getByRole('button', { name: /^Aumentar placar/ }).all())
    await step.tap()
  const knockout = page.getByRole('group', { name: /^Mirassol contra Bragantino/ })
  await knockout.getByRole('radio', { name: 'MIR' }).tap()
  await page.getByRole('button', { name: /^Salvar \d+ palpites?$/ }).tap()

  await expect(line.getByRole('status')).toHaveText('Rodada completa')
  await expect(line.getByRole('status')).toHaveCSS('font-variant-numeric', 'tabular-nums')
  expect(await progressLayout(page)).toEqual(initial)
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
