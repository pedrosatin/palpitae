import { test, expect, type Page } from '@playwright/test'

test.describe('Guia leve sua liga com competição pré-selecionada', () => {
  test.use({ viewport: { width: 320, height: 720 } })

  const corsHeaders = {
    'Access-Control-Allow-Origin': 'http://localhost:5173',
    'Access-Control-Allow-Credentials': 'true',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  }

  const from = 'guia_leve-sua-liga'
  const competitions = [
    {
      id: 'ucl-2026',
      name: 'Liga dos Campeões',
      slug: 'uefa-champions-league-2026',
      season: '2026',
      status: 'ongoing',
    },
    {
      id: 'pl-2026',
      name: 'Premier League',
      slug: 'premier-league-2026',
      season: '2026',
      status: 'ongoing',
    },
    {
      id: 'bsa-2027',
      name: 'Campeonato Brasileiro Série A',
      slug: 'campeonato-brasileiro-serie-a-2027',
      season: '2027',
      status: 'upcoming',
      preseason: true,
    },
  ]

  async function mockLoggedIn(page: Page) {
    await page.route('**/auth/me', async (route) => {
      await route.fulfill({
        headers: corsHeaders,
        json: {
          user: {
            id: 'user-1',
            email: 'test@example.com',
            feature_flags: { create_group: true },
          },
        },
      })
    })
    await page.route('**/api/groups**', async (route) => {
      if (route.request().method() === 'OPTIONS') {
        await route.fulfill({ status: 200, headers: corsHeaders })
        return
      }
      await route.fulfill({
        headers: corsHeaders,
        json: { groups: [], matched_invite_group_id: null },
      })
    })
    await page.route('**/api/competitions**', async (route) => {
      await route.fulfill({ headers: corsHeaders, json: { competitions } })
    })
  }

  test('a página cabe em 320 px e as CTAs levam à criação com a competição certa', async ({
    page,
  }) => {
    await page.goto('/guias/leve-sua-liga/')

    await expect(page.getByRole('heading', { level: 1 })).toHaveText(
      'Leve sua liga de amigos para o Palpitaê',
    )
    await expect(page.getByRole('heading', { level: 1 })).not.toContainText(/cartola/i)

    const ctaBox = page.locator('.cta').first()
    await expect(ctaBox.getByRole('link', { name: 'Reservar Brasileirão 2027' })).toBeVisible()
    await expect(ctaBox.getByRole('link', { name: 'Jogar a Liga dos Campeões agora' })).toBeVisible()
    await expect(ctaBox.getByRole('link', { name: 'Jogar a Premier League agora' })).toBeVisible()

    const overflow = await page.evaluate(() => {
      const doc = document.documentElement
      return Math.max(doc.scrollWidth, document.body.scrollWidth) > doc.clientWidth + 1
    })
    expect(overflow).toBe(false)

    await mockLoggedIn(page)
    await page.goto(`/?from=${from}&competicao=campeonato-brasileiro-serie-a-2027`)

    const dialog = page.getByRole('dialog')
    await expect(dialog.getByRole('heading', { name: 'Criar grupo' })).toBeVisible()
    await expect(dialog.getByLabel('Competição')).toHaveValue('bsa-2027')
  })

  test('Liga dos Campeões e Premier League abrem a criação com o id certo', async ({ page }) => {
    await mockLoggedIn(page)

    await page.goto(`/?from=${from}&competicao=uefa-champions-league-2026`)
    await expect(page.getByRole('dialog').getByLabel('Competição')).toHaveValue('ucl-2026')

    await page.goto(`/?from=${from}&competicao=premier-league-2026`)
    await expect(page.getByRole('dialog').getByLabel('Competição')).toHaveValue('pl-2026')
  })
})
