import { expect, test, type Locator, type Page } from '@playwright/test'
import { DEMO, mockApi, openSignedIn } from './support/mockApi.ts'

const TOLERANCE = 2

async function boxOf(locator: Locator) {
  const box = await locator.boundingBox()
  expect(box).not.toBeNull()
  return { top: Math.round(box!.y), height: Math.round(box!.height) }
}

function logMeasure(
  flow: string,
  state: 'pending' | 'loaded',
  label: string,
  box: { top: number; height: number },
) {
  console.log(`[medida] ${flow} | ${state} | ${label} | top=${box.top} height=${box.height}`)
}

const INVITE_CODE = 'ABCD-EF23'
const GROUP_NAME = 'Bolão da Firma'

async function gatePublicApis(page: Page) {
  let release!: () => void
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route('**/api/**', async (route) => {
    const { pathname } = new URL(route.request().url())
    if (pathname.endsWith('/auth/me')) {
      await route.fulfill({ status: 401, json: {} })
      return
    }
    await gate
    if (pathname.includes('/public/invites/')) {
      await route.fulfill({
        json: {
          invite: {
            group_name: GROUP_NAME,
            competition_name: 'Brasileirão Série A 2026',
            member_count: 12,
            admin_name: 'Marina',
            points_exact: 3,
            points_winner: 1,
          },
        },
      })
      return
    }
    await route.fulfill({ status: 404, json: {} })
  })
  return () => release()
}

async function gate(page: Page, pattern: string) {
  let release!: () => void
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route(pattern, async (route) => {
    await gate
    await route.fallback()
  })
  return () => release()
}

test.describe('convite público (DetailsPlaceholder) a 390 px', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })

  test('o detalhe carregado ocupa a mesma altura do placeholder', async ({ page }) => {
    const release = await gatePublicApis(page)
    await page.goto(`/convite/${INVITE_CODE}`)
    const placeholder = page.getByRole('status', { name: 'Carregando grupo' })
    await expect(placeholder).toBeVisible({ timeout: 20000 })
    const ctaPending = await boxOf(page.getByRole('button', { name: /Google/ }))
    logMeasure('convite', 'pending', 'cta', ctaPending)
    const placeholderBox = await boxOf(placeholder)
    logMeasure('convite', 'pending', 'details-placeholder', placeholderBox)

    release()
    await expect(page.getByRole('heading', { name: GROUP_NAME })).toBeVisible()
    const ctaLoaded = await boxOf(page.getByRole('button', { name: /Google/ }))
    logMeasure('convite', 'loaded', 'cta', ctaLoaded)
    const heading = await boxOf(page.getByRole('heading', { name: GROUP_NAME }).locator('..'))
    const details = await boxOf(page.locator('main dl'))
    logMeasure('convite', 'loaded', 'heading', heading)
    logMeasure('convite', 'loaded', 'details', details)

    expect(Math.abs(ctaLoaded.top - ctaPending.top)).toBeLessThanOrEqual(TOLERANCE)
  })
})

for (const width of [390, 1280] as const) {
  test.describe(`header do grupo (GroupHeaderPlaceholder) a ${width} px`, () => {
    test.use({
      viewport: { width, height: 844 },
      isMobile: width < 900,
      hasTouch: width < 900,
    })

    test('o header carregado tem a mesma altura do placeholder', async ({ page }) => {
      await mockApi(page)
      const release = await gate(page, `**/api/groups/${DEMO.ownerGroupId}`)
      await page.goto(`/grupos/${DEMO.ownerGroupId}?tab=group-picks`)

      const placeholder = page.locator('header[aria-busy="true"]')
      await expect(placeholder).toBeVisible({ timeout: 20000 })
      const main = page.getByRole('main')
      await expect(main).toBeVisible()
      const pendingHeader = await boxOf(placeholder)
      const pendingMainTop = (await boxOf(main)).top
      logMeasure('header', 'pending', 'header', pendingHeader)

      release()
      await expect(page.getByRole('navigation', { name: 'Abas do grupo' })).toBeVisible()
      const loadedHeader = await boxOf(
        page
          .getByRole('navigation', { name: 'Abas do grupo' })
          .locator('xpath=ancestor::header[1]'),
      )
      const loadedMainTop = (await boxOf(main)).top
      logMeasure('header', 'loaded', 'header', loadedHeader)

      expect(Math.abs(loadedHeader.height - pendingHeader.height)).toBeLessThanOrEqual(TOLERANCE)
      expect(Math.abs(loadedMainTop - pendingMainTop)).toBeLessThanOrEqual(TOLERANCE)
    })
  })
}

for (const dataset of ['demo', 'worst-case'] as const) {
  test.describe(`ranking compacto (CompactPlaceholder) a 1280 px — ${dataset}`, () => {
    test.use({ viewport: { width: 1280, height: 844 } })

    test('a tabela carregada ocupa a mesma região do placeholder', async ({ page }) => {
      await mockApi(page, { dataset })
      const releaseMembers = await gate(page, `**/api/groups/${DEMO.ownerGroupId}/members`)
      const releaseStandings = await gate(
        page,
        `**/api/groups/${DEMO.ownerGroupId}/round-standings`,
      )
      await page.goto(`/grupos/${DEMO.ownerGroupId}?tab=leaderboard`)

      const aside = page.getByRole('complementary').filter({ hasText: 'Ranking' })
      await expect(aside).toBeVisible({ timeout: 20000 })
      await expect(aside.locator('[aria-hidden="true"] table')).toBeVisible()
      const pendingTable = await boxOf(aside.locator('table'))
      const regionHeight = () =>
        page.evaluate(() => {
          const headings = [...document.querySelectorAll('h2')]
          const ranking = headings.find((h) => h.textContent?.trim() === 'Ranking')
          const rules = headings.find((h) => h.textContent?.trim() === 'Como pontua')
          if (!ranking || !rules) throw new Error('coluna do ranking incompleta')
          return Math.round(rules.getBoundingClientRect().top - ranking.getBoundingClientRect().top)
        })
      const pendingRegion = await regionHeight()
      logMeasure(`ranking-${dataset}`, 'pending', 'table', pendingTable)
      logMeasure(`ranking-${dataset}`, 'pending', 'regiao', { top: 0, height: pendingRegion })

      releaseMembers()
      releaseStandings()
      await expect(aside.locator('tbody button').first()).toBeVisible({ timeout: 10000 })
      const loadedTable = await boxOf(aside.locator('table'))
      const loadedRegion = await regionHeight()
      logMeasure(`ranking-${dataset}`, 'loaded', 'table', loadedTable)
      logMeasure(`ranking-${dataset}`, 'loaded', 'regiao', { top: 0, height: loadedRegion })

      expect(Math.abs(loadedRegion - pendingRegion)).toBeLessThanOrEqual(TOLERANCE)
    })
  })
}

test.describe('resumo da rodada (GroupLinesPlaceholder + ShareActionsPlaceholder) a 320 px', () => {
  test.use({ viewport: { width: 320, height: 640 }, isMobile: true, hasTouch: true })
  test.setTimeout(60000)

  test('o resumo carregado ocupa a mesma altura do placeholder', async ({ page, baseURL }) => {
    await openSignedIn(page, {
      baseUrl: baseURL,
      path: `/grupos/${DEMO.ownerGroupId}?tab=predictions`,
    })
    const release = await gate(page, '**/api/predictions/group?*')

    await page.getByRole('button', { name: 'Rodada anterior' }).tap()
    const summary = page.getByRole('region', { name: 'Resumo da rodada' })
    await expect(summary).toHaveAttribute('aria-busy', 'true')
    await page.evaluate(() => document.fonts.ready)

    const firstGame = page.getByRole('group', { name: / contra / }).first()
    const listTop = () =>
      firstGame.evaluate((element) => element.getBoundingClientRect().top + window.scrollY)
    const pendingSummary = await boxOf(summary)
    const pendingLines = await boxOf(summary.locator('p[aria-hidden="true"]').first())
    logMeasure('resumo', 'pending', 'section', pendingSummary)
    logMeasure('resumo', 'pending', 'linhas', pendingLines)
    const pendingListTop = await listTop()

    release()
    await expect(summary).not.toHaveAttribute('aria-busy', 'true')
    await expect(summary.getByRole('button', { name: 'Compartilhar rodada' })).toBeVisible()
    const loadedSummary = await boxOf(summary)
    logMeasure('resumo', 'loaded', 'section', loadedSummary)

    expect(Math.abs(loadedSummary.height - pendingSummary.height)).toBeLessThanOrEqual(TOLERANCE)
    expect(await listTop()).toBeCloseTo(pendingListTop, 0)
  })
})

test.describe(
  'simulação compartilhada (SharedDraftSkeleton) a 390 px',
  { tag: '@smoke' },
  () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })

  test('o rascunho carregado ocupa a mesma região do skeleton', async ({ page }) => {
    await mockApi(page)
    const release = await gate(page, '**/api/matches?*')
    await page.goto(
      `/simulacao/brasileirao-2026#r=20&s=1.ztntfp.&g=${DEMO.ownerGroupId}&c=BSA&t=league`,
    )
    await expect(page.getByText('Carregando classificação...')).toBeVisible({ timeout: 20000 })

    const pendingRegion = await page.evaluate(() => {
      const status = [...document.querySelectorAll('p')].find((element) =>
        element.textContent?.includes('Carregando classificação'),
      )
      if (!status) throw new Error('skeleton da simulação ausente')
      const shell = status.parentElement!
      const share = shell.previousElementSibling ?? shell
      return Math.round(shell.getBoundingClientRect().bottom - share.getBoundingClientRect().top)
    })
    logMeasure('simulacao', 'pending', 'regiao', { top: 0, height: pendingRegion })

    release()
    await expect(page.getByRole('region', { name: 'Tabela simulada' })).toBeVisible()
    const loadedRegion = await page.evaluate(() => {
      const table = document.querySelector('[aria-label="Tabela simulada"]')
      if (!table) throw new Error('tabela simulada ausente')
      const shell = table.parentElement!
      const banner = shell.previousElementSibling ?? shell
      return Math.round(shell.getBoundingClientRect().bottom - banner.getBoundingClientRect().top)
    })
    logMeasure('simulacao', 'loaded', 'regiao', { top: 0, height: loadedRegion })

    expect(Math.abs(loadedRegion - pendingRegion)).toBeLessThanOrEqual(TOLERANCE)
  })
})

for (const { width, rootSize } of [
  { width: 320, rootSize: 16 },
  { width: 390, rootSize: 20 },
  { width: 1280, rootSize: 16 },
]) {
  for (const canCreateGroup of [true, false]) {
    test.describe(`barra do Painel a ${width} px, raiz de ${rootSize}px`, () => {
      test.use({ viewport: { width, height: 844 } })

      test(`mesma altura ${canCreateGroup ? 'com' : 'sem'} Criar grupo`, async ({ page }) => {
        await page.addInitScript((size) => {
          document.addEventListener('DOMContentLoaded', () => {
            const style = document.createElement('style')
            style.textContent = `html { font-size: ${size}px !important; }`
            document.head.append(style)
          })
        }, rootSize)
        await mockApi(page)
        await page.route('**/api/auth/me', (route) =>
          route.fulfill({
            json: {
              user: {
                id: 'user-demo',
                email: 'demo@example.com',
                feature_flags: { create_group: canCreateGroup },
              },
            },
          }),
        )
        const menu = page.getByRole('button', { name: 'Menu de demo@example.com' })
        await page.goto('/')
        await expect(menu).toBeVisible()
        await expect(page.getByRole('button', { name: 'Criar grupo' })).toHaveCount(
          canCreateGroup ? 1 : 0,
        )

        const release = await gate(page, '**/api/auth/me')
        await page.reload()
        const placeholder = page.locator('header[aria-busy="true"]')
        await expect(placeholder).toBeVisible()
        await page.evaluate(() => document.fonts.ready)
        const pending = await boxOf(placeholder)
        logMeasure('barra do painel', 'pending', 'header', pending)

        release()
        await expect(menu).toBeVisible()
        const loaded = await boxOf(page.getByRole('banner'))
        logMeasure('barra do painel', 'loaded', 'header', loaded)
        expect(Math.abs(loaded.height - pending.height)).toBeLessThanOrEqual(TOLERANCE)
      })
    })
  }
}
