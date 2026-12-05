import { expect, test, type Locator, type Page } from '@playwright/test'
import { DEMO, emulateNotch, openSignedIn } from './support/mockApi.ts'

const predictions = `/grupos/${DEMO.ownerGroupId}?tab=predictions`

function px(locator: Locator, property: string) {
  return locator.evaluate(
    (element, name) => parseFloat(getComputedStyle(element).getPropertyValue(name)),
    property,
  )
}

function box(locator: Locator) {
  return locator.evaluate((element) => {
    const { top, bottom, height } = element.getBoundingClientRect()
    return { top, bottom, height }
  })
}

function roundSelect(scope: Page | Locator) {
  return scope.getByRole('combobox').filter({ hasText: /Rodada \d+/ })
}

function touchTargets(page: Page) {
  return [
    page.getByRole('button', { name: 'Rodada anterior' }),
    roundSelect(page),
    page.getByRole('button', { name: 'Próxima rodada' }),
    page.getByRole('button', { name: /^Opções do grupo/ }),
  ]
}

test.describe('com toque', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })

  test('campos com pelo menos 16 px, para o iOS não dar zoom ao focar', async ({ page }) => {
    await openSignedIn(page, { path: predictions })
    await page.route('https://tbbc.app/api/rating', (route) =>
      route.fulfill({ status: 201, json: { ok: true, id: 'avaliacao-e2e' } }),
    )
    await expect.poll(() => px(roundSelect(page), 'font-size')).toBeGreaterThanOrEqual(16)

    const card = page.getByRole('group', { name: /^Flamengo contra Palmeiras/ })
    await card.getByRole('button', { name: 'Aumentar placar Flamengo' }).tap()
    await card.getByRole('button', { name: 'Aumentar placar Palmeiras' }).tap()
    await page.getByRole('button', { name: 'Salvar 1 palpite' }).tap()
    const feedback = page.getByRole('region', { name: 'Foi fácil salvar seus palpites?' })
    await feedback.getByRole('button', { name: 'Sim' }).tap()
    const comment = feedback.getByRole('textbox', { name: 'Comentário opcional' })
    await expect.poll(() => px(comment, 'font-size')).toBeGreaterThanOrEqual(16)

    await page.getByRole('link', { name: 'Grupo', exact: true }).tap()
    await expect(page.getByRole('region', { name: 'Palpites da rodada' })).toBeVisible()
    await expect.poll(() => px(roundSelect(page), 'font-size')).toBeGreaterThanOrEqual(16)

    await page.getByRole('link', { name: 'Ranking', exact: true }).tap()
    await page.getByTitle('Ver palpites de Rafa').tap()
    const modal = page.getByRole('dialog')
    await expect(modal.getByRole('heading', { name: 'Palpites de Rafa' })).toBeVisible()
    await expect.poll(() => px(roundSelect(modal), 'font-size')).toBeGreaterThanOrEqual(16)

    await page.goto(`/grupos/${DEMO.memberGroupId}?tab=predictions`)
    const source = page.getByRole('combobox').filter({ hasText: 'Resenha da Rodada' })
    await expect.poll(() => px(source, 'font-size')).toBeGreaterThanOrEqual(16)
  })

  test('placar abre o teclado de dígitos e o stepper aceita toques seguidos', async ({ page }) => {
    await openSignedIn(page, { path: predictions })
    const card = page.getByRole('group', { name: /^Flamengo contra Palmeiras/ })
    const score = card.getByRole('spinbutton', { name: 'Placar Flamengo' })
    await expect(score).toHaveAttribute('type', 'number')
    await expect(score).toHaveAttribute('inputmode', 'numeric')
    await expect(score).toHaveAttribute('pattern', '[0-9]*')
    for (const name of ['Aumentar placar Flamengo', 'Diminuir placar Flamengo']) {
      const step = card.getByRole('button', { name })
      await expect(step).toHaveCSS('touch-action', 'manipulation')
      await expect(step).toHaveCSS('user-select', 'none')
    }
    await expect(card.getByText('Flamengo', { exact: true })).not.toHaveCSS('user-select', 'none')
  })

  test('corpo do modal segura a rolagem sem rolar a página de trás', async ({ page }) => {
    await openSignedIn(page, { path: `/grupos/${DEMO.ownerGroupId}?tab=leaderboard` })
    await page.getByTitle('Ver palpites de Rafa').tap()
    const modal = page.getByRole('dialog')
    const last = modal.getByRole('listitem').last()
    await expect(last).toBeAttached()
    const overscroll = await last.evaluate((element) => {
      let node = element.parentElement
      while (node && !/auto|scroll/.test(getComputedStyle(node).overflowY))
        node = node.parentElement
      return node && getComputedStyle(node).overscrollBehaviorY
    })
    expect(overscroll).toBe('contain')
  })

  test('Anterior, Próxima, seletor de rodada e menu do grupo com alvo de 44 px', async ({
    page,
  }) => {
    await openSignedIn(page, { path: predictions })
    for (const target of touchTargets(page)) {
      await expect(target).toBeVisible()
      expect((await box(target)).height).toBeGreaterThanOrEqual(44)
    }
  })

  test('controles nativos no tema escuro e viewport que cobre a tela', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' })
    await openSignedIn(page, { path: predictions })
    await expect(page.locator('html')).toHaveCSS('color-scheme', 'dark')
    await expect(page.locator('meta[name="viewport"]')).toHaveAttribute(
      'content',
      /(?:^|,\s*)viewport-fit=cover(?:,|$)/,
    )
  })

  test('cabeçalho e barra de salvar fora do entalhe e do indicador de início', async ({ page }) => {
    await emulateNotch(page, { top: 47, bottom: 34 })
    await openSignedIn(page, { path: predictions })
    const header = page.getByRole('banner')
    const logo = header.getByRole('link', { name: 'Palpitaê: voltar aos grupos' })
    await expect(logo).toBeVisible()
    expect((await box(logo)).top).toBeGreaterThanOrEqual(47)
    for (const action of await header.getByRole('button').all()) {
      expect((await box(action)).top).toBeGreaterThanOrEqual(47)
    }

    const card = page.getByRole('group', { name: /^Flamengo contra Palmeiras/ })
    await card.getByRole('button', { name: 'Aumentar placar Flamengo' }).tap()
    await card.getByRole('button', { name: 'Aumentar placar Palmeiras' }).tap()
    const save = page.getByRole('button', { name: 'Salvar 1 palpite' })
    await expect(save).toBeVisible()
    const viewport = page.viewportSize()?.height ?? 0
    expect((await box(save)).bottom).toBeLessThanOrEqual(viewport - 34)

    const tabs = page.getByRole('link', { name: 'Palpitar', exact: true })
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
    await expect.poll(async () => Math.round((await box(header)).top)).toBe(0)
    expect((await box(tabs)).bottom).toBeCloseTo((await box(header)).bottom, 0)
  })
})

test.describe('com mouse', () => {
  test.use({ viewport: { width: 1280, height: 800 } })

  test('seletor de rodada mantém 14 px e os controles mantêm a altura', async ({ page }) => {
    await openSignedIn(page, { path: predictions })
    await expect(roundSelect(page)).toBeVisible()
    expect(await px(roundSelect(page), 'font-size')).toBe(14)
    for (const target of touchTargets(page)) {
      await expect(target).toBeVisible()
      expect((await box(target)).height).toBe(32)
    }
  })
})
