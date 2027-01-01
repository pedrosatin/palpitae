import { test, expect, type Page } from '@playwright/test'

const GROUP_ID = '00000000-0000-4000-8000-0000000000c1'

const headers = {
  'Access-Control-Allow-Origin': 'http://localhost:5173',
  'Access-Control-Allow-Credentials': 'true',
}

async function mockLivePartial(page: Page, live: boolean) {
  await page.route('**/api/**', async (route) => {
    const url = new URL(route.request().url())
    let json: unknown = {}
    if (url.pathname.endsWith('/auth/me')) {
      json = { user: { id: 'u1', email: 'parcial@test.com' } }
    } else if (url.pathname.endsWith('/matches')) {
      json = { matches: [], default_round: '5' }
    } else if (url.pathname.endsWith('/predictions/user')) {
      json = { predictions: [], default_round: '5' }
    } else if (url.pathname.endsWith('/predictions/group')) {
      json = { predictions: [], members: [], open_pickers: {} }
    } else if (url.pathname.endsWith('/predictions')) {
      json = { predictions: [] }
    } else if (url.pathname.endsWith('/members')) {
      json = {
        members: [
          {
            user_id: 'u1',
            display_name: 'Pedro',
            avatar_url: null,
            role: 'owner',
            joined_at: '2026-01-01T00:00:00Z',
            total_points: 20,
            exact_hits: 3,
          },
          {
            user_id: 'u2',
            display_name: 'Ana',
            avatar_url: null,
            role: 'member',
            joined_at: '2026-01-02T00:00:00Z',
            total_points: 10,
            exact_hits: 1,
          },
        ],
      }
    } else if (url.pathname.endsWith('/round-standings')) {
      json = {
        round: '4',
        standings: [
          { user_id: 'u1', round_points: 7, position_change: 0, streak: 1 },
          { user_id: 'u2', round_points: 3, position_change: 0, streak: 1 },
        ],
      }
    } else if (url.pathname.endsWith('/live-partial')) {
      json = live
        ? {
            status: 'live',
            round: '5',
            updated_at: '2026-03-01T15:30:00.000Z',
            standings: [
              { user_id: 'u2', position: 1, round_points: 9, round_exact: 2, season_position: 1, season_points: 19, season_exact: 3 },
              { user_id: 'u1', position: 2, round_points: 1, round_exact: 0, season_position: 2, season_points: 13, season_exact: 1 },
            ],
          }
        : { status: 'none' }
    } else if (url.pathname.endsWith(`/groups/${GROUP_ID}`)) {
      json = {
        group: {
          id: GROUP_ID,
          name: 'Bolão parcial',
          competition_id: 'parcial-c',
          competition_name: 'Brasileirão',
          competition_type: 'league',
          competition_code: 'BSA',
          competition_status: 'ongoing',
          is_admin: true,
          invite_code: 'PART-CIAL',
          public_id: 'parcial',
          member_count: 2,
          points_exact: 3,
          points_winner: 1,
          points_penalty: 0,
          points_classified: 0,
          predictions_visibility: 'visible',
          user_position: 1,
          user_points: 20,
          exact_hits: 3,
        },
      }
    } else if (url.pathname.endsWith('/groups')) {
      json = { groups: [] }
    }
    await route.fulfill({ headers, json })
  })
}

test.use({ viewport: { width: 320, height: 720 } })

test('parcial ao vivo aparece a 320 px e some quando a API devolve none', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-03-01T15:31:00Z'))
  await mockLivePartial(page, true)
  await page.goto(`/grupos/${GROUP_ID}?tab=leaderboard`)

  const banner = page.getByText(/atualizada às/)
  await expect(banner).toBeVisible()
  await expect(banner).toContainText(/atualizada às/)
  await expect(
    page.getByRole('columnheader', { name: 'Pontos provisórios na rodada 5' }),
  ).toBeVisible()
  const firstRow = page.getByRole('row').nth(1)
  await expect(firstRow.getByText('Ana')).toBeVisible()
  await expect(firstRow.getByText('+9')).toBeVisible()
  await expect(page.getByText('Os pontos da rodada mudam enquanto os jogos estão ao vivo.')).toBeVisible()
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)

  await mockLivePartial(page, false)
  await page.reload()
  await expect(page.getByText('Pedro')).toBeVisible()
  await expect(page.getByText(/Parcial provisória/)).toHaveCount(0)
  await expect(page.getByRole('columnheader', { name: 'Pontos na rodada 4' })).toBeVisible()
})
