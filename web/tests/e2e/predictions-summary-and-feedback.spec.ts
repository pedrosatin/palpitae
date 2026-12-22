import { expect, test } from '@playwright/test'
import { DEMO, openSignedIn } from './support/mockApi.ts'

const path = `/grupos/${DEMO.ownerGroupId}?tab=predictions`
const question = 'Foi fácil salvar seus palpites?'

test.use({ viewport: { width: 320, height: 640 }, isMobile: true, hasTouch: true })

test('a lista da rodada encerrada mantém a posição quando chega o cabeçalho do resumo', async ({ page }) => {
  await openSignedIn(page, { path })
  const reply = Promise.withResolvers<void>()
  await page.route('**/api/predictions/group?*', async (route) => {
    await reply.promise
    await route.fallback()
  })

  await page.getByRole('button', { name: 'Rodada anterior' }).tap()
  const summary = page.getByRole('region', { name: 'Resumo da rodada' })
  await expect(summary).toHaveAttribute('aria-busy', 'true')
  await page.evaluate(() => document.fonts.ready)
  const firstGame = page.getByRole('group', { name: / contra / }).first()
  const listTop = () =>
    firstGame.evaluate((element) => element.getBoundingClientRect().top + window.scrollY)
  const pendingTop = await listTop()

  reply.resolve()
  await expect(summary).not.toHaveAttribute('aria-busy')
  await expect(summary.getByRole('button', { name: /^Resumo da rodada/ })).toContainText(/Rei: /)
  expect(await listTop()).toBeCloseTo(pendingTop, 0)
})

for (const reducedMotion of ['no-preference', 'reduce'] as const) {
  test(`a pesquisa usa as transições adequadas com movimento ${reducedMotion}`, async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion })
    await page.addInitScript((text) => {
      document.addEventListener('transitionrun', (event) => {
        const target = event.target
        if (!(target instanceof HTMLElement) || target.querySelector('h3')?.textContent !== text)
          return
        if (event.propertyName === 'opacity') target.dataset.feedbackFade = ''
        if (event.propertyName === 'height') target.dataset.feedbackExpand = ''
      })
    }, question)
    await openSignedIn(page, { path, latencyMs: 700 })

    await page.getByRole('button', { name: 'Aumentar placar Flamengo' }).tap()
    await page.getByRole('button', { name: 'Aumentar placar Palmeiras' }).tap()
    const survey = page.getByRole('region', { name: question })
    await expect(survey).toHaveCount(0)
    await page.getByRole('button', { name: 'Salvar 1 palpite' }).tap()

    await expect(survey).toBeVisible()
    const entrance = page.locator('[data-feedback-fade]').filter({ has: survey })
    await expect(entrance).toHaveCount(1)
    if (reducedMotion === 'reduce') {
      await expect(entrance).not.toHaveAttribute('data-feedback-expand')
    } else {
      await expect(entrance).toHaveAttribute('data-feedback-expand', '')
    }
  })
}
