import { expect, test, type Locator, type Page } from '@playwright/test'
import { DEMO, holdPress, openSignedIn } from './support/mockApi.ts'

const predictions = `/grupos/${DEMO.ownerGroupId}?tab=predictions`
const IDENTITY = ['none', 'matrix(1, 0, 0, 1, 0, 0)']

type Look = { transform: string; scale: number; background: string; border: string; color: string }

function look(locator: Locator) {
  return locator.evaluate((element): Look => {
    const style = getComputedStyle(element)
    return {
      transform: style.transform,
      scale: Math.round(new DOMMatrix(style.transform).a * 1000) / 1000,
      background: style.backgroundColor,
      border: style.borderTopColor,
      color: style.color,
    }
  })
}

function colors({ background, border, color }: Look) {
  return { background, border, color }
}

async function press(page: Page, target: Locator, during: () => Promise<void>) {
  await target.evaluate((element) => element.setAttribute('data-press', ''))
  const held = holdPress(page, '[data-press]', 700)
  try {
    await during()
  } finally {
    await held
    await target.evaluate((element) => element.removeAttribute('data-press'))
  }
}

async function expectScalePress(page: Page, target: Locator, scale: number, observed = target) {
  const rest = await look(observed)
  expect(IDENTITY).toContain(rest.transform)
  await press(page, target, async () => {
    await expect.poll(async () => (await look(observed)).scale).toBe(scale)
  })
  await expect
    .poll(async () => (await look(observed)).transform)
    .toMatch(/^none$|^matrix\(1, 0, 0, 1, 0, 0\)$/)
}

async function expectColorPress(page: Page, target: Locator) {
  const rest = colors(await look(target))
  await press(page, target, async () => {
    await expect.poll(async () => colors(await look(target))).not.toEqual(rest)
    expect(IDENTITY).toContain((await look(target)).transform)
  })
  await expect.poll(async () => colors(await look(target))).toEqual(rest)
}

function matchCard(page: Page, home: string) {
  return page.getByRole('group', { name: new RegExp(`^${home} contra`) })
}

function groupCardLink(page: Page) {
  return page.getByRole('link', { name: /^Abrir grupo Resenha da Rodada/ })
}

test.describe('com toque', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })

  test('o "+" volta ao fundo neutro depois do toque', async ({ page }) => {
    await openSignedIn(page, { path: predictions })
    const plus = matchCard(page, 'Flamengo').getByRole('button', {
      name: 'Aumentar placar Flamengo',
    })
    await expect(plus).toBeVisible()
    const neutral = (await look(plus)).background
    await plus.tap()
    await plus.tap()
    await expect(
      matchCard(page, 'Flamengo').getByRole('spinbutton', { name: 'Placar Flamengo' }),
    ).toHaveValue('2')
    await page.waitForTimeout(300)
    await expect.poll(async () => (await look(plus)).background).toBe(neutral)
  })

  test('botões do fluxo de palpite encolhem na pressão e voltam ao soltar', async ({ page }) => {
    await openSignedIn(page, { path: predictions })
    const card = matchCard(page, 'Flamengo')
    await card.getByRole('button', { name: 'Aumentar placar Flamengo' }).tap()
    await card.getByRole('button', { name: 'Aumentar placar Palmeiras' }).tap()

    const scaled = [
      page.getByRole('button', { name: 'Convidar' }),
      page.getByRole('button', { name: 'Salvar 1 palpite' }),
      page.getByRole('button', { name: 'Rodada anterior' }),
      page.getByRole('button', { name: 'Próxima rodada' }),
      page.getByRole('button', { name: /^Opções do grupo/ }),
    ]
    for (const target of scaled) {
      await expect(target).toBeEnabled()
      await expectScalePress(page, target, 0.97)
    }

    const knockout = matchCard(page, 'Mirassol')
    await knockout.getByRole('button', { name: 'Aumentar placar Mirassol' }).tap()
    await knockout.getByRole('button', { name: 'Aumentar placar Bragantino' }).tap()
    const penalties = knockout.getByRole('radiogroup', { name: 'Quem vence nos pênaltis?' })
    await expect(penalties).toBeVisible()
    await expectScalePress(page, penalties.getByRole('radio').first(), 0.97)
  })

  test('Casa, Empate e Fora do grupo só vencedor encolhem na pressão', async ({ page }) => {
    await openSignedIn(page, { path: `/grupos/${DEMO.memberGroupId}?tab=predictions` })
    const outcomes = page.getByRole('radiogroup', { name: 'Resultado' }).first()
    for (const name of ['Casa', 'Empate', 'Fora']) {
      await expectScalePress(page, outcomes.getByRole('radio', { name }), 0.97)
    }
  })

  test('stepper e linha do ranking pressionam só com cor', async ({ page }) => {
    await openSignedIn(page, { path: predictions })
    const card = matchCard(page, 'Flamengo')
    await card.getByRole('button', { name: 'Aumentar placar Flamengo' }).tap()
    await expectColorPress(page, card.getByRole('button', { name: 'Aumentar placar Flamengo' }))
    await expectColorPress(page, card.getByRole('button', { name: 'Diminuir placar Flamengo' }))

    await page.goto(`/grupos/${DEMO.ownerGroupId}?tab=leaderboard`)
    await expectColorPress(page, page.getByTitle('Ver palpites de Rafa'))
  })

  test('linha do grupo pressiona só com cor', async ({ page }) => {
    await openSignedIn(page, { path: '/' })
    const link = groupCardLink(page)
    await expect(link).toBeVisible()
    await expectColorPress(page, link)
  })

  test('abas do grupo pressionam só com cor', async ({ page }) => {
    await openSignedIn(page, { path: predictions })
    const tabs = page.getByRole('navigation', { name: 'Abas do grupo' }).getByRole('link')
    await expect(tabs).toHaveCount(4)
    for (const tab of await tabs.all()) await expectColorPress(page, tab)
  })

  test('logo do grupo, InfoHint e "Como pontua" encolhem na pressão', async ({ page }) => {
    await openSignedIn(page, { path: predictions })
    await expectScalePress(
      page,
      page.getByRole('link', { name: 'Palpitaê: voltar aos grupos' }),
      0.97,
    )
    const hint = matchCard(page, 'Mirassol').getByRole('button', { name: 'fase eliminatória' })
    for (const trigger of await hint.all()) await expectScalePress(page, trigger, 0.97)

    await page.goto(`/grupos/${DEMO.ownerGroupId}?tab=leaderboard`)
    await expectScalePress(page, page.getByRole('button', { name: 'Como pontua' }), 0.97)
  })

  test('WhatsApp e lista de quem palpitou encolhem na pressão', async ({ page }) => {
    await openSignedIn(page, { path: `/grupos/${DEMO.ownerGroupId}?tab=group-picks` })
    await expectScalePress(
      page,
      page.getByRole('button', { name: 'Lembrar no WhatsApp' }).first(),
      0.97,
    )
    await expectScalePress(
      page,
      page.getByRole('button', { name: /^\d+ de \d+ palpit/ }).first(),
      0.97,
    )

    await page.getByRole('button', { name: 'Convidar' }).tap()
    const dialog = page.getByRole('dialog')
    await expect(dialog).not.toHaveAttribute('data-starting-style')
    await expectScalePress(
      page,
      dialog.getByRole('button', { name: 'Compartilhar no X' }).first(),
      0.97,
    )
  })

  test('predefinições e visibilidade do Criar grupo encolhem na pressão', async ({ page }) => {
    await openSignedIn(page, { path: '/' })
    await page.getByRole('button', { name: 'Criar grupo' }).first().tap()
    const dialog = page.getByRole('dialog', { name: 'Criar grupo' })
    await expect(dialog).not.toHaveAttribute('data-starting-style')
    await expectScalePress(page, dialog.locator('[class*="presetBtn"]').last(), 0.97)
    await expectScalePress(page, dialog.locator('[class*="visibilityOption_"]').last(), 0.97)
  })

  test('linhas de Configurações pressionam só com cor', async ({ page }) => {
    await openSignedIn(page, { path: '/configuracoes' })
    const reminders = page.locator('label', { hasText: 'Lembretes de palpite' })
    await expect(reminders.getByRole('checkbox')).toBeEnabled()
    await expectColorPress(page, reminders)
    await expectColorPress(page, page.locator('label', { hasText: 'Sistema' }))
  })

  test('botão desabilitado não pressiona', async ({ page }) => {
    await openSignedIn(page, { path: predictions })
    const save = page.getByRole('button', { name: 'Nenhum palpite novo' })
    await expect(save).toBeDisabled()
    const rest = await look(save)
    await press(page, save, async () => {
      await page.waitForTimeout(300)
      expect(await look(save)).toEqual(rest)
    })
  })

  test('com movimento reduzido, a pressão troca só a cor', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await openSignedIn(page, { path: predictions })
    const card = matchCard(page, 'Flamengo')
    await card.getByRole('button', { name: 'Aumentar placar Flamengo' }).tap()
    await card.getByRole('button', { name: 'Aumentar placar Palmeiras' }).tap()
    await expectColorPress(page, page.getByRole('button', { name: 'Salvar 1 palpite' }))
    await expectColorPress(page, page.getByRole('button', { name: /^Opções do grupo/ }))

    await expectColorPress(page, page.getByRole('link', { name: 'Palpitaê: voltar aos grupos' }))
    const hint = matchCard(page, 'Mirassol').getByRole('button', { name: 'fase eliminatória' })
    for (const trigger of await hint.all()) await expectColorPress(page, trigger)

    await page.goto(`/grupos/${DEMO.ownerGroupId}?tab=leaderboard`)
    await expectColorPress(page, page.getByRole('button', { name: 'Como pontua' }))

    await page.goto('/')
    await expectColorPress(page, groupCardLink(page))
  })
})

test.describe('com mouse', () => {
  test.use({ viewport: { width: 1280, height: 800 } })

  async function expectHoverChanges(page: Page, target: Locator, observed = target) {
    await page.mouse.move(0, 0)
    const rest = colors(await look(observed))
    await target.hover()
    await expect.poll(async () => colors(await look(observed))).not.toEqual(rest)
  }

  test('o hover do card do grupo, do Button e do menu do usuário continua', async ({ page }) => {
    await openSignedIn(page, { path: '/' })
    const link = groupCardLink(page)
    await expect(link).toBeVisible()
    await expectHoverChanges(page, link)
    await expectHoverChanges(page, page.getByRole('button', { name: 'Criar grupo' }))

    await page.getByRole('button', { name: /^Menu de / }).click()
    const item = page.getByRole('menuitem', { name: 'Sair' })
    await expect(item).toBeVisible()
    await expectHoverChanges(page, item)
  })
})

test.describe('com teclado', () => {
  async function tabTo(page: Page, target: Locator) {
    await target.focus()
    await page.keyboard.press('Shift+Tab')
    await page.keyboard.press('Tab')
    await expect(target).toBeFocused()
  }

  async function expectFocusRing(page: Page, target: Locator) {
    await page.mouse.move(0, 0)
    const rest = await target.evaluate((element) => {
      const style = getComputedStyle(element)
      return [style.backgroundColor, style.color, style.textDecorationLine].join(' ')
    })
    await tabTo(page, target)
    await expect
      .poll(() =>
        target.evaluate((element) => {
          const style = getComputedStyle(element)
          return [style.backgroundColor, style.color, style.textDecorationLine].join(' ')
        }),
      )
      .not.toBe(rest)
    expect(await target.evaluate((element) => element.matches(':focus-visible'))).toBe(true)
  }

  test('o foco visível continua onde o hover vinha junto', async ({ page }) => {
    await openSignedIn(page, { path: predictions })
    await expectFocusRing(
      page,
      matchCard(page, 'Mirassol').getByLabel('fase eliminatória', { exact: true }),
    )

    await page.goto(`/grupos/${DEMO.ownerGroupId}?tab=group-picks`)
    await expectFocusRing(page, page.getByRole('button', { name: /^\d+ de \d+ palpit/ }).first())
  })
})
