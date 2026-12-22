import { expect, test, type Locator, type Page } from '@playwright/test'
import { DEMO, openSignedIn } from './support/mockApi.ts'
import { openGroupRules } from './support/createGroup.ts'

function strokeContrast(field: Locator) {
  return field.evaluate((element) => {
    function luminance(color: string) {
      const [r, g, b] = color
        .match(/[\d.]+/g)!
        .slice(0, 3)
        .map((value) => Number(value) / 255)
        .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
      return 0.2126 * r + 0.7152 * g + 0.0722 * b
    }
    function ratio(a: string, b: string) {
      const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
      return (hi + 0.05) / (lo + 0.05)
    }
    function backgroundBehind(node: Element) {
      for (let parent = node.parentElement; parent; parent = parent.parentElement) {
        const color = getComputedStyle(parent).backgroundColor
        if (color !== 'rgba(0, 0, 0, 0)') return color
      }
      throw new Error('Nenhum fundo atrás do campo')
    }
    const style = getComputedStyle(element)
    if (style.borderTopStyle !== 'solid' || parseFloat(style.borderTopWidth) < 1) return 0
    return Math.min(
      ratio(style.borderTopColor, style.backgroundColor),
      ratio(style.borderTopColor, backgroundBehind(element)),
    )
  })
}

async function expectStroke(field: Locator) {
  await expect(field).toBeVisible()
  await expect.poll(() => strokeContrast(field)).toBeGreaterThanOrEqual(3)
}

async function expectSingleRing(page: Page, field: Locator) {
  const stroke = await field.evaluate((element) => getComputedStyle(element).borderTopColor)
  await field.focus()
  await page.keyboard.press('Tab')
  await page.keyboard.press('Shift+Tab')
  await expect(field).toBeFocused()
  await expect(field).toHaveCSS('outline-style', 'solid')
  await expect(field).toHaveCSS('outline-width', '2px')
  await expect(field).toHaveCSS('border-top-color', stroke)
}

test.use({ viewport: { width: 390, height: 844 } })

for (const { theme, surface } of [
  { theme: 'light', surface: 'rgb(255, 255, 255)' },
  { theme: 'dark', surface: 'rgb(25, 30, 27)' },
] as const) {
  test.describe(`tema ${theme}`, () => {
    test.use({ colorScheme: theme })

    test('Criar grupo: modal na superfície, traço de 3:1 e um anel de foco', async ({ page }) => {
      await openSignedIn(page)
      await page.getByRole('button', { name: 'Criar grupo' }).first().click()
      const dialog = page.getByRole('dialog', { name: 'Criar grupo' })
      await expect(dialog).toHaveCSS('background-color', surface)
      await openGroupRules(dialog)
      for (const option of [
        dialog.getByRole('button', { name: 'Só vencedor' }),
        dialog.getByRole('button', { name: /^Sempre visível/ }),
      ]) {
        await expect(option).not.toHaveCSS('background-color', surface)
      }
      const name = dialog.getByLabel('Nome do grupo')
      const competition = dialog.getByRole('combobox', { name: 'Competição' })
      await expectStroke(name)
      await expectStroke(competition)
      await dialog.getByRole('button', { name: 'Personalizado' }).click()
      const points = dialog.locator('#points-exact')
      await expectStroke(points)
      for (const field of [name, competition, points]) await expectSingleRing(page, field)
    })

    test('Entrar em grupo: traço de 3:1 e um anel de foco', async ({ page }) => {
      await openSignedIn(page)
      await page.getByRole('button', { name: 'Entrar com código' }).first().click()
      const dialog = page.getByRole('dialog', { name: 'Entrar em grupo' })
      await expect(dialog).toHaveCSS('background-color', surface)
      const code = dialog.getByLabel('Código ou link de convite')
      await expectStroke(code)
      await expectSingleRing(page, code)
    })

    test('Configurar grupo: nome com rótulo visível, traço de 3:1 e um anel', async ({ page }) => {
      await openSignedIn(page, { path: `/grupos/${DEMO.ownerGroupId}` })
      await page.getByRole('button', { name: /^Opções do grupo/ }).click()
      await page.getByRole('menuitem', { name: 'Configurações do grupo' }).click()
      const dialog = page.getByRole('dialog', { name: 'Configurar grupo' })
      await expect(dialog).toHaveCSS('background-color', surface)
      const label = dialog.locator('label', { hasText: 'Nome do grupo' })
      await expect(label).toBeVisible()
      const name = dialog.getByRole('textbox', { name: 'Nome do grupo' })
      await name.blur()
      await label.click()
      await expect(name).toBeFocused()
      const bonus = dialog.getByRole('spinbutton', { name: 'Bônus classificado' })
      for (const field of [name, bonus]) {
        await expectStroke(field)
        await expectSingleRing(page, field)
      }
    })

    test('selects da aba Grupo e de importar com traço de 3:1', async ({ page }) => {
      await page.setViewportSize({ width: 800, height: 844 })
      await openSignedIn(page, { path: `/grupos/${DEMO.ownerGroupId}?tab=group-picks` })
      await expect(page.getByRole('region', { name: 'Palpites da rodada' })).toBeVisible()
      const round = page.getByRole('combobox').filter({ hasText: /Rodada \d+/ })
      await expectStroke(round)
      await expectSingleRing(page, round)

      await page.setViewportSize({ width: 390, height: 844 })
      await page.goto(`/grupos/${DEMO.memberGroupId}?tab=predictions`)
      const source = page.getByRole('combobox').filter({ hasText: 'Resenha da Rodada' })
      await expectStroke(source)
      await expectSingleRing(page, source)
    })
  })
}
