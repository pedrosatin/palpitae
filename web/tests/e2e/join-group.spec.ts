import { test, expect } from '@playwright/test'

const GROUP_ID = '00000000-0000-4000-8000-0000000000c2'

test.describe('Join Group Flow', { tag: '@smoke' }, () => {
  const corsHeaders = {
    'Access-Control-Allow-Origin': 'http://localhost:5173',
    'Access-Control-Allow-Credentials': 'true',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  }

  test('Deve entrar em um grupo usando código de convite', async ({ page }) => {
    page.on('console', (msg) => console.log('BROWSER CONSOLE:', msg.text()))

    await page.route('**/auth/me', async (route) => {
      await route.fulfill({
        headers: corsHeaders,
        json: { user: { id: 'user-1', email: 'test@example.com' } },
      })
    })

    await page.route('**/api/competitions**', async (route) => {
      await route.fulfill({
        headers: corsHeaders,
        json: {
          competitions: [{ id: 'comp-1', name: 'Brasileirão', slug: 'brasileirao' }],
        },
      })
    })

    await page.route('**/api/matches**', async (route) => {
      if (route.request().method() === 'OPTIONS') {
        await route.fulfill({ status: 200, headers: corsHeaders })
      } else {
        await route.fulfill({
          headers: corsHeaders,
          json: { matches: [], default_round: '1' },
        })
      }
    })

    await page.route('**/api/predictions**', async (route) => {
      if (route.request().method() === 'OPTIONS') {
        await route.fulfill({ status: 200, headers: corsHeaders })
      } else {
        await route.fulfill({ headers: corsHeaders, json: { predictions: [] } })
      }
    })

    let joinCalled = false

    await page.route('**/api/groups**', async (route) => {
      const url = route.request().url()
      const method = route.request().method()

      if (method === 'OPTIONS') {
        await route.fulfill({ status: 200, headers: corsHeaders })
        return
      }

      if (url.includes('/join') && method === 'POST') {
        joinCalled = true
        await route.fulfill({
          headers: corsHeaders,
          json: { group: { id: GROUP_ID, name: 'Grupo Novo' } },
        })
      } else if (url.includes(`/${GROUP_ID}`) && method === 'GET') {
        await route.fulfill({
          headers: corsHeaders,
          json: {
            group: {
              id: GROUP_ID,
              name: 'Grupo Novo',
              competition_id: 'comp-1',
              competition_name: 'Brasileirão',
              is_admin: false,
              points_exact: 3,
              points_winner: 1,
              member_count: 2,
            },
          },
        })
      } else if (method === 'GET') {
        await route.fulfill({ headers: corsHeaders, json: { groups: [] } })
      } else {
        await route.continue()
      }
    })

    await page.goto('/')

    await page.getByRole('button', { name: 'Entrar com código' }).click()

    const modal = page.getByRole('dialog')
    await expect(modal).toBeVisible()
    await modal.locator('input').first().fill('INVITE123')

    await modal.getByRole('button', { name: /Entrar|Confirmar/i }).click()

    await expect(page.locator('h1').filter({ hasText: 'Grupo Novo' })).toBeVisible()
    expect(joinCalled).toBe(true)
  })
})
