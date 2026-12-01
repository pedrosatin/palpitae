import { expect, test, type Locator, type Page } from '@playwright/test'
import { DEMO, openSignedIn } from './support/mockApi.ts'

const predictions = (id: string) => `/grupos/${id}?tab=predictions`
const game = (page: Page) => page.getByRole('group', { name: /^Flamengo contra Palmeiras/ })
const savedButton = (card: Locator) => card.getByRole('button', { name: 'Salvo', exact: true })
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

async function holdSave(page: Page, fail = false) {
  const requested = Promise.withResolvers<void>()
  const reply = Promise.withResolvers<void>()
  await page.route(
    '**/api/predictions',
    async (route) => {
      requested.resolve()
      await reply.promise
      if (fail) {
        await route.fulfill({ status: 500, json: { error: 'Erro ao salvar palpite' } })
      } else {
        await route.fallback()
      }
    },
    { times: 1 },
  )
  return { requested: requested.promise, reply: reply.resolve }
}

async function fillScore(card: Locator) {
  await card.getByRole('button', { name: 'Aumentar placar Flamengo' }).tap()
  await card.getByRole('button', { name: 'Aumentar placar Palmeiras' }).tap()
}

test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })

test('abre a rodada com palpite salvo e não desenha o check ao voltar à aba', async ({ page }) => {
  await observeCheck(page)
  await openSignedIn(page, { path: predictions(DEMO.ownerGroupId) })
  const card = page.getByRole('group', { name: /^Botafogo contra Fluminense/ })
  await expect(savedButton(card).locator('svg')).toBeVisible({ timeout: 10_000 })
  expect(await allAnimations(page)).toBe(0)
  await page.getByRole('link', { name: 'Ranking', exact: true }).tap()
  await page.getByRole('link', { name: 'Palpitar', exact: true }).tap()
  await expect(savedButton(card).locator('svg')).toBeVisible({ timeout: 10_000 })
  await expect(page.locator('html')).not.toHaveAttribute('data-check-drawn', 'true')
})

test('desenha o check só depois da resposta e encerra a animação', async ({ page }) => {
  await observeCheck(page)
  await openSignedIn(page, { path: predictions(DEMO.ownerGroupId), latencyMs: 400 })
  const card = game(page)
  await fillScore(card)
  const save = await holdSave(page)
  await card.getByRole('button', { name: 'Salvar', exact: true }).tap()
  await save.requested
  try {
    await expect(card.getByText('alterado, não salvo')).toBeVisible()
    await expect(savedButton(card)).toHaveCount(0)
    await expect(page.locator('html')).not.toHaveAttribute('data-check-drawn', 'true')
  } finally {
    save.reply()
  }

  await expect(card.getByText('palpite salvo')).toBeVisible()
  await expect(savedButton(card).locator('svg')).toBeVisible()
  await expect(page.locator('html')).toHaveAttribute('data-check-drawn', 'true')
  await expect.poll(() => allAnimations(page)).toBe(0)
})

test('grupo só vencedor volta ao estado anterior no erro 500 sem mostrar o check', async ({
  page,
}) => {
  await observeCheck(page)
  await openSignedIn(page, { path: predictions(DEMO.memberGroupId), latencyMs: 400 })
  const card = game(page)
  const home = card.getByRole('radio', { name: 'Casa' })
  await expect(card.getByText('sem palpite')).toBeVisible()
  const save = await holdSave(page, true)
  await home.tap()
  await save.requested
  try {
    await expect(home).toBeChecked()
    await expect(card.getByText('alterado, não salvo')).toBeVisible()
    await expect(card.locator('svg path[pathLength="100"]')).toHaveCount(0)
  } finally {
    save.reply()
  }
  await expect(card.getByRole('alert')).toHaveText('Erro ao salvar palpite')
  await expect(home).not.toBeChecked()
  await expect(card.getByText('sem palpite')).toBeVisible()
  await expect(card.locator('svg path[pathLength="100"]')).toHaveCount(0)
  await expect(page.locator('html')).not.toHaveAttribute('data-check-drawn', 'true')
})

test('movimento reduzido troca a cor e mostra o check inteiro', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await observeCheck(page)
  await openSignedIn(page, { path: predictions(DEMO.ownerGroupId), latencyMs: 400 })
  const card = game(page)
  await fillScore(card)
  const pill = card.getByText('alterado, não salvo')
  const background = await pill.evaluate(async (element) => {
    await Promise.all(element.getAnimations().map((animation) => animation.finished))
    return getComputedStyle(element).backgroundColor
  })

  await card.getByRole('button', { name: 'Salvar', exact: true }).tap()
  const check = savedButton(card).locator('path')
  await expect(check).toBeVisible()
  await expect(check).toHaveCSS('stroke-dasharray', 'none')
  await expect(check).toHaveCSS('stroke-dashoffset', '0px')
  await expect.poll(() => allAnimations(page)).toBe(0)
  await expect(card.getByText('palpite salvo')).not.toHaveCSS('background-color', background)
  await expect(page.locator('html')).not.toHaveAttribute('data-check-drawn', 'true')
})
