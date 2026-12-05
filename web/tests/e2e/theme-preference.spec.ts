import { expect, test, type Locator, type Page } from '@playwright/test'
import { DEMO, openSignedIn } from './support/mockApi.ts'

const THEME_KEY = 'palpitae:tema'

const TOP_BARS = { light: 'rgb(13, 13, 13)', dark: 'rgb(17, 20, 18)' }

function runningTransitions(page: Page) {
  return page.evaluate(() => document.getAnimations().length)
}

function animationsAfterTwoFrames(page: Page) {
  return page.evaluate(
    () =>
      new Promise<number>((resolve) => {
        requestAnimationFrame(() =>
          requestAnimationFrame(() => resolve(document.getAnimations().length)),
        )
      }),
  )
}

function clickAndCountAnimations(target: Locator) {
  return target.evaluate((element: HTMLElement) => {
    element.click()
    return document.getAnimations().length
  })
}

async function expectThemeColorMatchesTopBar(page: Page, bar: string, expected: string) {
  await expect(page.locator(bar).first()).toHaveCSS('background-color', expected)
  await expect
    .poll(() =>
      page.evaluate(() => {
        const probe = document.createElement('canvas').getContext('2d')!
        probe.fillStyle = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')!.content
        probe.fillRect(0, 0, 1, 1)
        const [r, g, b] = probe.getImageData(0, 0, 1, 1).data
        return `rgb(${r}, ${g}, ${b})`
      }),
    )
    .toBe(expected)
}

test.describe('tema no primeiro acesso e seletor', () => {
  test('sistema claro abre em claro e sistema escuro abre em escuro', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })

    await page.emulateMedia({ colorScheme: 'light' })
    await openSignedIn(page, { path: `/grupos/${DEMO.ownerGroupId}` })
    await expect(page.getByRole('link', { name: 'Palpitar' })).toBeVisible({ timeout: 15_000 })
    await expect(page.locator('html')).toHaveCSS('color-scheme', 'light')
    await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(246, 247, 244)')
    await expect(page.locator('html')).not.toHaveAttribute('data-theme')

    await page.emulateMedia({ colorScheme: 'dark' })
    await page.reload()
    await expect(page.getByRole('link', { name: 'Palpitar' })).toBeVisible({ timeout: 15_000 })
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
    for (const meta of await page.locator('meta[name="theme-color"]').all()) {
      await expect(meta).toHaveAttribute('content', '#0d0d0d')
    }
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

test.describe('troca de tema com a página aberta', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.emulateMedia({ colorScheme: 'dark' })
  })

  test('Claro, Escuro e Sistema nas Configurações não disparam transição', async ({ page }) => {
    await openSignedIn(page, { path: '/configuracoes' })
    await expect(page.getByRole('radio', { name: 'Claro' })).toBeVisible()
    await expect.poll(() => runningTransitions(page)).toBe(0)

    for (const name of ['Claro', 'Escuro', 'Claro', 'Sistema']) {
      expect(await clickAndCountAnimations(page.getByRole('radio', { name })), name).toBe(0)
      expect(await animationsAfterTwoFrames(page), name).toBe(0)
      await expect(page.locator('html')).not.toHaveClass(/theme-switching/)
    }
  })

  for (const [menu, viewport] of [
    [/^Opções do grupo/, { width: 390, height: 844 }],
    [/^Opções do grupo/, { width: 1280, height: 900 }],
    [/^Menu de /, { width: 1280, height: 900 }],
  ] as const) {
    test(`o tema troca por ${menu.source} a ${viewport.width} px sem transição`, async ({
      page,
    }) => {
      await page.setViewportSize(viewport)
      await openSignedIn(page, { path: `/grupos/${DEMO.ownerGroupId}` })
      await expect(page.getByRole('group', { name: /Flamengo contra Palmeiras/ })).toBeVisible({
        timeout: 15_000,
      })

      for (const [name, theme] of [
        ['Claro', 'light'],
        ['Escuro', 'dark'],
      ] as const) {
        await page.getByRole('button', { name: menu }).click()
        const option = page
          .getByRole('group', { name: 'Tema' })
          .getByRole('menuitemradio', { name })
        await expect(option).toBeVisible()
        await expect.poll(() => runningTransitions(page)).toBe(0)

        expect(await clickAndCountAnimations(option), name).toBe(0)
        expect(await animationsAfterTwoFrames(page), name).toBe(0)
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
        await expect(page.getByRole('menu')).toBeHidden()
        expect(await page.evaluate((key) => localStorage.getItem(key), THEME_KEY)).toBe(theme)
      }
    })
  }

  test('o sistema mudando na aba Palpitar não dispara transição', async ({ page }) => {
    await openSignedIn(page, { path: `/grupos/${DEMO.ownerGroupId}` })
    await expect(page.getByRole('group', { name: /Flamengo contra Palmeiras/ })).toBeVisible({
      timeout: 15_000,
    })
    await expect.poll(() => runningTransitions(page)).toBe(0)

    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme })
      expect(await animationsAfterTwoFrames(page), colorScheme).toBe(0)
      await expect(page.locator('html')).not.toHaveClass(/theme-switching/)
    }
  })

  test('outra aba trocando o tema na aba Palpitar não dispara transição', async ({ page }) => {
    await openSignedIn(page, { path: `/grupos/${DEMO.ownerGroupId}` })
    await expect(page.getByRole('group', { name: /Flamengo contra Palmeiras/ })).toBeVisible({
      timeout: 15_000,
    })
    await expect.poll(() => runningTransitions(page)).toBe(0)

    for (const theme of ['light', 'dark']) {
      const count = await page.evaluate(
        ([key, value]) => {
          localStorage.setItem(key!, value!)
          window.dispatchEvent(new StorageEvent('storage', { key }))
          return document.getAnimations().length
        },
        [THEME_KEY, theme],
      )
      expect(count, theme).toBe(0)
      expect(await animationsAfterTwoFrames(page), theme).toBe(0)
      await expect(page.locator('html')).not.toHaveClass(/theme-switching/)
    }
  })

  test('o hover continua animando a cor depois da troca', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 })
    await openSignedIn(page, { path: `/grupos/${DEMO.ownerGroupId}` })
    const step = page.getByRole('button', { name: 'Aumentar placar Flamengo' })
    await expect(step).toBeVisible({ timeout: 15_000 })
    await page.emulateMedia({ colorScheme: 'light' })
    await expect(page.locator('html')).not.toHaveClass(/theme-switching/)
    await expect.poll(() => runningTransitions(page)).toBe(0)

    await step.evaluate((element) => {
      element.addEventListener('transitionrun', (event) => {
        element.dataset.ran = `${element.dataset.ran ?? ''} ${(event as TransitionEvent).propertyName}`
      })
    })
    await step.hover()
    await expect(step).toHaveAttribute('data-ran', /background-color/)
  })

  test('theme-color acompanha a barra de topo no app', async ({ page }) => {
    await openSignedIn(page, { path: '/configuracoes' })
    for (const [name, theme] of [
      ['Claro', 'light'],
      ['Escuro', 'dark'],
    ] as const) {
      await page.getByRole('radio', { name }).check()
      await expectThemeColorMatchesTopBar(page, 'header', TOP_BARS[theme])
    }
  })

  for (const path of ['/guias/', '/privacidade']) {
    test(`theme-color acompanha a barra e segue o sistema em ${path}`, async ({ page }) => {
      await page.goto(path)
      for (const colorScheme of ['dark', 'light', 'dark'] as const) {
        await page.emulateMedia({ colorScheme })
        await expectThemeColorMatchesTopBar(page, 'header.site', TOP_BARS[colorScheme])
      }
    })
  }
})
