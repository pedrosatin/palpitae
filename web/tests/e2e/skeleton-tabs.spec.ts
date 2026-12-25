import { expect, test, type Page } from '@playwright/test'
import { DEMO, mockApi } from './support/mockApi.ts'
import { gate } from './support/skeleton.ts'

const TOLERANCE = 2
const GROUP = `/grupos/${DEMO.ownerGroupId}`
const API_GROUP = `/api/groups/${DEMO.ownerGroupId}`
const api = (path: string) => new RegExp(`${path}(\\?.*)?$`)

type TabCase = {
  tab: string
  label: string
  data: RegExp[]
  anchors: Record<string, string>
  duringGroup: boolean
}

const RANKING: TabCase = {
  tab: 'leaderboard',
  label: 'Carregando classificação...',
  data: [
    api(`${API_GROUP}/members`),
    api(`${API_GROUP}/round-standings`),
    api(`${API_GROUP}/live-partial`),
  ],
  anchors: {
    recorte: '[class*="_periodNav_"]',
    cabecalho: 'thead',
    linha: 'tbody tr',
  },
  duringGroup: true,
}

const PICKS: TabCase = {
  tab: 'group-picks',
  label: 'Carregando palpites do grupo...',
  data: [api('/api/matches'), api('/api/predictions/group')],
  anchors: {
    rodada: '[class*="_roundNav_"]',
    resumo: '[class*="_roundSummary_"]',
    dia: '[class*="_dayHeader_"]',
    'cartao:topo': '[class*="_matchCard_"]',
  },
  duringGroup: true,
}

const TABLE: TabCase = {
  tab: 'standings',
  label: 'Carregando classificação...',
  data: [api('/api/matches')],
  anchors: {
    alternador: '[class*="_simBar_"]',
    titulo: '[class*="_groupHeader_"]',
    cabecalho: 'thead',
    linha: 'tbody tr',
  },
  duringGroup: true,
}

const MEMBERS: TabCase = {
  tab: 'members',
  label: 'Carregando membros...',
  data: [api(`${API_GROUP}/members`), api(`${API_GROUP}/join-requests`)],
  anchors: {
    pedidos: '[class*="_requestsTitle_"]',
    pedido: '[class*="_requestItem_"]',
    total: '[class*="_hint_"]',
    membro: '[class*="_item_"]',
  },
  duringGroup: false,
}

async function anchors(page: Page, selectors: Record<string, string>) {
  await page.evaluate(() => document.fonts.ready)
  return page.evaluate((entries) => {
    const main = document.querySelector('main')!
    return entries.map(([name, selector]) => {
      const box = main.querySelector(selector)?.getBoundingClientRect()
      if (!box) return { name, box: null }
      const values = [box.x, box.y + window.scrollY, box.width, box.height]
      return { name, box: name.endsWith(':topo') ? values.slice(0, 3) : values }
    })
  }, Object.entries(selectors))
}

type Anchors = Awaited<ReturnType<typeof anchors>>

function expectSame(pending: Anchors, loaded: Anchors) {
  pending.forEach(({ name, box }, index) => {
    const after = loaded[index].box
    expect(box, `${name} ausente no pendente`).not.toBeNull()
    expect(after, `${name} ausente no carregado`).not.toBeNull()
    box!.forEach((value, side) => {
      expect(Math.abs(value - after![side]), `${name}[${side}]`).toBeLessThanOrEqual(TOLERANCE)
    })
  })
}

async function expectNoSideScroll(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  )
  expect(overflow).toBeLessThanOrEqual(0)
}

async function pendingAnchors(page: Page, label: string, selectors: Record<string, string>) {
  await expect(page.getByText(label)).toBeAttached({ timeout: 20000 })
  await expect(page.getByRole('status').filter({ hasText: label })).toHaveCount(1)
  await expectNoSideScroll(page)
  return anchors(page, selectors)
}

async function loadedAnchors(page: Page, label: string, selectors: Record<string, string>) {
  await page.waitForFunction(
    ({ labels, wanted }) => {
      const main = document.querySelector('main')
      if (!main || labels.some((text) => document.body.innerText.includes(text))) return false
      return wanted.every((selector) => main.querySelector(selector))
    },
    { labels: ['Carregando grupo...', label], wanted: Object.values(selectors) },
    { timeout: 20000 },
  )
  await page.waitForTimeout(500)
  return anchors(page, selectors)
}

async function gateData(page: Page, data: RegExp[]) {
  const releases = await Promise.all(data.map((pattern) => gate(page, pattern)))
  return () => releases.forEach((release) => release())
}

async function secondVisit(page: Page, { tab, label, data, anchors: selectors, duringGroup }: TabCase) {
  await page.goto(`${GROUP}?tab=${tab}`)
  await loadedAnchors(page, label, selectors)
  const releaseGroup = await gate(page, api(API_GROUP))
  const releaseData = await gateData(page, data)
  await page.reload()
  const group = duringGroup
    ? await pendingAnchors(page, 'Carregando grupo...', selectors)
    : null
  releaseGroup()
  const pending = await pendingAnchors(page, label, selectors)
  releaseData()
  const done = await loadedAnchors(page, label, selectors)
  if (group) expectSame(group, done)
  expectSame(pending, done)
}

const phones = [
  { name: '320 px', width: 320, rootFont: 16 },
  { name: '390 px', width: 390, rootFont: 16 },
  { name: '390 px com fonte raiz de 20px', width: 390, rootFont: 20 },
]
const screens = [
  ...phones.map((screen) => ({ ...screen, tabs: [RANKING, PICKS, TABLE, MEMBERS] })),
  { name: '1280 px', width: 1280, rootFont: 16, tabs: [PICKS, TABLE, MEMBERS] },
]

async function setRootFont(page: Page, size: number) {
  await page.addInitScript((value) => {
    document.addEventListener('DOMContentLoaded', () => {
      const style = document.createElement('style')
      style.textContent = `html { font-size: ${value}px !important; }`
      document.head.append(style)
    })
  }, size)
}

for (const screen of screens) {
  test.describe(`âncoras das abas a ${screen.name}`, () => {
    test.use({
      viewport: { width: screen.width, height: 844 },
      isMobile: screen.width < 900,
      hasTouch: screen.width < 900,
    })
    test.setTimeout(60000)

    for (const tabCase of screen.tabs) {
      test(`${tabCase.tab}: segunda visita com grupo e dados lentos`, async ({ page }) => {
        await setRootFont(page, screen.rootFont)
        await mockApi(page)
        await secondVisit(page, tabCase)
      })
    }
  })
}

const MODAL_LOADING = 'Carregando palpites...'
const MODAL_ANCHORS = ['janela', 'rodada', 'jogo']

async function openModal(page: Page, width: number) {
  const scope = page.locator(width >= 1120 ? 'aside' : 'main')
  await scope.getByRole('button', { name: /^Ver palpites de/ }).first().click()
}

async function modalAnchors(page: Page) {
  await page.evaluate(() => document.fonts.ready)
  await page.waitForTimeout(800)
  return page.evaluate((names) => {
    const dialog = document.querySelector('[role="dialog"]')!
    const boxes = [
      dialog,
      dialog.querySelector('[class*="_roundNav_"]'),
      dialog.querySelector('li'),
    ]
    return boxes.map((element, index) => {
      const box = element?.getBoundingClientRect()
      return { name: names[index], box: box ? [box.x, box.y, box.width, box.height] : null }
    })
  }, MODAL_ANCHORS)
}

async function watchShifts(page: Page) {
  await page.evaluate(() => {
    const state = window as unknown as { cls: number }
    state.cls = 0
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries() as unknown as {
        value: number
        hadRecentInput: boolean
      }[]) {
        if (!entry.hadRecentInput) state.cls += entry.value
      }
    }).observe({ type: 'layout-shift' })
  })
}

async function measuredOpening(page: Page, width: number) {
  const release = await gate(page, api('/api/predictions/user'))
  await watchShifts(page)
  await openModal(page, width)
  await expect(page.getByRole('dialog').getByText(MODAL_LOADING)).toBeAttached()
  const pending = await modalAnchors(page)
  release()
  await expect(page.getByText(MODAL_LOADING)).toHaveCount(0)
  const done = await modalAnchors(page)
  const cls = await page.evaluate(() => (window as unknown as { cls: number }).cls)
  return { pending, done, cls }
}

for (const screen of [...phones, { name: '1280 px', width: 1280, rootFont: 16 }]) {
  test.describe(`janela de palpites do membro a ${screen.name}`, () => {
    test.use({
      viewport: { width: screen.width, height: 844 },
      isMobile: screen.width < 900,
      hasTouch: screen.width < 900,
    })
    test.setTimeout(60000)

    test('segunda abertura não desloca nada', async ({ page }, testInfo) => {
      await setRootFont(page, screen.rootFont)
      await mockApi(page)
      await page.goto(`${GROUP}?tab=leaderboard`)
      const first = await measuredOpening(page, screen.width)
      await page.reload()
      const second = await measuredOpening(page, screen.width)
      await testInfo.attach('medidas', {
        body: JSON.stringify({ first, second }),
        contentType: 'application/json',
      })
      console.log(`MEDIDAS ${screen.name} ${JSON.stringify({ first, second })}`)
      expectSame(second.pending, second.done)
      expect(second.cls).toBeLessThan(0.01)
    })

    test('fecha durante a carga e devolve o foco', async ({ page }) => {
      await setRootFont(page, screen.rootFont)
      await mockApi(page)
      await page.goto(`${GROUP}?tab=leaderboard`)
      await gate(page, api('/api/predictions/user'))
      await openModal(page, screen.width)
      await expect(page.getByRole('dialog').getByText(MODAL_LOADING)).toBeAttached()
      await page.keyboard.press('Escape')
      await expect(page.getByRole('dialog')).toHaveCount(0)
      await expect(page.getByRole('button', { name: /^Ver palpites de/ }).first()).toBeFocused()
    })
  })
}

test.describe('pior caso de 50 membros a 320 px', () => {
  test.use({ viewport: { width: 320, height: 844 }, isMobile: true, hasTouch: true })
  test.setTimeout(60000)

  for (const { tabCase, selector, rows } of [
    { tabCase: RANKING, selector: 'tbody tr', rows: 14 },
    { tabCase: MEMBERS, selector: '[class*="_item_"]', rows: 12 },
  ]) {
    test(`${tabCase.tab}: o esqueleto para no teto da tela`, async ({ page }) => {
      await mockApi(page, { dataset: 'worst-case' })
      const releaseData = await gateData(page, tabCase.data)
      await page.goto(`${GROUP}?tab=${tabCase.tab}`)
      await expect(page.getByText(tabCase.label)).toBeAttached({ timeout: 20000 })
      await expect(page.locator(`main ${selector}`)).toHaveCount(rows)
      await expectNoSideScroll(page)
      releaseData()
      await expect(page.locator(`main ${selector}`)).toHaveCount(50, { timeout: 20000 })
      await expectNoSideScroll(page)
    })
  }
})

test('Membros não é prometida enquanto o grupo carrega', async ({ page }) => {
  await mockApi(page)
  await gate(page, api(API_GROUP))
  await page.goto(`${GROUP}?tab=members`)
  await expect(page.getByText('Carregando grupo...')).toBeVisible()
  await expect(page.getByRole('status')).toHaveCount(0)
})
