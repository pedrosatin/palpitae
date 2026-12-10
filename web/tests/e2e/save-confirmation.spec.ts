import { expect, test, type Page } from '@playwright/test'
import { DEMO, openSignedIn } from './support/mockApi.ts'

const predictions = (id: string) => `/grupos/${id}?tab=predictions`
const game = (page: Page, home = 'Flamengo') =>
  page.getByRole('group', { name: new RegExp(`^${home} contra`) })
const saveButton = (page: Page) => page.locator('[data-save-bar] > button').last()
const score = (page: Page, team: string) => page.getByRole('spinbutton', { name: `Placar ${team}` })
const allAnimations = (page: Page) => page.evaluate(() => document.getAnimations().length)

async function observeCheck(page: Page) {
  await page.addInitScript(() => {
    document.addEventListener('animationstart', (event) => {
      if (event.target instanceof SVGPathElement) {
        const drawsCheck = event.target
          .getAnimations()
          .some((animation) =>
            (animation.effect as KeyframeEffect)
              .getKeyframes()
              .some((frame) => 'strokeDashoffset' in frame),
          )
        if (drawsCheck) document.documentElement.dataset.checkDrawn = 'true'
      }
    })
  })
}

type Reply = 'ok' | 'rede' | 'recusa' | { status: number; error: string } | { locked: string[] }

async function holdSave(page: Page, path: 'predictions' | 'predictions/bulk', reply: Reply = 'ok') {
  const requested = Promise.withResolvers<void>()
  const released = Promise.withResolvers<void>()
  await page.route(
    `**/api/${path}`,
    async (route) => {
      requested.resolve()
      await released.promise
      if (reply === 'ok') return route.fallback()
      if (reply === 'rede') return route.abort('connectionfailed')
      if (reply === 'recusa')
        return route.fulfill({ status: 422, json: { error: 'Palpite bloqueado' } })
      if ('status' in reply)
        return route.fulfill({ status: reply.status, json: { error: reply.error } })
      const ids: string[] = route
        .request()
        .postDataJSON()
        .predictions.map((pick: { match_id: string }) => pick.match_id)
      return route.fulfill({
        json: {
          ok: true,
          saved: ids.filter((id) => !reply.locked.includes(id)),
          locked: reply.locked,
          not_found: [],
        },
      })
    },
    { times: 1 },
  )
  return { requested: requested.promise, reply: released.resolve }
}

async function fillGame(page: Page, home: string, away: string) {
  await page.getByRole('button', { name: `Aumentar placar ${home}` }).tap()
  await page.getByRole('button', { name: `Aumentar placar ${away}` }).tap()
}

async function fillTwo(page: Page) {
  await fillGame(page, 'Flamengo', 'Palmeiras')
  await fillGame(page, 'Grêmio', 'Internacional')
}

test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })

test('abre a rodada com palpite salvo e não desenha o check ao voltar à aba', async ({ page }) => {
  await observeCheck(page)
  await openSignedIn(page, { path: predictions(DEMO.ownerGroupId) })
  const card = game(page, 'Botafogo')
  await expect(card.getByText('salvo', { exact: true }).locator('svg')).toBeVisible({
    timeout: 10_000,
  })
  await expect(saveButton(page)).toHaveText('Nenhum palpite novo')
  expect(await allAnimations(page)).toBe(0)
  await page.getByRole('link', { name: 'Ranking', exact: true }).tap()
  await expect(page.getByRole('table')).toBeVisible()
  await page.getByRole('link', { name: 'Palpitar', exact: true }).tap()
  await expect(card.getByText('salvo', { exact: true }).locator('svg')).toBeVisible({
    timeout: 10_000,
  })
  await expect(page.locator('html')).not.toHaveAttribute('data-check-drawn', 'true')
})

test(
  'um botão salva a rodada e só diz "Tudo salvo" depois da resposta',
  { tag: '@smoke' },
  async ({ page }) => {
    await observeCheck(page)
    await openSignedIn(page, { path: predictions(DEMO.ownerGroupId), latencyMs: 100 })
    await fillTwo(page)
    await expect(saveButton(page)).toHaveText('Salvar 2 palpites')
    await expect(page.getByRole('button', { name: /^(Salvar|Atualizar|Salvo)/ })).toHaveCount(1)
    const save = await holdSave(page, 'predictions/bulk')
    await saveButton(page).tap()
    await save.requested
    try {
      await expect(saveButton(page)).toHaveText('Salvando...')
      await expect(saveButton(page)).toBeDisabled()
      await expect(game(page).getByText('não salvo')).toBeVisible()
      await expect(game(page).getByText('salvo', { exact: true })).toHaveCount(0)
      await expect(page.locator('html')).not.toHaveAttribute('data-check-drawn', 'true')
    } finally {
      save.reply()
    }

    await expect(saveButton(page)).toHaveText('Tudo salvo')
    await expect(game(page).getByText('salvo', { exact: true }).locator('svg')).toBeVisible()
    await expect(page.locator('html')).toHaveAttribute('data-check-drawn', 'true')
    await expect.poll(() => allAnimations(page)).toBe(0)
  },
)

async function observeSaveButton(page: Page) {
  await page.addInitScript(() => {
    const log: string[] = []
    Object.assign(window, { saveColorRuns: log })
    document.addEventListener('transitionrun', (event) => {
      const target = event.target as HTMLElement
      if (event.propertyName !== 'background-color' || !target.closest('[data-save-bar]')) return
      if (target.tagName === 'BUTTON') log.push(target.textContent ?? '')
    })
  })
}

const colorRuns = (page: Page) =>
  page.evaluate(() => (window as unknown as { saveColorRuns: string[] }).saveColorRuns)

async function labelBox(page: Page) {
  const box = await saveButton(page).locator('[data-reserve]').boundingBox()
  return { x: box!.x, width: box!.width }
}

async function textLeft(page: Page) {
  return saveButton(page).evaluate((button) => {
    const walker = document.createTreeWalker(button, NodeFilter.SHOW_TEXT)
    const range = document.createRange()
    range.selectNodeContents(walker.nextNode()!)
    return range.getBoundingClientRect().left
  })
}

test('o botão desenha o check e a cor entra e sai com transição', async ({ page }) => {
  await observeSaveButton(page)
  await openSignedIn(page, { path: predictions(DEMO.ownerGroupId), latencyMs: 100 })
  await fillTwo(page)
  await expect(saveButton(page)).toHaveText('Salvar 2 palpites')
  const typed = await labelBox(page)
  const runsBeforeSave = (await colorRuns(page)).length
  const save = await holdSave(page, 'predictions/bulk')
  await saveButton(page).tap()
  await save.requested
  try {
    await expect(saveButton(page)).toHaveText('Salvando...')
    expect((await colorRuns(page)).length).toBe(runsBeforeSave)
    expect(await labelBox(page)).toEqual(typed)
  } finally {
    save.reply()
  }

  const check = saveButton(page).locator('svg path')
  await expect(check).toHaveCSS('animation-name', /drawCheck/)
  await expect.poll(() => colorRuns(page)).toContain('Tudo salvo')
  expect(await labelBox(page)).toEqual(typed)
  const flashed = await textLeft(page)
  const runsInFlash = (await colorRuns(page)).length

  await expect(check).toHaveCount(0, { timeout: 10_000 })
  await expect.poll(async () => (await colorRuns(page)).length).toBeGreaterThan(runsInFlash)
  await expect(saveButton(page)).toHaveText('Tudo salvo')
  expect(await labelBox(page)).toEqual(typed)
  expect(await textLeft(page)).toBe(flashed)
})

test('alterar e desfazer um placar durante a confirmação não redesenha o check', async ({
  page,
}) => {
  await openSignedIn(page, { path: predictions(DEMO.ownerGroupId) })
  await fillGame(page, 'Flamengo', 'Palmeiras')
  await saveButton(page).tap()
  const check = saveButton(page).locator('svg path')
  await expect(check).toHaveCSS('animation-name', /drawCheck/)

  const click = (name: string) =>
    page.getByRole('button', { name }).evaluate((element) => (element as HTMLButtonElement).click())
  await click('Aumentar placar Flamengo')
  await expect(saveButton(page)).toHaveText('Salvar 1 palpite')
  await expect(check).toHaveCount(0)
  await click('Diminuir placar Flamengo')
  await expect(saveButton(page)).toHaveText('Tudo salvo')
  await page.waitForTimeout(500)
  expect(await check.count()).toBe(0)
})

test('rodada sem palpite diz "Nenhum palpite novo" e não anima ao montar', async ({ page }) => {
  await observeSaveButton(page)
  await openSignedIn(page, { path: predictions(DEMO.ownerGroupId), latencyMs: 100 })
  await expect(saveButton(page)).toHaveText('Nenhum palpite novo')
  const mounted = await labelBox(page)
  await page.getByRole('button', { name: 'Próxima rodada' }).tap()

  await expect(page.locator('#predictions-round-select')).toHaveValue('20')
  await expect(saveButton(page)).toHaveText('Nenhum palpite novo')
  await expect(saveButton(page)).toBeDisabled()
  await expect(saveButton(page).locator('svg')).toHaveCount(0)
  expect(await labelBox(page)).toEqual(mounted)
  expect(await colorRuns(page)).toEqual([])
})

test(
  'sucesso parcial: o jogo recusado mostra o motivo e o botão não diz "Tudo salvo"',
  { tag: '@smoke' },
  async ({ page }) => {
    await openSignedIn(page, { path: predictions(DEMO.ownerGroupId), latencyMs: 100 })
    await fillTwo(page)
    const save = await holdSave(page, 'predictions/bulk', { locked: ['demo-19-3'] })
    await saveButton(page).tap()
    await save.requested
    save.reply()

    await expect(game(page).getByText('salvo', { exact: true })).toBeVisible()
    const refused = game(page, 'Grêmio')
    await expect(refused.getByText('Jogo já bloqueado. Palpite não salvo.')).toBeVisible()
    await expect(score(page, 'Grêmio')).toHaveValue('')
    await expect(page.getByRole('alert')).toContainText('1 palpite salvo.')
    await expect(saveButton(page)).toHaveText('Nada a salvar')
    await expect(saveButton(page)).toBeDisabled()
  },
)

test(
  'erro de rede mantém os valores e o rascunho depois de recarregar',
  { tag: '@smoke' },
  async ({ page }) => {
    await observeCheck(page)
    await openSignedIn(page, { path: predictions(DEMO.ownerGroupId), latencyMs: 100 })
    await fillTwo(page)
    const save = await holdSave(page, 'predictions/bulk', 'rede')
    await saveButton(page).tap()
    await save.requested
    save.reply()

    await expect(page.getByRole('alert')).toHaveText('Erro de conexão. Tente novamente.')
    for (const home of ['Flamengo', 'Grêmio']) {
      await expect(game(page, home).getByText('Erro de conexão. Tente novamente.')).toBeVisible()
      await expect(game(page, home).getByText('não salvo')).toBeVisible()
      await expect(score(page, home)).toHaveValue('1')
    }
    await expect(saveButton(page)).toHaveText('Salvar 2 palpites')
    await expect(page.locator('html')).not.toHaveAttribute('data-check-drawn', 'true')

    await page.reload()
    await expect(score(page, 'Grêmio')).toHaveValue('1')
    await expect(saveButton(page)).toHaveText('Salvar 2 palpites')
    await saveButton(page).tap()
    await expect(saveButton(page)).toHaveText('Tudo salvo')
  },
)

test(
  '4xx do envio inteiro mantém o placar digitado e o motivo no jogo',
  { tag: '@smoke' },
  async ({ page }) => {
    await openSignedIn(page, { path: predictions(DEMO.ownerGroupId), latencyMs: 100 })
    await page.getByRole('button', { name: 'Aumentar placar Botafogo' }).tap()
    const save = await holdSave(page, 'predictions/bulk', { status: 403, error: 'Acesso negado' })
    await saveButton(page).tap()
    await save.requested
    save.reply()

    await expect(game(page, 'Botafogo').getByText('Acesso negado')).toBeVisible()
    await expect(score(page, 'Botafogo')).toHaveValue('3')
    await expect(game(page, 'Botafogo').getByText('não salvo')).toBeVisible()
    await expect(saveButton(page)).toHaveText('Salvar 1 palpite')
  },
)

test(
  'grupo só vencedor mantém a escolha no erro 500 e reenvia pelo botão',
  { tag: '@smoke' },
  async ({ page }) => {
    await observeCheck(page)
    await openSignedIn(page, { path: predictions(DEMO.memberGroupId), latencyMs: 100 })
    const card = game(page)
    const home = card.getByRole('radio', { name: 'Casa' })
    await expect(card.getByText('sem palpite')).toBeVisible()
    const save = await holdSave(page, 'predictions', {
      status: 500,
      error: 'Erro ao salvar palpite',
    })
    await home.tap()
    await save.requested
    try {
      await expect(home).toBeChecked()
      await expect(card.getByText('não salvo')).toBeVisible()
      await expect(card.locator('svg path[pathLength="100"]')).toHaveCount(0)
    } finally {
      save.reply()
    }
    await expect(card.getByRole('alert')).toHaveText('Erro ao salvar palpite')
    await expect(home).toBeChecked()
    await expect(page.locator('html')).not.toHaveAttribute('data-check-drawn', 'true')
    await saveButton(page).tap()
    await expect(card.getByText('salvo', { exact: true })).toBeVisible()
  },
)

test(
  'grupo só vencedor volta ao salvo na recusa sem mostrar o check',
  { tag: '@smoke' },
  async ({ page }) => {
    await observeCheck(page)
    await openSignedIn(page, { path: predictions(DEMO.memberGroupId), latencyMs: 100 })
    const card = game(page)
    const home = card.getByRole('radio', { name: 'Casa' })
    const save = await holdSave(page, 'predictions', 'recusa')
    await home.tap()
    await save.requested
    save.reply()

    await expect(card.getByRole('alert')).toHaveText('Palpite bloqueado')
    await expect(home).not.toBeChecked()
    await expect(card.getByText('sem palpite')).toBeVisible()
    await expect(card.locator('svg path[pathLength="100"]')).toHaveCount(0)
    await expect(page.locator('html')).not.toHaveAttribute('data-check-drawn', 'true')
  },
)

test('movimento reduzido troca a cor e mostra o check inteiro', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await observeCheck(page)
  await openSignedIn(page, { path: predictions(DEMO.ownerGroupId), latencyMs: 100 })
  await fillGame(page, 'Flamengo', 'Palmeiras')
  const card = game(page)
  const color = await card.getByText('não salvo').evaluate(async (element) => {
    await Promise.all(element.getAnimations().map((animation) => animation.finished))
    return getComputedStyle(element).color
  })

  await saveButton(page).tap()
  const buttonCheck = saveButton(page).locator('svg path')
  await expect(buttonCheck).toHaveCSS('animation-name', 'none')
  await expect(buttonCheck).toHaveCSS('stroke-dasharray', 'none')
  const saved = card.getByText('salvo', { exact: true })
  const check = saved.locator('path')
  await expect(check).toBeVisible()
  await expect(check).toHaveCSS('stroke-dasharray', 'none')
  await expect(check).toHaveCSS('stroke-dashoffset', '0px')
  await expect.poll(() => allAnimations(page)).toBe(0)
  await expect(saved).not.toHaveCSS('color', color)
  await expect(page.locator('html')).not.toHaveAttribute('data-check-drawn', 'true')
})
