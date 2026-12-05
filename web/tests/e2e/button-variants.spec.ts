import { test, expect, type Locator } from '@playwright/test'
import { DEMO, openSignedIn } from './support/mockApi.ts'

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })

const owner = `/grupos/${DEMO.ownerGroupId}`

function look(button: Locator) {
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

for (const colorScheme of ['light', 'dark'] as const) {
  test.describe(`tema ${colorScheme}`, () => {
    test.use({ colorScheme })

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
      await page.getByRole('button', { name: /^Opções do grupo/ }).first().tap()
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
