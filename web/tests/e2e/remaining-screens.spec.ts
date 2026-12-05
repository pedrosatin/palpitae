import { expect, test, type Locator } from '@playwright/test'
import { DEMO, mockApi, openSignedIn } from './support/mockApi'

const owner = `/grupos/${DEMO.ownerGroupId}`

function styleOf(locator: Locator) {
  return locator.evaluate((element) => {
    const style = getComputedStyle(element)
    return {
      border: style.borderTopWidth,
      transform: style.textTransform,
      numeric: style.fontVariantNumeric,
      font: style.fontFamily,
      divider: style.boxShadow,
    }
  })
}

test.describe('telas na Caderneta', () => {
  test.use({ viewport: { width: 320, height: 640 } })

  test('Configurações: uma superfície, seções sem borda e títulos sem caixa alta', async ({
    page,
  }) => {
    await openSignedIn(page, { path: '/configuracoes' })
    for (const name of ['Aparência', 'E-mails', 'Conta']) {
      const title = page.getByRole('heading', { name })
      expect((await styleOf(title)).transform).toBe('none')
      expect((await styleOf(page.locator('section', { has: title }))).border).toBe('0px')
    }
    const conta = page.locator('section', { has: page.getByRole('heading', { name: 'Conta' }) })
    expect((await styleOf(conta)).divider).toContain('inset')
  })

  test('Membros: lista única, pessoas separadas por divisória', async ({ page }) => {
    await openSignedIn(page, { path: `${owner}?tab=members` })
    const rows = page
      .getByRole('main')
      .getByRole('listitem')
      .filter({ hasText: /admin|Remover/ })
    await expect(rows).toHaveCount(3)
    expect((await styleOf(rows.first())).border).toBe('0px')
    expect((await styleOf(rows.first())).divider).toContain('inset')
    expect((await styleOf(rows.last())).divider).toBe('none')
  })

  test('Regras e Convidar: sem caixa alta e código na fonte do app', async ({ page }) => {
    await openSignedIn(page, { path: owner })
    await page.getByRole('button', { name: /Opções do grupo/ }).click()
    await page.getByRole('menuitem', { name: 'Regras do grupo' }).click()
    const rules = page.getByRole('dialog', { name: 'Regras do grupo' })
    expect((await styleOf(rules.getByRole('heading', { name: 'Pontuação' }))).transform).toBe('none')
    await page.keyboard.press('Escape')
    await expect(rules).toBeHidden()

    await page.getByRole('button', { name: 'Convidar', exact: true }).click()
    const invite = page.getByRole('dialog', { name: 'Convidar membros' })
    for (const label of ['Código', 'Link direto', 'Link para pedir entrada']) {
      expect((await styleOf(invite.getByText(label, { exact: true }))).transform).toBe('none')
    }
    const code = await styleOf(invite.getByText('RESENHA9', { exact: true }))
    expect(code.numeric).toBe('tabular-nums')
    expect(code.font).not.toContain('Courier')
  })

  test('erro 500 no grupo oferece tentar de novo, sem caixa com borda', async ({ page }) => {
    await mockApi(page)
    let failures = 1
    await page.route(`**/api/groups/${DEMO.ownerGroupId}`, (route) =>
      failures-- > 0 ? route.fulfill({ status: 500, json: {} }) : route.fallback(),
    )
    await page.goto(owner)

    const alert = page.getByRole('alert')
    await expect(alert).toContainText('Não foi possível carregar o grupo')
    expect((await styleOf(alert)).border).toBe('0px')
    await page.getByRole('button', { name: 'Tentar novamente' }).click()
    await expect(page.getByRole('heading', { name: 'Resenha da Rodada' })).toBeVisible()
  })

  test('erro 404 no grupo diz que não foi encontrado', async ({ page }) => {
    await mockApi(page)
    await page.route(`**/api/groups/${DEMO.ownerGroupId}`, (route) =>
      route.fulfill({ status: 404, json: {} }),
    )
    await page.goto(owner)

    await expect(page.getByRole('heading', { name: 'Grupo não encontrado' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Tentar novamente' })).toHaveCount(0)
    await expect(page.getByRole('link', { name: /Voltar para Meus grupos/ })).toBeVisible()
  })
})
