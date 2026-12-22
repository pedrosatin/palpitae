import { test, expect, type Locator } from '@playwright/test'
import { DEMO, openSignedIn } from './support/mockApi.ts'

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })

const owner = `/grupos/${DEMO.ownerGroupId}`

function settled(control: Locator) {
  return control.evaluate((el) =>
    Promise.all(
      el
        .getAnimations()
        .filter((animation) => animation.effect?.getComputedTiming().endTime !== Infinity)
        .map((animation) => animation.finished),
    ),
  )
}

async function look(button: Locator) {
  await settled(button)
  return button.evaluate((el) => {
    const style = getComputedStyle(el)
    const root = getComputedStyle(document.documentElement)
    const probe = document.body.appendChild(document.createElement('span'))
    const token = (name: string) => {
      probe.style.color = root.getPropertyValue(name)
      return getComputedStyle(probe).color
    }
    const found = {
      border: style.borderTopColor,
      background: style.backgroundColor,
      color: style.color,
      opacity: style.opacity,
    }
    const tokens = {
      elevated: token('--color-surface-elevated'),
      fill: token('--color-button-fill'),
      danger: token('--color-danger'),
      onDanger: token('--color-on-danger'),
      secondary: token('--color-text-secondary'),
    }
    probe.remove()
    return { ...found, tokens }
  })
}

const transparent = 'rgba(0, 0, 0, 0)'

async function colorContrast(locator: Locator, against?: string) {
  await settled(locator)
  return locator.evaluate((el, background) => {
    const context = document.createElement('canvas').getContext('2d')!
    function luminance(color: string) {
      context.fillStyle = color
      context.fillRect(0, 0, 1, 1)
      const [r, g, b] = Array.from(context.getImageData(0, 0, 1, 1).data, (channel) => {
        const value = channel / 255
        return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
      })
      return 0.2126 * r + 0.7152 * g + 0.0722 * b
    }
    const style = getComputedStyle(el)
    const [hi, lo] = [luminance(background ?? style.color), luminance(style.backgroundColor)].sort(
      (a, b) => b - a,
    )
    return (hi + 0.05) / (lo + 0.05)
  }, against)
}

async function expectSecondaryFill(control: Locator) {
  await expect(control).toBeVisible()
  const style = await look(control)
  expect(style.border).toBe(transparent)
  expect(style.background).toBe(style.tokens.fill)
  expect(await colorContrast(control)).toBeGreaterThanOrEqual(4.5)
  return style.background
}

for (const colorScheme of ['light', 'dark'] as const) {
  test.describe(`tema ${colorScheme}`, () => {
    test.use({ colorScheme })

    test('compartilhamento em Convidar usa preenchimento secundário', async ({ page }) => {
      await openSignedIn(page, { path: owner })
      await page.getByRole('button', { name: 'Convidar', exact: true }).tap()
      const invite = page.getByRole('dialog').locator('section').filter({ hasText: 'RESENHA9' })
      for (const name of ['Compartilhar', 'Compartilhar no WhatsApp', 'Compartilhar no X']) {
        await expectSecondaryFill(invite.getByRole('button', { name, exact: true }))
      }
    })

    test('Grupo criado usa a fonte do app e botões de compartilhamento preenchidos', async ({
      page,
    }) => {
      await openSignedIn(page)
      await page.getByRole('button', { name: 'Criar grupo' }).first().tap()
      const dialog = page.getByRole('dialog')
      await dialog.locator('#group-name').fill('Os Craques do Bairro')
      await dialog.getByRole('button', { name: 'Criar grupo', exact: true }).tap()
      const code = dialog.getByText(/^BOLA\d{4}$/)
      await expect(code).toHaveCSS('font-variant-numeric', 'tabular-nums')
      const baseFont = await page.locator('body').evaluate((el) => getComputedStyle(el).fontFamily)
      await expect(code).toHaveCSS('font-family', baseFont)
      for (const name of ['Compartilhar', 'Compartilhar no X']) {
        await expectSecondaryFill(dialog.getByRole('button', { name, exact: true }))
      }
    })

    test('o seletor da tabela destaca o modo ativo pelo preenchimento', async ({ page }) => {
      await openSignedIn(page, { path: `${owner}?tab=standings` })
      const modes = page.getByRole('group', { name: 'Qual tabela mostrar' })
      for (const name of ['Atual', 'Meus palpites', 'Simular']) {
        const selected = modes.getByRole('button', { name, exact: true })
        await selected.tap()
        await expect(selected).toHaveAttribute('aria-pressed', 'true')
        await expect(selected).toHaveCSS('border-top-color', transparent)
        const inactive = modes.getByRole('button', { pressed: false })
        await expect(inactive).toHaveCount(2)
        for (const option of await inactive.all()) {
          const fill = await expectSecondaryFill(option)
          expect(await colorContrast(selected, fill)).toBeGreaterThanOrEqual(3)
        }
        expect(await colorContrast(selected)).toBeGreaterThanOrEqual(4.5)

        if (name === 'Meus palpites') {
          const banner = page.getByRole('status').filter({ hasText: 'Simulação' })
          await expectSecondaryFill(banner.getByRole('link', { name: 'Palpitar' }))
        }
      }
    })

    test('perigo em repouso é texto vermelho sem contorno', async ({ page }) => {
      for (const [path, name] of [
        [`${owner}?tab=members`, 'Remover'],
        ['/configuracoes', 'Sair de todos'],
      ]) {
        await openSignedIn(page, { path })
        const found = await look(page.getByRole('button', { name }).first())
        expect(found.border, name).toBe(transparent)
        expect(found.background, name).toBe(found.tokens.fill)
        expect(found.color, name).toBe(found.tokens.danger)
      }
    })

    test('vermelho preenchido só na confirmação', async ({ page }) => {
      await openSignedIn(page, { path: owner })
      await page
        .getByRole('button', { name: /^Opções do grupo/ })
        .first()
        .tap()
      await page.getByRole('menuitem', { name: 'Excluir grupo' }).tap()
      const dialog = page.getByRole('dialog')
      const confirm = await look(dialog.getByRole('button', { name: 'Excluir', exact: true }))
      expect(confirm.background).toBe(confirm.tokens.danger)
      expect(confirm.color).toBe(confirm.tokens.onDanger)
      const cancel = await look(dialog.getByRole('button', { name: 'Cancelar' }))
      expect(cancel.border).toBe(transparent)
      expect(cancel.background).toBe(cancel.tokens.fill)
    })

    test('primário desabilitado tem a aparência da barra de salvar', async ({ page }) => {
      await openSignedIn(page, { path: '/' })
      await page.getByRole('button', { name: 'Entrar com código' }).first().tap()
      const submit = page.getByRole('dialog').getByRole('button', { name: 'Entrar', exact: true })
      await expect(submit).toBeDisabled()
      const found = await look(submit)
      expect(found.background).toBe(found.tokens.elevated)
      expect(found.color).toBe(found.tokens.secondary)
      expect(found.opacity).toBe('1')
    })
  })
}
