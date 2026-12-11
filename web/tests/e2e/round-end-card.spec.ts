import { expect, test } from '@playwright/test'
import { DEFAULT_BASE_URL, DEMO, mockApi, openSignedIn } from './support/mockApi.ts'

const path = `/grupos/${DEMO.ownerGroupId}?tab=predictions`

test.use({ viewport: { width: 320, height: 640 }, isMobile: true, hasTouch: true })

test('card de fim de rodada a 320 px: rei, lanterna, cravadas e compartilhar', async ({
  page,
}) => {
  await openSignedIn(page, { path })
  await page.getByRole('button', { name: 'Rodada anterior' }).tap()

  const summary = page.getByRole('region', { name: 'Resumo da rodada' })
  await expect(summary).toBeVisible()
  const toggle = summary.getByRole('button', { name: /^Resumo da rodada/ })
  await expect(toggle).toHaveAttribute('aria-expanded', 'false')
  await expect(toggle).toContainText('Rei: Rafa')
  await expect(summary.getByRole('button', { name: 'Compartilhar rodada' })).toBeVisible()
  await expect(summary.getByText(/Rafa levou o título de rei da rodada/)).toBeHidden()
  const closedHeight = await summary.evaluate((el) => el.getBoundingClientRect().height)
  expect(closedHeight).toBeLessThanOrEqual(64)

  await toggle.tap()
  await expect(toggle).toHaveAttribute('aria-expanded', 'true')
  await expect(summary.getByText(/Rafa levou o título de rei da rodada/)).toBeVisible()
  await expect(summary.getByText(/Bia ficou com a lanterna da rodada/)).toBeVisible()
  await expect(summary.getByText(/cravaram .+ placares? exatos/)).toBeVisible()
  await expect(summary.getByRole('button', { name: 'Compartilhar rodada' })).toBeVisible()

  const scrollWidth = await summary.evaluate((el) => el.scrollWidth)
  const clientWidth = await summary.evaluate((el) => el.clientWidth)
  expect(scrollWidth).toBeLessThanOrEqual(clientWidth + 1)

  const pageScroll = await page.evaluate(() => document.documentElement.scrollWidth)
  expect(pageScroll).toBeLessThanOrEqual(321)
})

test('dobro cravado a 320 px: a frase entra no resumo sem estourar a largura', async ({
  page,
}) => {
  await mockApi(page)
  await page.route('**/api/predictions?*', async (route) => {
    const url = new URL(route.request().url())
    if (url.pathname !== '/api/predictions') return route.fallback()
    await route.fulfill({
      json: {
        predictions: [
          {
            id: 'dobro-18-1',
            match_id: 'demo-18-1',
            predicted_home_score: 0,
            predicted_away_score: 1,
            predicted_penalty_winner: null,
            points_awarded: 3,
            penalty_points: 0,
            multiplier: 2,
            locked: 1,
            updated_at: new Date().toISOString(),
          },
        ],
        import_completed: true,
        import_sources: {},
      },
    })
  })
  await page.goto(new URL(path, DEFAULT_BASE_URL).href)
  await page.getByRole('button', { name: 'Rodada anterior' }).tap()

  const summary = page.getByRole('region', { name: 'Resumo da rodada' })
  await summary.getByRole('button', { name: /^Resumo da rodada/ }).tap()
  await expect(
    summary.getByText(/Você cravou o jogo em dobro: .+ 0 x 1 .+, 6 pontos\./),
  ).toBeVisible()
  await expect(summary.getByRole('button', { name: 'Compartilhar rodada' })).toBeVisible()

  const pageScroll = await page.evaluate(() => document.documentElement.scrollWidth)
  expect(pageScroll).toBeLessThanOrEqual(321)
})

test('rodada em andamento não mostra o resumo de fim de rodada', async ({ page }) => {
  await openSignedIn(page, { path })
  await expect(page.getByRole('region', { name: 'Resumo da rodada' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Compartilhar rodada' })).toHaveCount(0)
})
