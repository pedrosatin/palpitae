import { expect, test, type Locator, type Page } from '@playwright/test'
import { DEMO, openSignedIn } from './support/mockApi.ts'
import { WORST_PEOPLE, WORST_REQUESTS, WORST_TEAMS } from './support/extremeData.ts'

test.use({ viewport: { width: 320, height: 568 }, isMobile: true, hasTouch: true })

const group = `/grupos/${DEMO.ownerGroupId}`

async function expectNoSideScroll(page: Page) {
  const overflow = await page.evaluate(() => {
    const step = Math.max(window.innerHeight, 200)
    const maxY = Math.max(0, document.documentElement.scrollHeight - window.innerHeight)
    const documentIssues: string[] = []
    for (let y = 0; ; y += step) {
      const targetY = Math.min(y, maxY)
      window.scrollTo(0, targetY)
      const { scrollWidth, clientWidth } = document.documentElement
      if (scrollWidth > clientWidth) {
        documentIssues.push(`y=${targetY}: ${scrollWidth}>${clientWidth}`)
      }
      if (y >= maxY) break
    }
    window.scrollTo(0, 0)

    const containerIssues: string[] = []
    for (const element of document.querySelectorAll<HTMLElement>('main *')) {
      const style = getComputedStyle(element)
      if (style.overflowX !== 'auto' && style.overflowX !== 'scroll') continue
      if (element.scrollWidth > element.clientWidth) {
        containerIssues.push(`${element.tagName}:${element.scrollWidth}>${element.clientWidth}`)
      }
    }
    return { documentIssues, containerIssues }
  })
  expect(overflow).toEqual({ documentIssues: [], containerIssues: [] })
}

async function expectInside(container: Locator) {
  const { scrollWidth, clientWidth } = await container.evaluate((element) => ({
    scrollWidth: element.scrollWidth,
    clientWidth: element.clientWidth,
  }))
  expect(scrollWidth).toBeLessThanOrEqual(clientWidth)
}

async function expectWithin(child: Locator, parent: Locator) {
  const [inner, outer] = await Promise.all([child.boundingBox(), parent.boundingBox()])
  expect(inner && outer && inner.x + inner.width <= outer.x + outer.width).toBe(true)
}

test('pior caso a 320 px: nenhuma tela rola para o lado', async ({ page }) => {
  const [self, christopher, family] = WORST_PEOPLE.map(({ value }) => value)
  const [home, away] = WORST_TEAMS.map(({ value: [name] }) => name)

  await openSignedIn(page, { path: '/', dataset: 'worst-case' })
  await expect(page.getByRole('heading', { name: 'Seus grupos' })).toBeVisible()
  await expect(page.getByText('Encerrados')).toBeVisible()
  await expectNoSideScroll(page)

  await page.goto(`${group}?tab=predictions`)
  const card = page.getByRole('group', { name: new RegExp(`^${home} contra ${away}`) })
  await expect(card).toBeVisible()
  await expect(card.getByTitle(home)).toBeVisible()
  await expect(card.getByTitle(away)).toBeVisible()
  await expectNoSideScroll(page)

  await page.goto(`${group}?tab=leaderboard`)
  const row = page.getByTitle(`Ver palpites de ${self}`)
  await expect(row.getByText('rei da rodada', { exact: true })).toBeVisible()
  await expect(row.getByRole('cell', { name: '3.800' })).toBeInViewport()
  await expectInside(page.getByRole('table').locator('xpath=..'))
  await expectNoSideScroll(page)

  await page.goto(`${group}?tab=group-picks`)
  await expect(page.getByText('14 de 50 palpitaram')).toBeVisible()
  await expect(page.getByText('CM', { exact: true })).toHaveAttribute('title', christopher)
  await expect(page.getByText(/^👨‍👩‍👧‍👦S$/u)).toHaveAttribute('title', family)
  const you = page.getByText('(você)').first()
  await expectWithin(you, you.locator('xpath=ancestor::li[1]'))
  await expectNoSideScroll(page)

  await page.goto(`${group}?tab=members`)
  await expect(page.getByRole('heading', { name: 'Pedidos pendentes (3)' })).toBeVisible()
  await expect(page.getByText('50 membros neste grupo')).toBeVisible()
  await expect(page.getByTitle(christopher)).toBeVisible()
  const menu = page.getByRole('button', { name: /Opções do grupo, 3 pedidos pendentes/ })
  await expect(menu).toBeVisible()
  await expectNoSideScroll(page)
})

test('um de cada: textos no singular', async ({ page }) => {
  await openSignedIn(page, { path: '/', dataset: 'one' })
  await expect(page.getByRole('link', { name: /^Abrir grupo Resenha da Rodada/ })).toBeVisible()
  await expectNoSideScroll(page)

  await page.goto(`${group}?tab=group-picks`)
  await expect(page.getByText('1 de 1 palpitou')).toBeVisible()
  await expect(page.getByText(/Todo mundo palpitou/)).toBeVisible()
  await expectNoSideScroll(page)

  await page.goto(`${group}?tab=members`)
  await expect(page.getByRole('heading', { name: 'Pedidos pendentes (1)' })).toBeVisible()
  await expect(page.getByText('1 membro neste grupo')).toBeVisible()
  await expectNoSideScroll(page)
})

test('listas vazias: estados vazios sem quebra', async ({ page }) => {
  await openSignedIn(page, { path: '/', dataset: 'empty' })
  await expect(page.getByRole('heading', { name: 'Nenhum grupo ainda' })).toBeVisible()
  await expectNoSideScroll(page)

  for (const tab of ['predictions', 'group-picks']) {
    await page.goto(`${group}?tab=${tab}`)
    await expect(page.getByText('Nenhum jogo encontrado para esta competição.')).toBeVisible()
    await expectNoSideScroll(page)
  }

  await page.goto(`${group}?tab=leaderboard`)
  await expect(page.getByTitle('Ver palpites de Marina')).toBeVisible()
  await expectNoSideScroll(page)

  await page.goto(`${group}?tab=members`)
  await expect(page.getByText('1 membro neste grupo')).toBeVisible()
  await expect(page.getByRole('heading', { name: /Pedidos pendentes/ })).toHaveCount(0)
  await expectNoSideScroll(page)
})

test('abaixo de 360 px: seletor compacto, escudo com fallback, nome empilhado e pedido quebrado', async ({
  page,
}) => {
  const [home, homeShort] = WORST_TEAMS[0].value
  const [away, awayShort] = WORST_TEAMS[1].value
  const [psg] = WORST_TEAMS[4].value
  const [sheffield, sheffieldShort] = WORST_TEAMS[5].value
  const requestName = WORST_REQUESTS[0].value

  await openSignedIn(page, { path: `${group}?tab=predictions`, dataset: 'worst-case' })
  await expect(page.locator('html')).toHaveAttribute('lang', 'pt-BR')

  const prev = page.getByRole('button', { name: 'Rodada anterior' })
  const next = page.getByRole('button', { name: 'Próxima rodada' })
  await expect(prev.getByText('Anterior')).toBeHidden()
  await expect(next.getByText('Próxima')).toBeHidden()
  await expect(prev.locator('svg')).toBeVisible()
  await expect(next.locator('svg')).toBeVisible()

  const roundSelect = page.getByRole('combobox').filter({ hasText: 'Rodada 19' })
  await expect(roundSelect).toHaveCSS('min-width', '0px')
  await expect(roundSelect).toHaveCSS('flex-grow', '1')
  const labelFits = await roundSelect.evaluate((element) => {
    const select = element as HTMLSelectElement
    const style = getComputedStyle(select)
    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d')
    if (!ctx) return false
    ctx.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`
    const label = select.options[select.selectedIndex]?.text ?? ''
    const innerWidth =
      select.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)
    return ctx.measureText(label).width <= innerWidth
  })
  expect(labelFits).toBe(true)

  const firstCard = page.getByRole('group', { name: new RegExp(`^${home} contra ${away}`) })
  for (const [teamName, shortName] of [
    [home, homeShort],
    [away, awayShort],
  ] as const) {
    const nameEl = firstCard.getByTitle(teamName)
    const crestEl = firstCard.locator(`img[alt="${shortName}"]`)
    await expect(nameEl).toHaveCSS('hyphens', 'auto')
    const [crestBox, nameBox] = await Promise.all([crestEl.boundingBox(), nameEl.boundingBox()])
    expect(crestBox && nameBox && crestBox.y + crestBox.height <= nameBox.y + 1).toBe(true)
  }

  const brokenCard = page.getByRole('group', { name: new RegExp(`^${psg} contra ${sheffield}`) })
  await brokenCard.scrollIntoViewIfNeeded()
  await expect(brokenCard.locator(`img[alt="${sheffieldShort}"]`)).toHaveCount(0)
  const fallback = brokenCard.getByText(sheffieldShort, { exact: true })
  await expect(fallback).toBeVisible()
  await expect(fallback).toHaveAttribute('aria-hidden', 'true')
  const [fallbackBox, sheffieldBox] = await Promise.all([
    fallback.boundingBox(),
    brokenCard.getByTitle(sheffield).boundingBox(),
  ])
  expect(
    fallbackBox && sheffieldBox && fallbackBox.y + fallbackBox.height <= sheffieldBox.y + 1,
  ).toBe(true)

  await page.goto(`${group}?tab=members`)
  const requestItem = page
    .getByTestId('join-requests-list')
    .getByRole('listitem')
    .filter({ hasText: requestName })
  const requestNameEl = requestItem.getByTitle(requestName)
  const rejectBtn = requestItem.getByRole('button', { name: 'Recusar' })
  const approveBtn = requestItem.getByRole('button', { name: 'Aprovar' })
  await expect(requestNameEl).toBeVisible()
  const [nameBox, rejectBox, approveBox] = await Promise.all([
    requestNameEl.boundingBox(),
    rejectBtn.boundingBox(),
    approveBtn.boundingBox(),
  ])
  expect(nameBox && nameBox.width >= 150).toBe(true)
  expect(nameBox && rejectBox && rejectBox.y >= nameBox.y + nameBox.height - 1).toBe(true)
  expect(nameBox && approveBox && approveBox.y >= nameBox.y + nameBox.height - 1).toBe(true)
})

async function expectCrestFallback(scope: Locator, shortName: string) {
  const fallback = scope.locator('span[aria-hidden="true"]').getByText(shortName, { exact: true })
  await expect(fallback.first()).toBeVisible()
  await expect(scope.locator(`img[alt="${shortName}"]`)).toHaveCount(0)
  await expect
    .poll(() =>
      scope
        .locator('img')
        .evaluateAll(
          (images) =>
            images.filter((image) => {
              const img = image as HTMLImageElement
              return img.complete && img.naturalWidth === 0
            }).length,
        ),
    )
    .toBe(0)
  const box = await fallback.first().boundingBox()
  expect(box && [box.width, box.height]).toEqual([20, 20])
}

test('escudo que falha mostra a sigla na aba Grupo, na Tabela e no modal', async ({ page }) => {
  const [sheffield, sheffieldShort] = WORST_TEAMS[5].value
  const [, christopher] = WORST_PEOPLE.map(({ value }) => value)

  await openSignedIn(page, { path: `${group}?tab=group-picks`, dataset: 'worst-case' })
  const picks = page.getByRole('main')
  await picks.getByText(sheffieldShort).first().scrollIntoViewIfNeeded()
  await expectCrestFallback(picks, sheffieldShort)

  await page.goto(`${group}?tab=standings`)
  const standingsRow = page.getByRole('row').filter({ hasText: sheffield })
  await standingsRow.scrollIntoViewIfNeeded()
  await expectCrestFallback(standingsRow, sheffieldShort)

  await page.goto(`${group}?tab=leaderboard`)
  await page.getByTitle(`Ver palpites de ${christopher}`).tap()
  const dialog = page.getByRole('dialog')
  const item = dialog.getByRole('listitem').filter({ hasText: sheffieldShort }).first()
  await item.scrollIntoViewIfNeeded()
  await expectCrestFallback(item, sheffieldShort)
})

test('modal de palpites: cada par de placar numa linha, sem card e título em duas linhas', async ({
  page,
}) => {
  const [, christopher] = WORST_PEOPLE.map(({ value }) => value)
  const fullTitle = `Palpites de ${christopher}`

  await openSignedIn(page, { path: `${group}?tab=leaderboard`, dataset: 'worst-case' })
  await page.getByTitle(`Ver palpites de ${christopher}`).tap()
  const dialog = page.getByRole('dialog', { name: fullTitle })
  const item = dialog.getByRole('listitem').first()
  await expect(item.getByText('Resultado')).toBeVisible()

  for (const label of ['Palpite', 'Resultado']) {
    const pairs = dialog.getByText(label, { exact: true }).locator('..')
    const lines = await pairs.evaluateAll((elements) =>
      elements.map((element) => {
        const range = document.createRange()
        range.selectNodeContents(element)
        const boxes = [...range.getClientRects()]
        return (
          Math.max(...boxes.map(({ top }) => top)) < Math.min(...boxes.map(({ bottom }) => bottom))
        )
      }),
    )
    expect(lines.length).toBeGreaterThan(0)
    expect(lines.every(Boolean)).toBe(true)
    await expect(dialog.getByText(label, { exact: true }).first()).toHaveCSS(
      'text-transform',
      'none',
    )
  }
  await expect(item).toHaveCSS('border-top-width', '0px')
  await expect(item).toHaveCSS('box-shadow', /inset/)
  await expect(dialog.getByRole('listitem').last()).toHaveCSS('box-shadow', 'none')

  const title = dialog.getByTitle(fullTitle)
  await expect(title).toHaveCSS('-webkit-line-clamp', '2')
  const titleLines = await title.evaluate(
    (element) => element.clientHeight / parseFloat(getComputedStyle(element).lineHeight),
  )
  expect(titleLines).toBeLessThanOrEqual(2.1)
  await expectInside(item)
})

test('navegação de rodada com o mesmo visual em Palpitar, Grupo e no modal', async ({ page }) => {
  const [, christopher] = WORST_PEOPLE.map(({ value }) => value)

  async function look(scope: Page | Locator) {
    const prev = scope.getByRole('button', { name: 'Rodada anterior' })
    await expect(prev.getByText('Anterior')).toBeHidden()
    const select = scope.getByRole('combobox').filter({ hasText: 'Rodada 19' })
    const read = (element: Element) => {
      const style = getComputedStyle(element)
      return [style.borderTopColor, style.backgroundColor, style.fontSize, style.fontWeight]
    }
    const next = scope.getByRole('button', { name: 'Próxima rodada' })
    await page.mouse.move(0, 0)
    return [await next.evaluate(read), await select.evaluate(read)]
  }

  await openSignedIn(page, { path: `${group}?tab=predictions`, dataset: 'worst-case' })
  const reference = await look(page)
  expect(reference[0].slice(0, 2)).toEqual(['rgba(0, 0, 0, 0)', 'rgba(0, 0, 0, 0)'])
  expect(reference[1].slice(0, 2)).toEqual(['rgba(0, 0, 0, 0)', 'rgba(0, 0, 0, 0)'])

  await page.goto(`${group}?tab=group-picks`)
  expect(await look(page)).toEqual(reference)

  await page.goto(`${group}?tab=leaderboard`)
  await page.getByTitle(`Ver palpites de ${christopher}`).tap()
  expect(await look(page.getByRole('dialog'))).toEqual(reference)
})

test('cabeçalho do grupo a 320 px: nome em uma linha, posição e pontos antes do campeonato', async ({
  page,
}) => {
  await openSignedIn(page, { path: `${group}?tab=predictions`, dataset: 'worst-case' })
  const name = page.getByRole('banner').getByRole('heading', { level: 1 })
  await expect(name).toHaveAttribute('title', await name.innerText())
  await expect(name).toHaveCSS('white-space', 'nowrap')
  await expect(name).toHaveCSS('text-overflow', 'ellipsis')

  const summary = name.locator('xpath=following-sibling::p')
  await expect(summary).toHaveText('#1 · 3.800 pts · UEFA Europa League')
  const numbersFit = await summary.evaluate((element) => {
    const range = document.createRange()
    range.setStart(element.firstChild!, 0)
    range.setEnd(element.firstChild!, '#1 · 3.800 pts'.length)
    return range.getBoundingClientRect().right <= element.getBoundingClientRect().right
  })
  expect(numbersFit).toBe(true)
})

for (const width of [320, 360]) {
  test(`Simular com dados extremos a ${width} px: ▲12 e ▼14 sem overflow, time ≥ 96 px, cabeçalho estável e resumo exato`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 780 })
    await openSignedIn(page, { path: `${group}?tab=standings`, dataset: 'worst-case' })
    await page.getByRole('button', { name: 'Simular', exact: true }).tap()
    const tablePane = page.getByRole('region', { name: 'Tabela simulada' })
    const panel = page.getByRole('region', { name: 'Placares da rodada' })
    await expect(tablePane.getByRole('cell', { name: WORST_TEAMS[0].value[0] }).first()).toBeVisible()

    const overflow = await tablePane.locator('tbody td:first-child').evaluateAll((tds) =>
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

    await panel.getByRole('button', { name: 'Limpar', exact: true }).tap()
    const movedCount = await tablePane.locator('tbody tr[data-draft-moved]').count()
    expect(movedCount).toBeGreaterThan(3)
    const summary = panel.getByRole('group', { name: 'Mudanças na tabela' })
    const summaryWide =
      await summary.evaluate(
        (node) =>
          node.getBoundingClientRect().width >=
          28 * parseFloat(getComputedStyle(document.documentElement).fontSize),
      )
    const visibleMoves = summaryWide ? 3 : 1
    await expect(summary.getByRole('button')).toHaveCount(visibleMoves)
    await expect(
      summary.getByText(`+${movedCount - visibleMoves}`, { exact: true }),
    ).toBeVisible()

    const nextRound = panel.getByRole('button', { name: 'Próxima rodada' })
    const nextX = (await nextRound.boundingBox())!.x
    await panel.getByRole('button', { name: 'Ver tabela' }).tap()
    expect((await nextRound.boundingBox())!.x).toBe(nextX)

    const headerLines = await panel
      .locator('[class*="round"] strong, [class*="round"] small')
      .evaluateAll((nodes) =>
        nodes.map((node) => {
          const lh = parseFloat(getComputedStyle(node).lineHeight)
          return node.getBoundingClientRect().height / lh
        }),
      )
    expect(headerLines.every((lines) => lines < 1.5)).toBe(true)
    await expectNoSideScroll(page)
  })
}
