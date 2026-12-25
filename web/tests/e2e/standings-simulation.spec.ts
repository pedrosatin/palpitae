import { readFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'
import { DEMO, mockApi, openSignedIn } from './support/mockApi.ts'

const groupPath = `/grupos/${DEMO.ownerGroupId}`

for (const width of [320, 390, 1440]) {
  test(`tabela com meus palpites a ${width} px sem rolagem lateral e colunas legíveis`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: width > 1000 ? 900 : 780 })
    await openSignedIn(page, { path: `${groupPath}?tab=standings` })

    const table = page.getByRole('table').first()
    await expect(table).toBeVisible()

    const legend = page.getByRole('list', { name: 'Zonas da classificação' })
    await expect(legend.getByRole('listitem')).toHaveText(['Título', 'G6', 'Z4'])
    await expect(table.getByRole('row').nth(1).getByRole('cell').first()).toHaveText('1 Título')
    await expect(table.getByRole('row').nth(17).getByRole('cell').first()).toHaveText('17 Z4')

    const atualButton = page.getByRole('button', { name: 'Atual' })
    const meusButton = page.getByRole('button', { name: 'Meus palpites' })
    await expect(atualButton).toBeVisible()
    await expect(meusButton).toBeVisible()
    expect((await atualButton.boundingBox())!.height).toBeGreaterThanOrEqual(44)
    expect((await meusButton.boundingBox())!.height).toBeGreaterThanOrEqual(44)

    if (width === 320) {
      expect(
        (await table.locator('tbody td:nth-child(3)').first().boundingBox())!.width,
      ).toBeGreaterThanOrEqual(96)
    }

    await meusButton.click()
    await expect(legend).toBeVisible()
    await expect(table.getByRole('row').nth(6).getByRole('cell').first()).toContainText('6 G6')
    await expect(table.getByRole('row').nth(7).getByRole('cell').first()).not.toContainText('G6')

    const banner = page.getByRole('status').filter({ hasText: 'Simulação' })
    await expect(banner).toBeVisible()
    await expect(banner).toContainText(/Tabela se \d+ jogo/)

    const shortcut = banner.getByRole('link', { name: 'Palpitar' })
    await expect(shortcut).toBeVisible()
    expect((await shortcut.boundingBox())!.height).toBeGreaterThanOrEqual(44)

    const metrics = await table.evaluate((node) => {
      const wrap = node.parentElement as HTMLElement
      const team = node.querySelector('tbody td:nth-child(3)') as HTMLElement
      const position = node.querySelector('tbody td') as HTMLElement
      const stripe = getComputedStyle(position, '::before')
      const headers = [...node.querySelectorAll('thead th')].map((th) => ({
        text: th.textContent?.trim() ?? '',
        visible: getComputedStyle(th).display !== 'none',
      }))
      return {
        pageOverflow: document.documentElement.scrollWidth - window.innerWidth,
        wrapOverflow: wrap.scrollWidth - wrap.clientWidth,
        teamWidth: team.clientWidth,
        stripeWidth: stripe.inlineSize,
        headers,
      }
    })

    expect(metrics.pageOverflow).toBeLessThanOrEqual(0)
    expect(metrics.wrapOverflow).toBe(0)
    expect(metrics.stripeWidth).toBe('3px')
    expect(metrics.teamWidth).toBeGreaterThanOrEqual(width === 320 ? 96 : 120)

    if (width < 680) {
      for (const col of ['P', 'J', 'V', 'E', 'D']) {
        const header = metrics.headers.find((h) => h.text === col)
        expect(header?.visible, `coluna ${col} visível a ${width} px`).toBe(true)
      }
    }

    await atualButton.click()
    await expect(banner).toBeHidden()
  })
}

test('atalho no aviso de cobertura abre a aba Palpitar do mesmo grupo', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 780 })
  await openSignedIn(page, { path: `${groupPath}?tab=standings` })

  await page.getByRole('button', { name: 'Meus palpites' }).click()
  const banner = page.getByRole('status').filter({ hasText: 'Simulação' })
  await expect(banner).toBeVisible()

  await banner.getByRole('link', { name: 'Palpitar' }).click()
  await expect(page).toHaveURL(new RegExp(`${groupPath}$`))
  await expect(
    page.getByTestId('group-tabs').getByRole('link', { name: 'Palpitar' }),
  ).toHaveAttribute('aria-current', 'page')
})

const modeLabel = 'Qual tabela mostrar'
const panelLabel = 'Placares da rodada'

for (const width of [320, 390, 1024]) {
  for (const colorScheme of ['light', 'dark'] as const) {
    test(`Simular a ${width} px no tema ${colorScheme}`, async ({ page }, testInfo) => {
      await page.setViewportSize({ width, height: width > 1000 ? 900 : 780 })
      await page.emulateMedia({ colorScheme })
      await openSignedIn(page, { path: `${groupPath}?tab=standings` })

      const modes = page.getByRole('group', { name: modeLabel })
      await modes.getByRole('button', { name: 'Simular', exact: true }).click()
      const panel = page.getByRole('region', { name: panelLabel })
      const tablePane = page.getByRole('region', { name: 'Tabela simulada' })
      const table = tablePane.getByRole('table')
      const round = panel.getByRole('region', { name: 'Rodada 19' })
      await expect(panel.getByText('em andamento')).toBeVisible()
      await expect(tablePane.getByRole('list', { name: 'Zonas da classificação' })).toBeVisible()
      await expect(tablePane.getByText('± em relação à tabela Atual')).toHaveCount(1)

      const screenshot = testInfo.outputPath(`simular-${width}-${colorScheme}.png`)
      await page.screenshot({ path: screenshot, fullPage: true })
      await testInfo.attach('Modo Simular', { path: screenshot, contentType: 'image/png' })

      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
      for (const region of [tablePane, round]) {
        const overflow = await region.evaluate((node) => node.scrollWidth - node.clientWidth)
        expect(overflow).toBe(0)
      }
      if (width === 320) {
        const teamColumn = await table.locator('tbody td:nth-child(3)').first().boundingBox()
        expect(teamColumn!.width).toBeGreaterThanOrEqual(96)
      }

      const last = round.getByRole('listitem').last()
      const plus = last.getByRole('button', { name: 'Mais um gol do Juventude' })
      const minus = last.getByRole('button', { name: 'Menos um gol do Juventude' })
      await expect(minus).toBeDisabled()
      await plus.focus()
      const scroll = await round.evaluate((node) => {
        node.scrollTop = node.scrollHeight
        return node.scrollTop
      })
      const points = table.getByRole('row').filter({ hasText: 'Sport' }).getByRole('cell').nth(3)
      await expect(points).toHaveText('6')
      const target = await plus.boundingBox()
      expect(target!.width).toBeGreaterThanOrEqual(44)
      expect(target!.height).toBeGreaterThanOrEqual(44)
      await plus.click()
      await expect(points).toHaveText('4')
      await expect(last.getByText('ajustado')).toBeVisible()
      expect(await round.evaluate((node) => node.scrollTop)).toBe(scroll)
      expect(scroll).toBeGreaterThan(0)
      await expect(plus).toBeFocused()
      await minus.focus()
      await minus.press('Enter')
      await expect(points).toHaveText('6')
      await expect(minus).toBeFocused()
      await expect(minus).toBeDisabled()

      if (width < 720) {
        const before = await tablePane.boundingBox()
        const nextRound = panel.getByRole('button', { name: 'Próxima rodada' })
        const nextX = (await nextRound.boundingBox())!.x
        await panel.getByRole('button', { name: 'Ver tabela' }).click()
        await expect(round).toBeHidden()
        expect((await nextRound.boundingBox())!.x).toBe(nextX)
        const ongoing = await panel.getByText('em andamento').evaluate((node) => {
          const lineHeight = parseFloat(getComputedStyle(node).lineHeight)
          return node.getBoundingClientRect().height / lineHeight
        })
        expect(ongoing).toBeLessThan(1.5)
        expect((await tablePane.boundingBox())!.height).toBeGreaterThan(before!.height)
        await table.getByRole('row').last().scrollIntoViewIfNeeded()
        await expect(table.getByRole('row').last()).toBeInViewport()
        await expect(panel.getByRole('button', { name: 'Editar placares' })).toBeVisible()
      } else {
        const tableBounds = await tablePane.boundingBox()
        const panelBounds = await panel.boundingBox()
        expect(tableBounds!.x + tableBounds!.width).toBeLessThanOrEqual(panelBounds!.x)
      }
    })
  }
}

for (const width of [320, 360]) {
  test(`Simular a ${width} px segura a rolagem e cabe variação de 2 dígitos`, async ({ page }) => {
    await page.setViewportSize({ width, height: 780 })
    await openSignedIn(page, { path: `${groupPath}?tab=standings` })
    await page.getByRole('button', { name: 'Simular', exact: true }).click()
    const tablePane = page.getByRole('region', { name: 'Tabela simulada' })
    const round = page.getByRole('region', { name: panelLabel }).getByRole('region', {
      name: 'Rodada 19',
    })
    for (const region of [tablePane, round]) {
      expect(await region.evaluate((node) => getComputedStyle(node).overscrollBehaviorY)).toBe(
        'contain',
      )
    }
    const cells = tablePane.locator('tbody td:first-child')
    await expect(cells.first()).toBeVisible()
    const overflow = await cells.evaluateAll((tds) =>
      tds.slice(0, 2).map((td, index) => {
        const delta = td.querySelector<HTMLElement>('[class*="delta"]')!
        delta.textContent = index === 0 ? '▲12' : '▼14'
        return td.scrollWidth - td.clientWidth
      }),
    )
    expect(overflow).toEqual([0, 0])
    expect(
      (await tablePane.locator('tbody td:nth-child(3)').first().boundingBox())!.width,
    ).toBeGreaterThanOrEqual(96)
  })
}

test('rascunho persiste por grupo e nunca grava palpites', async ({ page }) => {
  const writes: string[] = []
  page.on('request', (request) => {
    if (
      /\/(predictions)(\/|$)/.test(new URL(request.url()).pathname) &&
      ['POST', 'PUT'].includes(request.method())
    ) {
      writes.push(request.url())
    }
  })
  const path = `${groupPath}?tab=standings`
  await openSignedIn(page, { path })
  const enterSimulation = () =>
    page
      .getByRole('group', { name: modeLabel })
      .getByRole('button', { name: 'Simular', exact: true })
      .click()
  const panel = page.getByRole('region', { name: panelLabel })
  const game = panel.getByRole('listitem', { name: 'Botafogo × Fluminense' })
  const addGoal = game.getByRole('button', { name: 'Mais um gol do Botafogo' })
  const adjusted = game.getByText('ajustado')

  await enterSimulation()
  await expect(game.getByText(/seu palpite/)).toBeVisible()
  const initialRow = await page.getByRole('row').filter({ hasText: 'Botafogo' }).first().innerText()
  await addGoal.click()
  await expect(adjusted).toBeVisible()
  await panel.getByRole('button', { name: 'Próxima rodada' }).click()
  await expect(panel.getByRole('region', { name: 'Rodada 20' })).toBeVisible()
  await addGoal.click()
  await expect(adjusted).toBeVisible()
  await panel.getByRole('button', { name: 'Rodada anterior' }).click()
  await expect(adjusted).toBeVisible()
  await panel.getByRole('button', { name: 'Rodada anterior' }).click()
  await expect(panel.getByRole('region', { name: 'Rodada 18' })).toBeVisible()
  await expect(game.getByText('Encerrado')).toBeVisible()
  await expect(addGoal).toHaveCount(0)

  await page.reload()
  await enterSimulation()
  await expect(adjusted).toBeVisible()
  await page.goto(`/grupos/${DEMO.memberGroupId}?tab=standings`)
  await enterSimulation()
  await expect(addGoal).toBeEnabled()
  await expect(adjusted).toHaveCount(0)

  await page.goto(path)
  await enterSimulation()
  await expect(adjusted).toBeVisible()
  await panel.getByRole('button', { name: 'Limpar' }).click()
  await expect(game.getByText('–', { exact: true })).toHaveCount(2)
  await panel.getByRole('button', { name: 'Meus palpites', exact: true }).click()
  await expect(adjusted).toHaveCount(0)
  await addGoal.click()
  await panel.getByRole('button', { name: 'Voltar tudo aos meus palpites' }).click()
  await expect(adjusted).toHaveCount(0)
  expect(await page.getByRole('row').filter({ hasText: 'Botafogo' }).first().innerText()).toBe(
    initialRow,
  )
  await panel.getByRole('button', { name: 'Próxima rodada' }).click()
  await expect(addGoal).toBeEnabled()
  await expect(adjusted).toHaveCount(0)
  expect(writes).toEqual([])
})

for (const colorScheme of ['light', 'dark'] as const) {
  test(`Galera protege palpites ocultos e Sortear preenche a rodada a 320 px no tema ${colorScheme}`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 320, height: 780 })
    await page.emulateMedia({ colorScheme })
    await page.addInitScript(() => {
      Math.random = () => 0.6
    })
    const writes: string[] = []
    page.on('request', (request) => {
      if (
        new URL(request.url()).pathname.startsWith('/api/predictions') &&
        request.method() !== 'GET'
      ) {
        writes.push(request.url())
      }
    })
    await openSignedIn(page, { path: `${groupPath}?tab=standings` })
    const response = page.waitForResponse(
      (res) => new URL(res.url()).pathname === '/api/predictions/group',
    )
    await page.getByRole('button', { name: 'Simular', exact: true }).click()
    const data = await (await response).json()
    expect(data.open_pickers['demo-19-1']).toContain('demo-rafa')
    expect(
      data.predictions.filter((p: { match_id: string }) => p.match_id === 'demo-19-1'),
    ).toEqual([])
    expect(
      data.predictions.filter((p: { match_id: string }) => p.match_id === 'demo-19-2'),
    ).toEqual([expect.objectContaining({ user_id: data.self_user_id, locked: 0 })])
    const panel = page.getByRole('region', { name: panelLabel })
    const game = panel.getByRole('listitem', { name: 'Botafogo × Fluminense' })
    const hiddenGame = panel.getByRole('listitem', { name: 'Flamengo × Palmeiras' })
    const galera = panel.getByRole('button', { name: 'Galera', exact: true })
    const sortear = panel.getByRole('button', { name: 'Sortear', exact: true })
    const feedback = panel.getByRole('paragraph')
    for (const button of [galera, sortear]) {
      const bounds = (await button.boundingBox())!
      expect(bounds.width).toBeGreaterThanOrEqual(44)
      expect(bounds.height).toBeGreaterThanOrEqual(44)
    }

    await panel.getByRole('button', { name: 'Limpar', exact: true }).click()
    await expect(game.getByText('–', { exact: true })).toHaveCount(2)
    const live = panel.getByRole('listitem', { name: 'Sport × Juventude' })
    await live.getByRole('button', { name: 'Mais um gol do Juventude' }).click()
    await expect(live.getByText('ajustado')).toBeVisible()
    await galera.click()
    await expect(live.getByText('ajustado')).toHaveCount(0)
    await expect(feedback).toHaveText(
      '1 jogo com o placar mais palpitado do grupo. 8 jogos ainda não começaram.',
    )
    await expect(game.getByText('–', { exact: true })).toHaveCount(2)
    await expect(hiddenGame.getByText('–', { exact: true })).toHaveCount(2)
    await expect(live.getByText('Ao vivo')).toBeVisible()
    await expect(live.getByText('1x0')).toBeVisible()
    const crowd = testInfo.outputPath(`galera-320-${colorScheme}.png`)
    await panel.scrollIntoViewIfNeeded()
    await page.screenshot({ path: crowd })
    await testInfo.attach('Galera', { path: crowd, contentType: 'image/png' })

    await sortear.click()
    await expect(feedback).toHaveText('9 jogos com placar sorteado pela média de gols.')
    await expect(game.getByText('–', { exact: true })).toHaveCount(0)
    const random = testInfo.outputPath(`sortear-320-${colorScheme}.png`)
    await page.screenshot({ path: random })
    await testInfo.attach('Sortear', { path: random, contentType: 'image/png' })

    await panel.getByRole('button', { name: 'Próxima rodada' }).click()
    await expect(feedback).toBeEmpty()
    await galera.click()
    await expect(feedback).toHaveText(
      'Nenhum jogo preenchido pela Galera. 10 jogos ainda não começaram.',
    )
    expect(writes).toEqual([])
  })
}

type DraftMotion = {
  flashes: string[]
  tokenTiming: boolean[]
  keyframes: string[]
  firstFrameOpacity: number[]
  inPane: boolean[]
  scrollTopAtFlash: number[]
  behavior: string
}

const DRAFT_MOTION_SPY = () => {
  const animate = Element.prototype.animate
  const scrollTo = Element.prototype.scrollTo as (options?: ScrollToOptions) => void
  const log: DraftMotion = {
    flashes: [],
    tokenTiming: [],
    keyframes: [],
    firstFrameOpacity: [],
    inPane: [],
    scrollTopAtFlash: [],
    behavior: '',
  }
  Object.assign(window, { draftMotion: log })
  new MutationObserver((records) => {
    for (const { target } of records) {
      if (target instanceof HTMLElement && target.hasAttribute('data-draft-moved')) {
        log.firstFrameOpacity.push(Number.parseFloat(getComputedStyle(target).opacity))
      }
    }
  }).observe(document, {
    attributes: true,
    attributeFilter: ['data-draft-moved'],
    subtree: true,
  })
  Element.prototype.animate = function (keyframes, options) {
    if (this.hasAttribute('data-draft-moved')) {
      log.flashes.push(this.getAttribute('data-draft-row')!)
      const tokens = getComputedStyle(this)
      log.tokenTiming.push(
        typeof options === 'object' &&
          options.duration === Number.parseFloat(tokens.getPropertyValue('--duration-collapse')) &&
          options.easing === tokens.getPropertyValue('--ease-out').trim(),
      )
      log.keyframes.push((keyframes as Keyframe[]).map((frame) => String(frame.opacity)).join('>'))
      const pane = this.closest('[aria-label="Tabela simulada"]')!.getBoundingClientRect()
      const bounds = this.getBoundingClientRect()
      log.inPane.push(bounds.top >= pane.top - 1 && bounds.bottom <= pane.bottom + 1)
      log.scrollTopAtFlash.push(this.closest('[aria-label="Tabela simulada"]')!.scrollTop)
    }
    return animate.call(this, keyframes, options)
  }
  Element.prototype.scrollTo = function (options?: ScrollToOptions | number) {
    if (this.getAttribute('aria-label') === 'Tabela simulada' && typeof options === 'object') {
      log.behavior = options.behavior ?? ''
    }
    ;(scrollTo as (this: Element, options?: ScrollToOptions | number) => void).call(this, options)
  }
}

test.describe('resumo dos movimentos no Simular', () => {
  test.use({ hasTouch: true, isMobile: true })

  for (const [width, height] of [
    [320, 780],
    [360, 640],
    [844, 390],
  ]) {
    test(`primeiro stepper aparece inteiro a ${width}×${height} com e sem resumo`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height })
      await openSignedIn(page, { path: `${groupPath}?tab=standings` })
      await page.getByRole('button', { name: 'Simular', exact: true }).tap()

      const panel = page.getByRole('region', { name: panelLabel })
      const body = panel.getByRole('region', { name: 'Rodada 19' })
      const stepper = body.getByRole('button', { name: /Mais um gol/ }).first()
      const summary = panel.getByRole('group', { name: 'Mudanças na tabela' })
      await panel.scrollIntoViewIfNeeded()

      const expectStepperVisible = async () => {
        const [clip, button] = await Promise.all([body.boundingBox(), stepper.boundingBox()])
        expect(clip).not.toBeNull()
        expect(button).not.toBeNull()
        const visibleHeight =
          Math.min(clip!.y + clip!.height, button!.y + button!.height, height) -
          Math.max(clip!.y, button!.y, 0)
        expect(visibleHeight).toBeGreaterThanOrEqual(button!.height - 1)
        await expect(stepper).toBeInViewport({ ratio: 0.98 })
        expect(await body.evaluate((node) => node.scrollTop)).toBe(0)
      }

      await expect(summary).toBeEmpty()
      await expectStepperVisible()
      const before = (await stepper.boundingBox())!
      await panel.getByRole('button', { name: 'Limpar', exact: true }).tap()
      const summaryWide =
        await summary.evaluate(
        (node) =>
          node.getBoundingClientRect().width >=
          28 * parseFloat(getComputedStyle(document.documentElement).fontSize),
      )
      await expect(summary.getByRole('button')).toHaveCount(summaryWide ? 3 : 1)
      await expectStepperVisible()
      expect(await stepper.boundingBox()).toEqual(before)
    })
  }

  for (const { width, colorScheme, reducedMotion } of [
    { width: 320, colorScheme: 'light', reducedMotion: 'no-preference' },
    { width: 320, colorScheme: 'dark', reducedMotion: 'reduce' },
    { width: 390, colorScheme: 'dark', reducedMotion: 'no-preference' },
  ] as const) {
    test(`toque no resumo leva ao time a ${width} px no tema ${colorScheme} (${reducedMotion})`, async ({
      page,
    }, testInfo) => {
      await page.setViewportSize({ width, height: 780 })
      await page.emulateMedia({ colorScheme, reducedMotion })
      await page.addInitScript(DRAFT_MOTION_SPY)
      const motion = () => page.evaluate(() => Reflect.get(window, 'draftMotion') as DraftMotion)
      await openSignedIn(page, { path: `${groupPath}?tab=standings` })
      await page.getByRole('button', { name: 'Simular', exact: true }).tap()
      const panel = page.getByRole('region', { name: panelLabel })
      const tablePane = page.getByRole('region', { name: 'Tabela simulada' })
      const table = tablePane.getByRole('table')
      const movedRows = table.locator('tbody tr[data-draft-moved]')
      const summary = panel.getByRole('group', { name: 'Mudanças na tabela' })
      const actionMessage = panel.getByRole('paragraph')
      const announcement = panel.getByRole('status')
      await expect(page.getByRole('status')).toHaveCount(1)
      await expect(announcement.getByRole('button')).toHaveCount(0)

      const firstStepper = panel.getByRole('button', { name: /Mais um gol/ }).first()
      const stepperTop = async () =>
        (await firstStepper.boundingBox())!.y - (await panel.boundingBox())!.y
      const before = await stepperTop()
      await panel.getByRole('button', { name: 'Limpar', exact: true }).tap()
      await expect(summary.getByRole('button')).toHaveCount(1)
      const changed = await movedRows.evaluateAll((rows) =>
        rows.map((row) => row.getAttribute('data-draft-row')),
      )
      expect(changed.length).toBeGreaterThan(3)
      const remaining = changed.length - 3
      await expect(summary.getByText(`+${changed.length - 1}`, { exact: true })).toBeVisible()
      await expect(summary.getByText(`+${remaining}`, { exact: true })).toBeHidden()
      await expect(announcement).toContainText(
        remaining === 1 ? 'mais 1 time' : `mais ${remaining} times`,
      )

      const locations = await summary.getByRole('button').evaluateAll((buttons) => {
        return buttons.map((button) => ({
          top: button.getBoundingClientRect().top,
          height: button.getBoundingClientRect().height,
          overflow: button.scrollWidth - button.clientWidth,
        }))
      })
      expect(new Set(locations.map(({ top }) => top)).size).toBe(1)
      for (const { height, overflow } of locations) {
        expect(height).toBeGreaterThanOrEqual(44)
        expect(overflow).toBe(0)
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
      expect(
        (await table.locator('tbody td:nth-child(3)').first().boundingBox())!.width,
      ).toBeGreaterThanOrEqual(96)
      expect(await stepperTop()).toBe(before)
      if (reducedMotion === 'reduce') {
        expect((await motion()).flashes).toEqual([])
      } else {
        await expect
          .poll(async () => (await motion()).flashes.toSorted())
          .toEqual(changed.toSorted())
        expect((await motion()).tokenTiming).toEqual(changed.map(() => true))
        expect((await motion()).keyframes.every((frames) => frames === '0.6>1')).toBe(true)
        expect((await motion()).firstFrameOpacity.every((opacity) => opacity < 0.9)).toBe(true)
      }

      const jump = summary.getByRole('button').last()
      const team = await jump.locator('span').first().innerText()
      const row = movedRows.filter({ has: page.getByRole('cell', { name: team, exact: true }) })
      await expect(row).toHaveCount(1)
      const tableScroll = () => tablePane.evaluate((node) => node.scrollTop)
      const startingScroll = await tableScroll()
      const pageScroll = () => page.evaluate(() => window.scrollY)
      const startingPageScroll = await pageScroll()
      const flashesBeforeJump = (await motion()).flashes.length
      await jump.tap()
      await expect.poll(tableScroll).toBeGreaterThan(startingScroll)
      await expect
        .poll(async () => {
          const paneBounds = (await tablePane.boundingBox())!
          const rowBounds = (await row.boundingBox())!
          return (
            rowBounds.y >= Math.max(paneBounds.y, 0) &&
            rowBounds.y + rowBounds.height <= Math.min(paneBounds.y + paneBounds.height, 780) + 1
          )
        })
        .toBe(true)
      expect(await pageScroll()).toBe(startingPageScroll)
      expect((await motion()).behavior).toBe(reducedMotion === 'reduce' ? 'instant' : 'smooth')
      if (reducedMotion === 'reduce') {
        expect((await motion()).flashes).toEqual([])
      } else {
        const destination = await row.getAttribute('data-draft-row')
        await expect
          .poll(async () => (await motion()).flashes.slice(flashesBeforeJump))
          .toEqual([destination])
      }
      if (width === 320) {
        const capture = testInfo.outputPath(`resumo-320-${colorScheme}.png`)
        await page.screenshot({ path: capture, animations: 'disabled' })
        await testInfo.attach('Resumo e linha do time', { path: capture, contentType: 'image/png' })
      }

      const priorFlashes = (await motion()).flashes
      await panel.getByRole('button', { name: 'Ver tabela' }).tap()
      await panel.getByRole('button', { name: 'Editar placares' }).tap()
      await panel.getByRole('button', { name: 'Próxima rodada' }).tap()
      await expect(summary.getByRole('button')).toHaveCount(1)
      await expect(announcement).toBeEmpty()
      expect((await motion()).flashes).toEqual(priorFlashes)
      const beforeFeedback = await stepperTop()
      await panel.getByRole('button', { name: 'Galera', exact: true }).tap()
      await expect(actionMessage).toContainText('Nenhum jogo preenchido')
      expect(await stepperTop()).toBe(beforeFeedback)
      await expect(summary.getByText('Nenhum time mudou de posição')).toBeVisible()
      await expect(announcement).toHaveText(/Nenhum jogo preenchido.*Nenhum time mudou de posição/)
      await expect(movedRows).toHaveCount(0)
      await panel.getByRole('button', { name: 'Rodada anterior' }).tap()
      await expect(actionMessage).toBeEmpty()

      await page.getByRole('button', { name: 'Atual', exact: true }).tap()
      await page.getByRole('button', { name: 'Simular', exact: true }).tap()
      await expect(movedRows).toHaveCount(0)
      expect((await motion()).flashes).toEqual(priorFlashes)
    })
  }
  test('resumo largo só esmaece a borda quando os destaques transbordam e até o fim da rolagem', async ({
  page,
}) => {
  await page.setViewportSize({ width: 600, height: 900 })
  await openSignedIn(page, { path: `${groupPath}?tab=standings` })
  await page.getByRole('button', { name: 'Simular', exact: true }).tap()
  const panel = page.getByRole('region', { name: panelLabel })
  await panel.getByRole('button', { name: 'Limpar', exact: true }).tap()
  const summary = panel.getByRole('group', { name: 'Mudanças na tabela' })
  await expect(summary.getByRole('button')).toHaveCount(3)
  const moves = summary.getByRole('button').first().locator('xpath=..')
  const mask = () => moves.evaluate((element) => getComputedStyle(element).maskImage)

  expect(await moves.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true)
  await expect.poll(mask).toBe('none')

  await moves.evaluate((element) => {
    element.style.maxInlineSize = '8rem'
  })
  expect(await moves.evaluate((element) => element.scrollWidth > element.clientWidth)).toBe(true)
  await expect.poll(mask).toContain('linear-gradient')

  await moves.evaluate((element) => {
    element.scrollLeft = element.scrollWidth
  })
  await expect.poll(mask).toBe('none')
})

test('rajada de toques a menos de 400 ms muda posições sem novo fade; presets e isolado sinalizam', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 780 })
    await page.addInitScript(() => {
      Math.random = () => 0.6
    })
    await page.addInitScript(DRAFT_MOTION_SPY)
    await page.clock.install()
    const motion = () => page.evaluate(() => Reflect.get(window, 'draftMotion') as DraftMotion)
    await openSignedIn(page, { path: `${groupPath}?tab=standings` })
    await page.getByRole('button', { name: 'Simular', exact: true }).tap()
    const panel = page.getByRole('region', { name: panelLabel })
    await expect(panel).toBeVisible()
    await page.clock.pauseAt(Date.now() + 60_000)
    const movedRows = page
      .getByRole('region', { name: 'Tabela simulada' })
      .locator('[data-draft-moved]')
    const flashes = async () => (await motion()).flashes.length

    const firstFrames = async (from: number) => (await motion()).firstFrameOpacity.slice(from)
    let sampled = (await motion()).firstFrameOpacity.length
    await panel.getByRole('button', { name: 'Limpar', exact: true }).tap()
    await expect(movedRows.first()).toBeAttached()
    expect(await flashes()).toBeGreaterThan(3)
    const cleared = await firstFrames(sampled)
    expect(cleared.length).toBeGreaterThan(3)
    expect(cleared.every((opacity) => opacity < 0.9)).toBe(true)

    const plus = panel.getByRole('button', { name: /Mais um gol/ }).first()
    await page.clock.runFor(500)
    let count = await flashes()
    await plus.tap()
    await expect(movedRows.first()).toBeAttached()
    expect(await flashes()).toBeGreaterThan(count)

    for (const [index, gap] of [100, 100, 399].entries()) {
      await page.clock.runFor(gap)
      count = await flashes()
      await panel
        .getByRole('button', { name: /Mais um gol/ })
        .nth(index + 1)
        .tap()
      await expect(movedRows.first()).toBeAttached()
      expect(await flashes(), `toque após ${gap} ms`).toBe(count)
    }

    await page.clock.runFor(401)
    count = await flashes()
    sampled = (await motion()).firstFrameOpacity.length
    await plus.tap()
    await expect(movedRows.first()).toBeAttached()
    expect(await flashes()).toBeGreaterThan(count)
    const isolated = await firstFrames(sampled)
    expect(isolated.length).toBeGreaterThan(0)
    expect(isolated.every((opacity) => opacity < 0.9)).toBe(true)

    for (const preset of ['Sortear', 'Galera', 'Limpar'] as const) {
      await page.clock.runFor(10)
      count = await flashes()
      await panel.getByRole('button', { name: preset, exact: true }).tap()
      await expect.poll(flashes, { message: preset }).toBeGreaterThan(count)
    }
    const timing = await motion()
    expect(timing.tokenTiming.every(Boolean)).toBe(true)
    expect(timing.keyframes.every((frames) => frames === '0.6>1')).toBe(true)
  })

  test('Enter no stepper e no resumo não gera fade e rola sem animação', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 780 })
    await page.addInitScript(DRAFT_MOTION_SPY)
    const motion = () => page.evaluate(() => Reflect.get(window, 'draftMotion') as DraftMotion)
    await openSignedIn(page, { path: `${groupPath}?tab=standings` })
    await page.getByRole('button', { name: 'Simular', exact: true }).click()
    const panel = page.getByRole('region', { name: panelLabel })
    await panel.getByRole('button', { name: 'Limpar', exact: true }).click()
    await expect.poll(async () => (await motion()).flashes.length).toBeGreaterThan(0)
    const afterClear = (await motion()).flashes.length
    await page.waitForTimeout(500)

    const plus = panel.getByRole('button', { name: /Mais um gol/ }).first()
    await plus.focus()
    for (let i = 0; i < 3; i++) await page.keyboard.press('Enter')
    await expect(
      page.getByRole('region', { name: 'Tabela simulada' }).locator('[data-draft-moved]').first(),
    ).toBeAttached()
    await page.waitForTimeout(300)
    expect((await motion()).flashes.length).toBe(afterClear)

    const chip = panel.getByRole('group', { name: 'Mudanças na tabela' }).getByRole('button').last()
    await chip.focus()
    await page.keyboard.press('Enter')
    await expect.poll(async () => (await motion()).behavior).toBe('instant')
    await page.waitForTimeout(300)
    expect((await motion()).flashes.length).toBe(afterClear)
  })

  test('sem scrollend, a marca chega só depois da rolagem terminar', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 780 })
    await page.addInitScript(() => {
      for (const target of [window, Window.prototype, HTMLElement.prototype, Element.prototype]) {
        Reflect.deleteProperty(target, 'onscrollend')
      }
    })
    await page.addInitScript(DRAFT_MOTION_SPY)
    const motion = () => page.evaluate(() => Reflect.get(window, 'draftMotion') as DraftMotion)
    await openSignedIn(page, { path: `${groupPath}?tab=standings` })
    await page.getByRole('button', { name: 'Simular', exact: true }).click()
    expect(await page.evaluate(() => 'onscrollend' in document.body)).toBe(false)
    const panel = page.getByRole('region', { name: panelLabel })
    const tablePane = page.getByRole('region', { name: 'Tabela simulada' })
    await panel.getByRole('button', { name: 'Limpar', exact: true }).click()
    await expect.poll(async () => (await motion()).flashes.length).toBeGreaterThan(0)
    const before = (await motion()).flashes.length
    const chip = panel.getByRole('group', { name: 'Mudanças na tabela' }).getByRole('button').last()
    const team = await chip.locator('span').first().innerText()
    const row = tablePane.getByRole('row').filter({
      has: page.getByRole('cell', { name: team, exact: true }),
    })
    await tablePane.evaluate((node) => node.scrollTo({ top: 0, behavior: 'instant' }))
    const visibleBefore = await row.evaluate((node) => {
      const pane = node.closest('[aria-label="Tabela simulada"]')!.getBoundingClientRect()
      const bounds = node.getBoundingClientRect()
      return bounds.top >= pane.top && bounds.bottom <= pane.bottom
    })
    expect(visibleBefore).toBe(false)
    await chip.click()
    await expect.poll(async () => (await motion()).flashes.length).toBe(before + 1)
    expect((await motion()).inPane.at(-1)).toBe(true)
    await expect
      .poll(async () => {
        const top = await tablePane.evaluate((node) => node.scrollTop)
        await page.waitForTimeout(120)
        return (await tablePane.evaluate((node) => node.scrollTop)) === top ? top : Number.NaN
      })
      .toBeGreaterThan(0)
    const finalTop = await tablePane.evaluate((node) => node.scrollTop)
    const atFlash = (await motion()).scrollTopAtFlash.at(-1)!
    expect(Math.abs(atFlash - finalTop)).toBeLessThanOrEqual(1)
  })

  test('toque no resumo já com a linha no centro marca a chegada sem rolar', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 780 })
    await page.addInitScript(DRAFT_MOTION_SPY)
    const motion = () => page.evaluate(() => Reflect.get(window, 'draftMotion') as DraftMotion)
    await openSignedIn(page, { path: `${groupPath}?tab=standings` })
    await page.getByRole('button', { name: 'Simular', exact: true }).tap()
    const panel = page.getByRole('region', { name: panelLabel })
    const tablePane = page.getByRole('region', { name: 'Tabela simulada' })
    await panel.getByRole('button', { name: 'Limpar', exact: true }).tap()
    const jump = panel
      .getByRole('group', { name: 'Mudanças na tabela' })
      .getByRole('button')
      .first()
    await expect(jump).toBeVisible()
    await jump.tap()
    const scrollTop = () => tablePane.evaluate((node) => node.scrollTop)
    await expect.poll(async () => (await motion()).flashes.length).toBeGreaterThan(0)
    await page.waitForTimeout(800)
    const settled = await scrollTop()
    const marks = (await motion()).flashes.length
    await jump.tap()
    await expect.poll(async () => (await motion()).flashes.length).toBe(marks + 1)
    expect(await scrollTop()).toBe(settled)
  })
})

async function copySimulation(page: Page): Promise<string> {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.getByRole('button', { name: 'Compartilhar', exact: true }).click()
  await page.getByRole('button', { name: 'Copiar link', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Link copiado', exact: true })).toBeVisible()
  return page.evaluate(() => navigator.clipboard.readText())
}

for (const width of [360, 1440]) {
  test(`compartilhar não move o simulador depois de aberto a ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: width > 1000 ? 900 : 780 })
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
    await openSignedIn(page, { path: `${groupPath}?tab=standings` })
    await page.getByRole('button', { name: 'Simular', exact: true }).click()
    const box = page.getByRole('region', { name: 'Tabela simulada' })
    const top = async () => (await box.boundingBox())!.y
    const toggle = page.getByRole('button', { name: 'Compartilhar', exact: true })
    const copy = page.getByRole('button', { name: /^(Copiar link|Link copiado)$/ })
    const png = page.getByRole('button', { name: /^(Compartilhar PNG|Gerando imagem\.\.\.)$/ })

    await toggle.click()
    await expect(copy).toBeVisible()
    await page.waitForTimeout(450)
    const opened = await top()
    const widths = async () => [(await copy.boundingBox())!.width, (await png.boundingBox())!.width]
    const idle = await widths()

    await copy.click()
    await expect(copy).toHaveText('Link copiado')
    expect(Math.abs((await widths())[0] - idle[0])).toBeLessThan(0.5)
    expect(await top()).toBe(opened)
    await page.waitForTimeout(2200)
    await expect(copy).toHaveText('Copiar link')
    expect(await top()).toBe(opened)

    await page.evaluate(() => {
      const original = HTMLCanvasElement.prototype.toBlob
      HTMLCanvasElement.prototype.toBlob = function (callback, type, quality) {
        return original.call(this, (...args) => setTimeout(() => callback(...args), 500), type, quality)
      }
    })
    await png.click()
    expect(Math.abs((await widths())[1] - idle[1])).toBeLessThan(0.5)
    await expect(png).toHaveText('Gerando imagem...')
    expect(await top()).toBe(opened)
    await expect(page.getByText('Imagem baixada.')).toBeVisible()
    expect(await top()).toBe(opened)

    await page.evaluate(() => {
      navigator.clipboard.writeText = () =>
        new Promise((_, reject) => setTimeout(() => reject(new Error('negado')), 850))
    })
    await copy.click()
    await page.waitForTimeout(400)
    expect(await top()).toBe(opened)
    await expect(page.getByRole('textbox', { name: 'Link da simulação' })).toBeVisible()
    await page.waitForTimeout(850)
    expect(await top()).toBe(opened)
  })
}

test('link abre a mesma tabela num contexto limpo, inclusive fora do grupo', async ({
  page,
  browser,
}) => {
  await openSignedIn(page, { path: `${groupPath}?tab=standings` })
  await page.getByRole('button', { name: 'Simular', exact: true }).click()
  const panel = page.getByRole('region', { name: panelLabel })
  await panel.getByRole('button', { name: 'Sortear', exact: true }).click()
  await panel.getByRole('button', { name: 'Próxima rodada', exact: true }).click()
  await panel.getByRole('button', { name: 'Mais um gol do Botafogo' }).click()
  const rows = page.getByRole('region', { name: 'Tabela simulada' }).getByRole('row')
  const expected = await rows.allTextContents()
  const url = await copySimulation(page)

  const fresh = await browser.newContext()
  try {
    const reader = await fresh.newPage()
    const apiRequests: string[] = []
    reader.on('request', (request) => {
      if (new URL(request.url()).pathname.startsWith('/api/')) apiRequests.push(request.url())
    })
    await mockApi(reader)
    await reader.goto(url)
    const table = reader.getByRole('region', { name: 'Tabela simulada' })
    await expect(table.getByRole('row')).toHaveText(expected)
    await expect(reader.getByRole('region', { name: 'Rodada 20' })).toBeVisible()
    await expect(reader.getByRole('link', { name: 'Resenha da Rodada' })).toBeVisible()
    await expect(reader.getByRole('list', { name: 'Zonas da classificação' })).toBeVisible()

    await reader.route(`**/api/groups/${DEMO.ownerGroupId}`, (route) =>
      route.fulfill({ status: 404, json: { error: 'Grupo não encontrado' } }),
    )
    await reader.reload()
    await expect(table.getByRole('row')).toHaveText(expected)
    await expect(reader.getByText('Resenha da Rodada')).toHaveCount(0)
    expect(apiRequests.some((request) => /predictions|s=1\./.test(request))).toBe(false)
  } finally {
    await fresh.close()
  }

  for (const corrupted of [url.replace('s=1.', 's=99.'), url.replace('s=1.', 's=1.x')]) {
    await page.goto(corrupted)
    await expect(page.getByText(/Não deu para ler este link/)).toBeVisible()
    await expect(page.getByRole('region', { name: 'Tabela simulada' })).toBeVisible()
    await page.getByRole('button', { name: 'Mais um gol do Botafogo' }).click()
  }
})

test('link inválido oferece saída logado e deslogado', async ({ page, browser }) => {
  await openSignedIn(page, { path: '/simulacao/invalido%20com%20espaco' })
  await expect(page.getByText('Link da simulação inválido.')).toBeVisible()
  await expect(page.getByRole('link', { name: '← Meus grupos' })).toHaveAttribute('href', '/')

  const guest = await browser.newContext()
  try {
    const visitor = await guest.newPage()
    await mockApi(visitor)
    await visitor.route('**/api/auth/me', async (route) => {
      await route.fulfill({ json: { authenticated: false } })
    })
    await visitor.goto('/simulacao/invalido%20com%20espaco')
    await expect(visitor.getByRole('link', { name: 'Ir para o início' })).toHaveAttribute(
      'href',
      '/',
    )
  } finally {
    await guest.close()
  }
})

test('primeira troca de modo mantém a área da tabela com palpites atrasados', async ({ page }) => {
  await openSignedIn(page, { path: `${groupPath}?tab=standings` })
  await expect(page.getByRole('table').first()).toBeVisible()
  const tableTop = async () => Math.round((await page.getByRole('table').first().boundingBox())!.y)

  await page.route('**/api/predictions/group**', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 900))
    await route.fallback()
  })

  const before = await tableTop()
  await page.getByRole('button', { name: 'Meus palpites' }).click()
  await expect(
    page.getByRole('status').filter({ hasText: 'Carregando seus palpites' }),
  ).toBeVisible()
  await expect(page.getByRole('table').first()).toBeVisible()
  expect(Math.abs((await tableTop()) - before)).toBeLessThanOrEqual(120)
  await expect(page.getByRole('status').filter({ hasText: 'Simulação' })).toBeVisible({
    timeout: 5000,
  })
})

test('competição encerrada no link mostra tabela final sem Sortear', async ({ page }) => {
  await openSignedIn(page, { path: '/' })
  const { demoData } = await import('./support/demoData.ts')
  const matches = demoData()
    .rounds.flat()
    .map((match) => ({
      ...match,
      status: 'finished' as const,
      home_score: match.home_score ?? 1,
      away_score: match.away_score ?? 0,
    }))
  await page.route('**/api/matches**', async (route) => {
    if (!new URL(route.request().url()).pathname.endsWith('/matches')) {
      await route.fallback()
      return
    }
    await route.fulfill({ json: { matches, default_round: '20' } })
  })
  await page.goto(
    `/simulacao/brasileirao-2026#r=20&s=1.ztntfp.&g=${DEMO.ownerGroupId}&c=BSA&t=league`,
  )
  await expect(
    page.getByText('Este campeonato já terminou; não há jogos abertos para simular.'),
  ).toBeVisible()
  await expect(page.getByRole('table').first()).toBeVisible()
  await expect(page.getByRole('button', { name: 'Sortear' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Limpar' })).toHaveCount(0)
})

for (const colorScheme of ['light', 'dark'] as const) {
  test(`baixa PNG da tabela simulada no tema ${colorScheme}`, async ({ page }, testInfo) => {
    await page.emulateMedia({ colorScheme })
    await openSignedIn(page, { path: `${groupPath}?tab=standings` })
    await page.getByRole('button', { name: 'Simular', exact: true }).click()
    await page.getByRole('button', { name: 'Mais um gol do Juventude' }).click()
    await page.getByRole('button', { name: 'Compartilhar', exact: true }).click()
    const downloaded = page.waitForEvent('download')
    await page.getByRole('button', { name: 'Compartilhar PNG' }).click()
    const download = await downloaded
    expect(download.suggestedFilename()).toBe('palpitae-simulacao.png')
    const capture = testInfo.outputPath(`simulacao-${colorScheme}.png`)
    await download.saveAs(capture)
    const png = await readFile(capture)
    expect(png.subarray(1, 4).toString()).toBe('PNG')
    expect(png.readUInt32BE(16)).toBe(1080)
    expect(png.readUInt32BE(20)).toBeGreaterThan(1000)
    await testInfo.attach('PNG da simulação', { path: capture, contentType: 'image/png' })
  })
}
