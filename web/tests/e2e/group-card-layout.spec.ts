import { test, expect, type Page } from '@playwright/test'

const corsHeaders = {
  'Access-Control-Allow-Origin': 'http://localhost:5173',
  'Access-Control-Allow-Credentials': 'true',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
}

function group(id: string, name: string, competition_name: string, overrides = {}) {
  return {
    id,
    name,
    is_admin: true,
    competition_id: `comp-${id}`,
    competition_name,
    created_at: '2026-01-01T00:00:00Z',
    member_count: 6,
    user_position: 1,
    user_points: 7,
    pending_predictions: 0,
    ...overrides,
  }
}

const groups = [
  group('1', 'Champions', 'Liga dos Campeões', {
    pending_predictions: 8,
    next_deadline: {
      match_id: 'm1',
      start_time: '2026-12-06T01:00:00Z',
      round: '19',
      round_label: 'Rodada 19',
      home_team: 'Flamengo',
      away_team: 'Palmeiras',
    },
  }),
  group('2', 'Copa BR', 'Copa do Brasil'),
  group('3', 'Classificado Copa 19-10', 'Copa do Brasil'),
  group('4', 'Bolãodafamíliadosatinedosamigo', 'Campeonato Brasileiro Série A'),
  group('5', 'Classificado Copa 19-10 B', 'Campeonato Brasileiro Série A', { is_admin: false }),
  group('6', 'Champions encerrado', 'Liga dos Campeões', {
    competition_status: 'finished',
    podium: [{ position: 1, display: 'Ana', points: 10, is_you: false }],
  }),
]

async function mockDashboard(page: Page) {
  await page.route('**/auth/me', async (route) => {
    await route.fulfill({
      headers: corsHeaders,
      json: {
        user: { id: 'user-1', email: 'test@example.com', feature_flags: { create_group: true } },
      },
    })
  })
  await page.route('**/api/groups**', async (route) => {
    await route.fulfill({
      headers: corsHeaders,
      json: { groups, matched_invite_group_id: null },
    })
  })
}

test.describe('Painel', () => {
  for (const [width, height] of [
    [320, 740],
    [360, 740],
    [390, 844],
    [1440, 900],
  ]) {
    test(`prazo, ação e primeiro grupo cabem em ${width} × ${height}`, async ({ page }) => {
      await page.setViewportSize({ width, height })
      await page.clock.setFixedTime(new Date('2026-12-05T16:00:00Z'))
      await mockDashboard(page)
      await page.goto('/')

      const primary = page.getByRole('link', { name: /^Palpitar agora em / })
      const ongoing = page.getByRole('region', { name: 'Seus grupos' })
      const finished = page.getByRole('region', { name: 'Grupos encerrados' })
      const first = ongoing.getByRole('link', { name: 'Abrir grupo Champions', exact: true })

      await expect(page.getByRole('heading', { name: 'Faltam 8 palpites' })).toBeInViewport({
        ratio: 1,
      })
      await expect(page.getByText('hoje às 22:00')).toBeInViewport({ ratio: 1 })
      await expect(primary).toBeInViewport({ ratio: 1 })
      await expect(primary).toHaveAttribute('href', '/grupos/1?rodada=19')
      await expect(first).toBeInViewport({ ratio: 1 })
      for (const name of ['Entrar com código', 'Criar grupo']) {
        const button = page.getByRole('button', { name })
        await expect(button).toBeInViewport({ ratio: 1 })
        expect((await button.boundingBox())?.height).toBeGreaterThanOrEqual(44)
      }
      await expect(first).toHaveAccessibleDescription(
        'Liga dos Campeões · 1º de 6 · 7 pts faltam 8',
      )
      await expect(
        finished.getByText('Encerrado · campeão: Ana, 10 pts · você ficou em 1º'),
      ).toBeVisible()
      await expect(finished.getByRole('button', { name: 'Compartilhar resultado' })).toBeVisible()
      const activeBox = (await ongoing.boundingBox())!
      const finishedBox = (await finished.boundingBox())!
      if (width >= 900) {
        expect(finishedBox.x).toBeGreaterThan(activeBox.x + activeBox.width)
        expect(finishedBox.y).toBe(activeBox.y)
      } else {
        expect(finishedBox.y).toBeGreaterThan(activeBox.y + activeBox.height)
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
    })
  }
})

for (const width of [320, 360, 390]) {
  test(`a ${width} px a barra do painel guarda o logo e fica com 60 px de conteúdo`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 740 })
    await mockDashboard(page)
    await page.goto('/')

    await expect(page.getByRole('button', { name: 'Entrar com código' })).toBeVisible()
    const header = page.getByRole('banner')
    const logo = (await header.getByRole('link', { name: 'Ir para a home' }).boundingBox())!
    expect(logo.width).toBeGreaterThanOrEqual(80)
    expect((await header.boundingBox())!.height).toBeLessThanOrEqual(61)
  })
}
