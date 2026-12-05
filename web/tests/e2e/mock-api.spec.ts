import { expect, test } from '@playwright/test'
import { DEMO, emulateNotch, holdPress, openSignedIn } from './support/mockApi.ts'

test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })

test('Palpitar agora abre o grupo e a rodada do próximo prazo', async ({ page }) => {
  await openSignedIn(page, { path: '/' })

  const action = page.getByRole('link', { name: /^Palpitar agora em / })
  const path = await action.getAttribute('href')
  expect(path).toMatch(/^\/grupos\/[^?]+\?rodada=/)
  await action.tap()

  await expect(page).toHaveURL(new URL(path!, page.url()).href)
  await expect(page.getByRole('group', { name: /^Flamengo contra Palmeiras/ })).toBeVisible()
})

test('abre as telas logadas e salva um palpite com a API simulada', async ({ page }) => {
  const errors: string[] = []
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text())
  })
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('response', (response) => {
    if (response.status() === 501) errors.push(response.url())
  })

  await emulateNotch(page, { top: 47, bottom: 34 })
  await openSignedIn(page)
  const owner = page.getByRole('link', { name: /Abrir grupo Resenha da Rodada/ })
  await expect(page.getByRole('link', { name: /^Palpitar agora em / })).toBeVisible()
  await expect(owner).toBeVisible()
  await expect(page.getByRole('link', { name: /Abrir grupo Palpite de Bar/ })).toBeVisible()
  await owner.tap()

  const card = page.getByRole('group', { name: /^Flamengo contra Palmeiras/ })
  const increment = 'button[aria-label="Aumentar placar Flamengo"]'
  const button = card.locator(increment)
  await expect(button).toBeVisible()
  await page.addStyleTag({ content: `${increment}:active { --press-probe: pressed; }` })
  const holding = holdPress(page, increment, 500)
  try {
    await expect(button).toHaveCSS('--press-probe', 'pressed')
  } finally {
    await holding
  }
  await expect(button).toHaveCSS('--press-probe', '')

  await page.locator('body').evaluate((body) => {
    const probe = document.createElement('div')
    probe.id = 'safe-area-probe'
    probe.style.cssText =
      'position:fixed;visibility:hidden;padding-top:env(safe-area-inset-top);padding-bottom:env(safe-area-inset-bottom)'
    body.append(probe)
  })
  const probe = page.locator('#safe-area-probe')
  await expect(probe).toHaveCSS('padding-top', '47px')
  await expect(probe).toHaveCSS('padding-bottom', '34px')

  await button.tap()
  await card.getByRole('button', { name: 'Aumentar placar Palmeiras' }).tap()
  await page.getByRole('button', { name: 'Salvar 1 palpite' }).tap()
  await expect(card).toHaveAccessibleName(/, salvo$/)
  await page.reload()
  await expect(card).toHaveAccessibleName(/, salvo$/)
  const knockout = page.getByRole('group', { name: /^Mirassol contra Bragantino/ })
  await knockout.getByRole('button', { name: 'Aumentar placar Mirassol' }).tap()
  await knockout.getByRole('button', { name: 'Aumentar placar Bragantino' }).tap()
  await expect(knockout.getByRole('radiogroup', { name: 'Quem vence nos pênaltis?' })).toBeVisible()

  await page.getByRole('link', { name: 'Tabela', exact: true }).tap()
  await expect(page.getByRole('table')).toBeVisible()
  await page.getByRole('link', { name: 'Grupo', exact: true }).tap()
  await expect(page.getByRole('region', { name: 'Palpites da rodada' })).toBeVisible()
  await page.getByRole('link', { name: 'Ranking', exact: true }).tap()
  await page.getByTitle('Ver palpites de Rafa').tap()
  const modal = page.getByRole('dialog')
  await expect(modal.getByRole('heading', { name: 'Palpites de Rafa' })).toBeVisible()
  const picks = modal.getByRole('listitem')
  await expect(picks).toHaveCount(10)
  await expect(picks.last()).not.toBeInViewport()
  await picks.last().scrollIntoViewIfNeeded()
  await expect(picks.last()).toBeInViewport()
  await modal.getByRole('button', { name: 'Fechar' }).tap()
  await page.getByRole('button', { name: /Opções do grupo, 2 pedidos pendentes/ }).tap()
  await page.getByRole('menuitem', { name: /^Membros/ }).tap()
  await expect(page.getByRole('heading', { name: 'Pedidos pendentes (2)' })).toBeVisible()

  await page.goto(`/grupos/${DEMO.memberGroupId}?tab=predictions`)
  await expect(page.getByRole('heading', { name: 'Palpite de Bar' })).toBeVisible()
  await expect(card.getByRole('radiogroup', { name: 'Resultado' })).toBeVisible()
  await page.getByRole('button', { name: /^Opções do grupo/ }).tap()
  await page.getByRole('menuitem', { name: 'Configurações' }).tap()
  await expect(page.getByRole('heading', { name: 'E-mails' })).toBeVisible()
  expect(errors).toEqual([])
})
