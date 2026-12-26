import { expect, test, type Page } from '@playwright/test'
import { DEMO, mockApi } from './support/mockApi.ts'

const TOLERANCE = 2
const LIST_API = /\/api\/groups(\?.*)?$/
const STORAGE_KEY = 'palpitae:forma-da-visita:painel'

const ANCHORS = {
  faixa: '[class*="_banner_"]',
  titulo: '[class*="_sectionTitle_"]',
  primeiraLinha: '[class*="_row_"]',
}

async function anchors(page: Page) {
  await page.evaluate(() => document.fonts.ready)
  return page.evaluate((selectors) => {
    const main = document.querySelector('main')!
    return Object.fromEntries(
      Object.entries(selectors).map(([name, selector]) => {
        const box = main.querySelector(selector)?.getBoundingClientRect()
        return [name, box ? [box.x, box.y + window.scrollY, box.width, box.height] : null]
      }),
    )
  }, ANCHORS)
}

async function gate(page: Page) {
  let release!: () => void
  const open = new Promise<void>((done) => {
    release = done
  })
  await page.route(LIST_API, async (route) => {
    await open
    await route.fallback()
  })
  return release
}

const loading = (page: Page) => expect(page.getByText('Carregando...')).toBeAttached()

async function loaded(page: Page) {
  await expect(page.getByRole('heading', { name: 'Seus grupos' })).toBeVisible()
}

async function secondVisit(page: Page) {
  const release = await gate(page)
  await page.reload()
  await loading(page)
  await expect(page.getByRole('status')).toHaveCount(1)
  const pending = await anchors(page)
  release()
  await loaded(page)
  const done = await anchors(page)
  for (const name of Object.keys(ANCHORS)) {
    expect(pending[name], `${name} ausente no pendente`).not.toBeNull()
    expect(done[name], `${name} ausente no carregado`).not.toBeNull()
    pending[name]!.forEach((value, index) => {
      expect(Math.abs(value - done[name]![index]), `${name}[${index}]`).toBeLessThanOrEqual(
        TOLERANCE,
      )
    })
  }
}

for (const width of [320, 390, 1280]) {
  test.describe(`âncoras do Painel a ${width} px`, () => {
    test.use({
      viewport: { width, height: 844 },
      isMobile: width < 900,
      hasTouch: width < 900,
    })

    test('segunda visita com a lista lenta', async ({ page }) => {
      await mockApi(page)
      await page.goto('/')
      await loaded(page)
      await secondVisit(page)
    })
  })
}

test.describe('Painel a 390 px', () => {
  test.use({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  })

  test('acompanha a fonte raiz de 20px', async ({ page }) => {
    await page.addInitScript(() => {
      document.addEventListener('DOMContentLoaded', () => {
        const style = document.createElement('style')
        style.textContent = 'html { font-size: 20px !important; }'
        document.head.append(style)
      })
    })
    await mockApi(page)
    await page.goto('/')
    await loaded(page)
    await secondVisit(page)
  })

  test('com convite de temporada, a faixa não desce', async ({ page }) => {
    await mockApi(page, { withSeasonInvite: true })
    await page.goto('/')
    await loaded(page)
    await secondVisit(page)
  })

  test('na primeira visita mostra um cartão e nenhuma faixa', async ({ page }) => {
    await mockApi(page)
    await gate(page)
    await page.goto('/')
    await loading(page)
    await expect(page.locator(`main ${ANCHORS.primeiraLinha}`)).toHaveCount(1)
    await expect(page.locator(`main ${ANCHORS.faixa}`)).toHaveCount(0)
  })

  test('sem grupo na última visita, a carga não mostra cartões', async ({ page }) => {
    await mockApi(page, { dataset: 'empty' })
    await page.goto('/')
    const heading = page.getByRole('heading', { name: 'Nenhum grupo ainda' })
    await expect(heading).toBeVisible()
    const box = await heading.boundingBox()
    const actions = page.locator('main [class*="_ctaButtons_"] button')
    await expect(actions).toHaveCount(2)
    const create = await actions.first().boundingBox()
    const join = await actions.last().boundingBox()
    expect(create!.width).toBe(join!.width)
    expect(create!.x).toBe(join!.x)
    const release = await gate(page)
    await page.reload()
    await loading(page)
    await expect(page.locator(`main ${ANCHORS.primeiraLinha}`)).toHaveCount(0)
    const pending = await page.locator('main [class*="_emptyState_"] h2').boundingBox()
    const pendingJoin = await actions.last().boundingBox()
    expect(Math.abs(pendingJoin!.y - join!.y)).toBeLessThanOrEqual(TOLERANCE)
    expect(Math.abs(pending!.y - box!.y)).toBeLessThanOrEqual(TOLERANCE)
    release()
    await expect(heading).toBeVisible()
  })

  test('sair apaga a forma guardada', async ({ page }) => {
    await mockApi(page)
    await page.route('**/api/auth/logout', (route) => route.fulfill({ json: { ok: true } }))
    await page.goto('/')
    await loaded(page)
    const stored = () => page.evaluate((key) => localStorage.getItem(key), STORAGE_KEY)
    const value = await stored()
    expect(value).not.toBeNull()
    expect(value).not.toContain(DEMO.ownerGroupId)
    expect(Object.values(JSON.parse(value!)).every((item) => typeof item !== 'string')).toBe(true)
    await page
      .getByRole('button', { name: /menu|conta/i })
      .first()
      .click()
    await page.getByRole('menuitem', { name: 'Sair' }).click()
    await expect.poll(stored).toBeNull()
  })
})

test.describe('memória do Painel a 1280 px', () => {
  test.use({ viewport: { width: 1280, height: 844 } })
  const stored = (page: Page) =>
    page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? 'null'), STORAGE_KEY)

  async function leaveInOtherTab(page: Page) {
    const other = await page.context().newPage()
    await mockApi(other)
    await other.route('**/api/auth/logout', (route) => route.fulfill({ json: { ok: true } }))
    await other.goto('/')
    await loaded(other)
    await other
      .getByRole('button', { name: /menu|conta/i })
      .first()
      .click()
    await other.getByRole('menuitem', { name: 'Sair' }).click()
    await expect.poll(() => stored(other)).toBeNull()
  }

  test('sair em outra aba impede esta de regravar a forma', async ({ page }) => {
    await mockApi(page)
    await page.goto('/')
    await loaded(page)
    expect(await stored(page)).not.toBeNull()
    await leaveInOtherTab(page)
    await page.setViewportSize({ width: 320, height: 844 })
    await page.waitForTimeout(300)
    expect(await stored(page)).toBeNull()
  })

  test('sair em outra aba vale também para a carga ainda pendente', async ({ page }) => {
    await mockApi(page)
    const release = await gate(page)
    await page.goto('/')
    await loading(page)
    await leaveInOtherTab(page)
    release()
    await loaded(page)
    await page.waitForTimeout(300)
    expect(await stored(page)).toBeNull()
  })

  test('quebra de linha que não muda a altura da área é lembrada', async ({ page }) => {
    await mockApi(page)
    await page.goto('/')
    await loaded(page)
    const before = await stored(page)
    const summary = page.locator('main li h3 ~ p').first()
    const areaHeight = (extra: number) =>
      summary.evaluate((element, added) => {
        const area = element.closest<HTMLElement>('[class*="_content_"]')!
        if (added) area.style.height = `${area.getBoundingClientRect().height + added}px`
        return area.getBoundingClientRect().height
      }, extra)
    const height = await areaHeight(400)
    await page.waitForTimeout(200)
    await summary.evaluate((element) => {
      element.style.maxWidth = '8ch'
    })
    expect(await areaHeight(0)).toBe(height)
    await expect.poll(async () => (await stored(page)).active0).toBeGreaterThan(before.active0)
  })
})

const finishedGroup = (id: string, position: number | null) => ({
  id,
  name: 'Bolão encerrado',
  is_admin: false,
  competition_id: 'c',
  competition_name: 'Brasileirão',
  competition_status: 'finished',
  created_at: '2026-01-01T00:00:00Z',
  member_count: 5,
  user_position: position,
  user_points: 10,
  pending_predictions: 0,
  podium: null,
})

async function sameBoxes(page: Page, ready: () => Promise<void>) {
  const boxes = () =>
    page
      .locator(`main ${ANCHORS.primeiraLinha}, main ${ANCHORS.titulo}`)
      .evaluateAll((elements) =>
        elements.map((element) => {
          const box = element.getBoundingClientRect()
          return [box.y, box.height]
        }),
      )
  const release = await gate(page)
  await page.reload()
  await loading(page)
  const pending = await boxes()
  release()
  await ready()
  const done = await boxes()
  expect(pending).toHaveLength(done.length)
  pending.flat().forEach((value, index) => {
    expect(Math.abs(value - done.flat()[index])).toBeLessThanOrEqual(TOLERANCE)
  })
}

test.describe('Painel a 320 px com formas variáveis', () => {
  test.use({ viewport: { width: 320, height: 844 }, isMobile: true, hasTouch: true })

  test('convite com nome longo não desloca a lista', async ({ page }) => {
    await mockApi(page)
    const long = 'Bolão dos Amigos do Bar do Zé da Esquina de Cima'
    await page.route('**/api/groups/season-invites', (route) =>
      route.fulfill({
        json: {
          invites: [
            {
              id: 'convite',
              group_id: 'novo',
              group_name: long,
              competition_id: 'c',
              competition_name: 'Campeonato Brasileiro Série A',
              season: '2027',
              source_group_name: `${long} antigo`,
            },
          ],
        },
      }),
    )
    await page.goto('/')
    await loaded(page)
    await expect(page.getByText(long, { exact: true })).toBeVisible()
    await sameBoxes(page, () => loaded(page))
  })

  test('só o segundo encerrado tem Compartilhar', async ({ page }) => {
    await mockApi(page)
    await page.route(LIST_API, (route) =>
      route.fulfill({
        json: {
          groups: [finishedGroup('a', null), finishedGroup('b', 2)],
          matched_invite_group_id: null,
        },
      }),
    )
    const ready = () =>
      expect(page.getByRole('button', { name: 'Compartilhar resultado' })).toBeVisible()
    await page.goto('/')
    await ready()
    await sameBoxes(page, ready)
  })
})
