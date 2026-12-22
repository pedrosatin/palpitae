import { expect, test, type Locator, type Page } from '@playwright/test'
import { DEMO, emulateNotch, openSignedIn } from './support/mockApi.ts'
import { openGroupRules } from './support/createGroup.ts'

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

function horizontal(locator: Locator) {
  return locator.evaluate((element) => {
    const { left, right } = element.getBoundingClientRect()
    return { left: Math.round(left), right: Math.round(right) }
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

async function expectTouchHeight(targets: Locator) {
  await expect(targets.first()).toBeVisible()
  for (const target of await targets.all()) {
    await expect.poll(async () => (await box(target)).height).toBeGreaterThanOrEqual(44)
  }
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
    const comment = feedback.getByRole('textbox', { name: 'Comentário' })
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

  test('Simular e seletor da Tabela têm higiene de toque e seguram a rolagem interna', async ({
    page,
  }) => {
    await openSignedIn(page, { path: `/grupos/${DEMO.ownerGroupId}?tab=standings` })
    const modes = page.getByRole('group', { name: 'Qual tabela mostrar' })
    for (const option of await modes.getByRole('button').all()) {
      await expect(option).toHaveCSS('touch-action', 'manipulation')
      await expect(option).toHaveCSS('user-select', 'none')
      expect(await option.evaluate((el) => getComputedStyle(el).webkitUserSelect)).toBe('none')
    }

    await modes.getByRole('button', { name: 'Meus palpites', exact: true }).tap()
    const shortcut = page.getByRole('link', { name: 'Palpitar', exact: true }).last()
    await expect(shortcut).toHaveCSS('touch-action', 'manipulation')
    await expect(shortcut).toHaveCSS('user-select', 'none')
    expect(await shortcut.evaluate((el) => getComputedStyle(el).webkitUserSelect)).toBe('none')

    await modes.getByRole('button', { name: 'Simular', exact: true }).tap()
    const tablePane = page.getByRole('region', { name: 'Tabela simulada' })
    const panel = page.getByRole('region', { name: 'Placares da rodada' })
    const round = panel.getByRole('region', { name: 'Rodada 19' })
    await expect(tablePane).toHaveCSS('overscroll-behavior-y', 'contain')
    await expect(tablePane).toHaveCSS('overscroll-behavior-x', 'contain')
    await expect(round).toHaveCSS('overscroll-behavior-y', 'contain')
    await expect(round).toHaveCSS('overscroll-behavior-x', 'contain')
    expect(
      await panel
        .getByRole('button', { name: 'Sortear', exact: true })
        .evaluate((el) => getComputedStyle(el.parentElement!).overscrollBehaviorX),
    ).toBe('contain')

    await panel.getByRole('button', { name: 'Limpar', exact: true }).tap()
    await page.getByRole('button', { name: 'Compartilhar', exact: true }).tap()

    const controls = [
      page.getByRole('button', { name: 'Compartilhar', exact: true }),
      page.getByRole('button', { name: 'Copiar link', exact: true }),
      page.getByRole('button', { name: 'Compartilhar PNG', exact: true }),
      panel.getByRole('button', { name: 'Rodada anterior' }),
      panel.getByRole('button', { name: 'Próxima rodada' }),
      panel.getByRole('button', { name: 'Ver tabela' }),
      panel.getByRole('group', { name: 'Mudanças na tabela' }).getByRole('button').first(),
      panel.getByRole('button', { name: 'Meus palpites', exact: true }),
      panel.getByRole('button', { name: 'Galera', exact: true }),
      panel.getByRole('button', { name: 'Sortear', exact: true }),
      panel.getByRole('button', { name: 'Limpar', exact: true }),
      panel.getByRole('button', { name: /^Mais um gol/ }).first(),
      panel.getByRole('button', { name: /^Menos um gol/ }).first(),
      panel.getByRole('button', { name: 'Voltar tudo aos meus palpites' }),
    ]
    for (const control of controls) {
      await expect(control).toHaveCSS('touch-action', 'manipulation')
      await expect(control).toHaveCSS('user-select', 'none')
      expect(await control.evaluate((el) => getComputedStyle(el).webkitUserSelect)).toBe('none')
    }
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

  test('Membros, Configurações, Importar e InfoHint com alvo de 44 px', async ({ page }) => {
    await openSignedIn(page, { path: `/grupos/${DEMO.ownerGroupId}?tab=members` })
    for (const name of ['Aprovar', 'Recusar', 'Remover']) {
      await expectTouchHeight(
        page.getByRole('main').getByRole('button', { name: new RegExp(`^${name}`) }),
      )
    }

    await page.goto('/configuracoes')
    await expectTouchHeight(page.getByRole('button', { name: 'Sair de todos' }))

    await page.goto(`/grupos/${DEMO.memberGroupId}?tab=predictions`)
    await expectTouchHeight(page.getByRole('button', { name: 'Importar', exact: true }))
    await expectTouchHeight(
      page
        .getByText(/palpites para importar de:|Importar palpites de:/)
        .locator('..')
        .getByRole('combobox'),
    )

    await page.goto(predictions)
    await expectTouchHeight(page.getByRole('button', { name: 'fase eliminatória' }))
  })

  test('Configurar grupo e Criar grupo com alvo de 44 px', async ({ page }) => {
    await openSignedIn(page, { path: predictions })
    await page.getByRole('button', { name: /^Opções do grupo/ }).tap()
    await page.getByRole('menuitem', { name: 'Configurações do grupo' }).tap()
    await expectTouchHeight(page.locator('label[for="edit-join-requests"]'))

    await page.goto('/')
    await page.getByRole('button', { name: 'Criar grupo' }).first().tap()
    const dialog = page.getByRole('dialog', { name: 'Criar grupo' })
    await expectTouchHeight(dialog.getByRole('button', { name: /^Regras do grupo/ }))
    await openGroupRules(dialog)
    await expectTouchHeight(dialog.locator('[class*="presetBtn"]'))
    await expectTouchHeight(dialog.locator('#points-exact, #points-winner'))
    await expectTouchHeight(dialog.getByRole('button', { name: 'Placar exato' }))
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

  test('simulacao compartilhada: voltar abaixo do entalhe com alvo de 44 px', async ({ page }) => {
    await emulateNotch(page, { top: 47, bottom: 34 })
    await openSignedIn(page, {
      path: `/simulacao/brasileirao-2026#r=20&s=1.ztntfp.&g=${DEMO.ownerGroupId}&c=BSA&t=league`,
    })
    const back = page.getByRole('link', { name: '← Meus grupos' })
    await expect(back).toBeVisible()
    expect((await box(back)).top).toBeGreaterThanOrEqual(47)
    expect((await box(back)).height).toBeGreaterThanOrEqual(44)
    await expect(back).toHaveCSS('touch-action', 'manipulation')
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

test.describe('em paisagem com entalhe', () => {
  test.use({ viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true })

  const side = 47
  const width = 844

  async function expectEdgeToEdge(bar: Locator, firstControl: Locator) {
    await expect(firstControl).toBeVisible()
    await expect.poll(() => horizontal(bar)).toEqual({ left: 0, right: width })
    await expect.poll(async () => (await horizontal(firstControl)).left).toBe(side)
  }

  async function expectInsideInsets(page: Page) {
    const controls = page
      .getByRole('main')
      .locator('h1, h2, h3, p, a, button, input, select, [role="combobox"]')
      .filter({ visible: true })
    await expect(controls.first()).toBeVisible()
    for (const control of await controls.all()) {
      const { left, right } = await horizontal(control)
      if (right - left <= 1) continue
      expect(left).toBeGreaterThanOrEqual(side)
      expect(right).toBeLessThanOrEqual(width - side)
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
  }

  test.beforeEach(async ({ page }) => {
    await emulateNotch(page, { top: 0, bottom: 21, left: side, right: side })
  })

  test('simulacao compartilhada em paisagem fica fora do recuo lateral', async ({ page }) => {
    await openSignedIn(page, {
      path: `/simulacao/brasileirao-2026#r=20&s=1.ztntfp.&g=${DEMO.ownerGroupId}&c=BSA&t=league`,
    })
    const back = page.getByRole('link', { name: '← Meus grupos' })
    await expect(back).toBeVisible()
    expect((await horizontal(back)).left).toBeGreaterThanOrEqual(side)
    expect((await box(back)).height).toBeGreaterThanOrEqual(44)
  })

  test('barras de borda a borda e conteúdo fora do recuo nas telas logadas', async ({ page }) => {
    await openSignedIn(page, { path: predictions })
    await expect(page.getByRole('group', { name: /^Flamengo contra Palmeiras/ })).toBeVisible()
    const header = page.getByRole('banner')
    const home = header.getByRole('link', { name: /voltar aos grupos/i })
    await expectEdgeToEdge(header, home)
    const firstTab = page.getByRole('link', { name: 'Palpitar', exact: true })
    await expect.poll(() => horizontal(firstTab.locator('..'))).toEqual({ left: 0, right: width })
    expect((await horizontal(firstTab)).left).toBe(side)
    await expectInsideInsets(page)

    for (const tab of ['leaderboard', 'members']) {
      await page.goto(`/grupos/${DEMO.ownerGroupId}?tab=${tab}`)
      await expect(page.getByRole('main').getByText('Rafa').first()).toBeVisible()
      await expectInsideInsets(page)
    }

    for (const [path, ready] of [
      ['/', 'Seus grupos'],
      ['/configuracoes', 'Configurações'],
    ]) {
      await page.goto(path)
      await expect(page.getByRole('heading', { name: ready })).toBeVisible()
      await expectEdgeToEdge(header, header.getByRole('link').first())
      await expectInsideInsets(page)
    }
  })

  test('barra de borda a borda e conteúdo fora do recuo nas telas públicas', async ({ page }) => {
    await page.route('**/api/**', (route) => route.fulfill({ json: { authenticated: false } }))
    for (const path of ['/', '/entrar']) {
      await page.goto(path)
      const header = page.getByRole('banner')
      const logo = path === '/' ? header.getByRole('link').first() : header.getByRole('img').first()
      await expectEdgeToEdge(header, logo)
      await expectInsideInsets(page)
    }
  })
})

test.describe('com mouse', () => {
  test.use({ viewport: { width: 1280, height: 800 } })

  test('Membros, Configurações e Criar grupo mantêm a altura do computador', async ({ page }) => {
    const height = async (target: Locator) => {
      await expect(target).toBeVisible()
      return target.evaluate((element) => (element as HTMLElement).offsetHeight)
    }
    await openSignedIn(page, { path: `/grupos/${DEMO.ownerGroupId}?tab=members` })
    expect(await height(page.getByRole('button', { name: /^Remover/ }).first())).toBe(25)

    await page.goto('/configuracoes')
    expect(await height(page.getByRole('button', { name: 'Sair de todos' }))).toBe(25)

    await page.goto('/')
    await page.getByRole('button', { name: 'Criar grupo' }).first().click()
    const dialog = page.getByRole('dialog', { name: 'Criar grupo' })
    await openGroupRules(dialog)
    expect(await height(dialog.locator('[class*="presetBtn"]').first())).toBe(42)
    expect(await height(dialog.locator('#points-exact'))).toBeLessThan(44)
  })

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
