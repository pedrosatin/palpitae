import { test, expect, type Page } from '@playwright/test'

const GROUP_ID = '00000000-0000-4000-8000-0000000000b1'

const headers = {
  'Access-Control-Allow-Origin': 'http://localhost:5173',
  'Access-Control-Allow-Credentials': 'true',
}

const LONG_NAME = 'Maria Fernanda Albuquerque dos Santos Extra'

async function mockGroupRanking(page: Page) {
  await page.route('**/api/**', async (route) => {
    const url = new URL(route.request().url())
    let json: unknown = {}
    if (url.pathname.endsWith('/auth/me')) {
      json = { user: { id: 'u1', email: 'layout@test.com' } }
    } else if (url.pathname.endsWith('/matches')) {
      json = { matches: [], default_round: '34' }
    } else if (url.pathname.endsWith('/predictions/user')) {
      json = { predictions: [], default_round: '34' }
    } else if (url.pathname.endsWith('/predictions/group')) {
      json = { predictions: [], members: [], open_pickers: {} }
    } else if (url.pathname.endsWith('/predictions')) {
      json = { predictions: [] }
    } else if (url.pathname.endsWith('/members')) {
      json = {
        members: [
          {
            user_id: 'u1',
            display_name: LONG_NAME,
            avatar_url: null,
            role: 'owner',
            joined_at: '2026-01-01T00:00:00Z',
            total_points: 42,
            exact_hits: 15,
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
        round: '34',
        standings: [
          {
            user_id: 'u1',
            round_points: 9,
            position_change: 1,
            streak: 5,
            exact_hits: 15,
            exact_milestone: 15,
            exact_milestones_crossed: [],
            unlikely_exact: true,
          },
          {
            user_id: 'u2',
            round_points: 0,
            position_change: -1,
            streak: 0,
            exact_hits: 1,
            exact_milestone: null,
            exact_milestones_crossed: [],
            unlikely_exact: false,
          },
        ],
      }
    } else if (url.pathname.endsWith('/live-partial')) {
      json = { status: 'none' }
    } else if (url.pathname.endsWith(`/groups/${GROUP_ID}`)) {
      json = {
        group: {
          id: GROUP_ID,
          name: 'Bolão layout',
          competition_id: 'layout-c',
          competition_name: 'Brasileirão',
          competition_type: 'league',
          competition_code: 'BSA',
          competition_status: 'ongoing',
          is_admin: true,
          invite_code: 'LAYO-UT01',
          public_id: 'abcdef0123456789abcdef0123456789',
          points_exact: 3,
          points_winner: 1,
          points_penalty: 0,
          predictions_visibility: 'hidden',
          member_count: 2,
          user_position: 1,
          user_points: 42,
        },
      }
    }
    await route.fulfill({ headers, json })
  })
}

test.use({ viewport: { width: 320, height: 720 } })

test('ranking em 320 px: nome longo, um selo em texto e o resto no modal', async ({ page }) => {
  await mockGroupRanking(page)
  await page.goto(`/grupos/${GROUP_ID}`)
  await page.getByRole('link', { name: 'Ranking', exact: true }).click()

  const name = page.getByText(LONG_NAME, { exact: true })
  await expect(name).toBeVisible()
  await expect(name).toHaveCSS('text-decoration-line', 'underline')

  const row = name.locator('xpath=ancestor::tr[1]')
  await expect(row.getByText('(você)')).toBeVisible()
  const highlight = row.getByText('rei da rodada', { exact: true })
  await expect(highlight).toBeVisible()
  for (const hidden of ['admin', '5 rodadas seguidas', '15 exatos', 'improvável']) {
    await expect(row.getByText(hidden, { exact: true })).toHaveCount(0)
  }
  await expect(highlight.locator('xpath=..')).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
  await expect(page.getByRole('columnheader', { name: 'Placares exatos' })).toHaveCount(0)
  await expect(row.locator('td')).toHaveCount(5)
  await expect(row.locator('td').nth(4)).toBeHidden()
  await expect(row.getByText('MF', { exact: true })).toBeHidden()

  const layout = await row.evaluate((tr, longName) => {
    const nameCell = tr.querySelector('td:nth-child(2)') as HTMLElement
    const nameEl = [...nameCell.querySelectorAll('span')].find(
      (el) => el.textContent === longName,
    ) as HTMLElement
    const wrap = tr.closest('table')?.parentElement as HTMLElement
    return {
      pageScroll: document.documentElement.scrollWidth - innerWidth,
      tableScroll: wrap.scrollWidth - wrap.clientWidth,
      cellOverflow: nameCell.scrollWidth - nameCell.clientWidth,
      nameTruncated: nameEl.scrollWidth > nameEl.clientWidth,
      nameEllipsis: getComputedStyle(nameEl).textOverflow,
      rowHeight: tr.getBoundingClientRect().height,
    }
  }, LONG_NAME)

  expect(layout.pageScroll).toBe(0)
  expect(layout.tableScroll).toBe(0)
  expect(layout.cellOverflow).toBeLessThanOrEqual(0)
  expect(layout.nameTruncated).toBe(true)
  expect(layout.nameEllipsis).toBe('ellipsis')
  expect(layout.rowHeight).toBeLessThanOrEqual(56)

  await name.click()
  await expect(page.getByRole('dialog')).toContainText(
    'rei da rodada · improvável · 5 rodadas seguidas · 15 exatos · admin',
  )
})

test('ranking no celular: primeira linha a no máximo 230 px', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await mockGroupRanking(page)
  await page.goto(`/grupos/${GROUP_ID}?tab=leaderboard`)

  const row = page.getByTitle(`Ver palpites de ${LONG_NAME}`)
  await expect(row).toBeVisible()
  await expect(page.getByRole('columnheader', { name: 'Placares exatos' })).toBeVisible()
  expect((await row.boundingBox())?.y).toBeLessThanOrEqual(230)
})

test('ranking a 360 px: sem avatar, com exatos e o selo inteiro', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 })
  await mockGroupRanking(page)
  await page.goto(`/grupos/${GROUP_ID}?tab=leaderboard`)

  const row = page.getByTitle(`Ver palpites de ${LONG_NAME}`)
  await expect(row).toBeVisible()
  await expect(page.getByRole('columnheader', { name: 'Placares exatos' })).toBeVisible()
  await expect(row.getByText('MF', { exact: true })).toBeHidden()
  const highlight = row.getByText('rei da rodada', { exact: true }).locator('xpath=..')
  expect(await highlight.evaluate((node) => node.scrollWidth - node.clientWidth)).toBe(0)
})

