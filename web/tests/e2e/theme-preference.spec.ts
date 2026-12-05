import { expect, test } from '@playwright/test'
import { DEMO, openSignedIn } from './support/mockApi.ts'

const THEME_KEY = 'palpitae:tema'

test.describe('tema no primeiro acesso e seletor', () => {
  test('sistema claro abre em claro e sistema escuro abre em escuro', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })

    await page.emulateMedia({ colorScheme: 'light' })
    await openSignedIn(page, { path: `/grupos/${DEMO.ownerGroupId}` })
    await expect(page.getByRole('link', { name: 'Palpitar' })).toBeVisible()
    await expect(page.locator('html')).toHaveCSS('color-scheme', 'light')
    await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(246, 247, 244)')
    await expect(page.locator('html')).not.toHaveAttribute('data-theme')

    await page.emulateMedia({ colorScheme: 'dark' })
    await page.reload()
    await expect(page.getByRole('link', { name: 'Palpitar' })).toBeVisible()
    await expect(page.locator('html')).toHaveCSS('color-scheme', 'dark')
    await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(17, 20, 18)')
  })

  test('só o <head>, sem o JavaScript do app, já pinta o tema da escolha salva', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.emulateMedia({ colorScheme: 'dark' })
    await page.addInitScript((key) => localStorage.setItem(key, 'light'), THEME_KEY)
    await page.route(/\/(src|@vite|@react-refresh|node_modules)\//, (route) => route.abort())

    await page.goto('/configuracoes', { waitUntil: 'domcontentloaded' })

    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
    await expect(page.locator('html')).toHaveCSS('background-color', 'rgb(246, 247, 244)')
    await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content', '#f6f7f4')
  })

  test('só o <head>, sem escolha salva, segue o sistema claro', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.emulateMedia({ colorScheme: 'light' })
    await page.route(/\/(src|@vite|@react-refresh|node_modules)\//, (route) => route.abort())

    await page.goto('/configuracoes', { waitUntil: 'domcontentloaded' })

    await expect(page.locator('html')).not.toHaveAttribute('data-theme')
    await expect(page.locator('html')).toHaveCSS('background-color', 'rgb(246, 247, 244)')
  })

  test('a escolha no seletor vale entre recargas e não pisca', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.emulateMedia({ colorScheme: 'dark' })
    await openSignedIn(page, { path: '/configuracoes' })
    await expect(page.getByRole('heading', { name: 'Configurações' })).toBeVisible()

    await page.getByRole('radio', { name: 'Claro' }).check()
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
    await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(246, 247, 244)')
    expect(await page.evaluate((key) => localStorage.getItem(key), THEME_KEY)).toBe('light')

    await page.addInitScript(() => {
      document.addEventListener(
        'DOMContentLoaded',
        () => {
          ;(window as unknown as { __themeBgSamples?: string[] }).__themeBgSamples ??= []
          ;(window as unknown as { __themeBgSamples: string[] }).__themeBgSamples.push(
            getComputedStyle(document.documentElement).backgroundColor,
          )
        },
        { once: true },
      )
    })

    for (let i = 0; i < 3; i++) {
      await page.reload({ waitUntil: 'domcontentloaded' })
      await expect(page.getByRole('heading', { name: 'Configurações' })).toBeVisible()
      await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
      await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(246, 247, 244)')
      const samples = await page.evaluate(
        () => (window as unknown as { __themeBgSamples?: string[] }).__themeBgSamples ?? [],
      )
      expect(samples.length).toBeGreaterThan(0)
      for (const sample of samples) {
        expect(sample).toBe('rgb(246, 247, 244)')
      }
    }

    await page.getByRole('radio', { name: 'Escuro' }).check()
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
    await page.reload()
    await expect(page.getByRole('heading', { name: 'Configurações' })).toBeVisible()
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
    await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(17, 20, 18)')

    await page.getByRole('radio', { name: 'Sistema' }).check()
    await expect(page.locator('html')).not.toHaveAttribute('data-theme')
    expect(await page.evaluate((key) => localStorage.getItem(key), THEME_KEY)).toBeNull()
  })
})
