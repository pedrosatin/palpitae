import { test, expect } from '@playwright/test'

test.describe('Landing and Auth Flow', () => {
  const corsHeaders = {
    'Access-Control-Allow-Origin': 'http://localhost:5173',
    'Access-Control-Allow-Credentials': 'true',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  }

  test('Deve acessar página pública e ir para tela de login', async ({ page }) => {
    page.on('console', (msg) => console.log('BROWSER CONSOLE:', msg.text()))

    await page.route('**/auth/me', async (route) => {
      await route.fulfill({
        status: 401,
        headers: corsHeaders,
        json: { message: 'Unauthorized' },
      })
    })

    await page.goto('/')

    const btnEntrar = page.getByRole('link', { name: /Entrar/i }).first()
    await expect(btnEntrar).toBeVisible()

    await btnEntrar.click()

    await expect(page).toHaveURL(/.*\/entrar/)
    await expect(page.getByRole('heading', { name: 'Bem-vindo ao Palpitae' })).toBeVisible()
    const googleBtn = page.getByRole('button', { name: /Entrar com Google/i })
    await expect(googleBtn).toBeVisible()

    await page.route('**/auth/me', async (route) => {
      await route.fulfill({
        status: 200,
        headers: corsHeaders,
        json: {
          user: { id: 'user-1', email: 'test@example.com', feature_flags: {} },
        },
      })
    })

    await page.route('**/api/groups**', async (route) => {
      await route.fulfill({ headers: corsHeaders, json: { groups: [] } })
    })

    await page.goto('/')

    await expect(page.locator('h2').filter({ hasText: /Nenhum grupo|Seus grupos/i })).toBeVisible()
  })
})

test.describe('Landing e guias no celular', () => {
  test.beforeEach(async ({ page }) => {
    await page.route('**/auth/me', (route) =>
      route.fulfill({ status: 401, json: { message: 'Unauthorized' } }),
    )
  })

  test('a 390 px cabe em 5.000 px, com login na primeira tela e capturas em tamanho legível', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/')

    const google = page.getByRole('button', { name: 'Entrar com Google' }).first()
    await expect(google).toBeVisible()
    const googleBox = (await google.boundingBox())!
    expect(googleBox.y + googleBox.height).toBeLessThanOrEqual(480)
    await expect(page.getByText(/^Grátis, sem apostas, entre amigos\./)).toBeInViewport()

    const shots = page.locator('main picture img')
    await expect(shots).toHaveCount(3)
    for (const shot of await shots.all()) {
      await shot.scrollIntoViewIfNeeded()
      await expect(shot).toHaveJSProperty('complete', true)
      const { width, natural } = await shot.evaluate((img: HTMLImageElement) => ({
        width: img.getBoundingClientRect().width,
        natural: img.naturalWidth,
      }))
      expect(natural).toBeGreaterThanOrEqual(630)
      expect(width).toBeGreaterThanOrEqual(320)
    }

    const height = await page.evaluate(() => document.documentElement.scrollHeight)
    expect(height).toBeLessThanOrEqual(5000)

    const answer = page.getByText('Não. O Palpitae funciona direto no navegador', { exact: false })
    await expect(answer).toBeHidden()
    await page.getByText('Preciso instalar algum aplicativo?').click()
    await expect(answer).toBeVisible()
  })

  for (const path of ['/', '/guias/', '/guias/bolao-do-brasileirao/', '/privacidade']) {
    test(`${path}: sem rolagem lateral a 320 px e paleta clara pelo sistema`, async ({ page }) => {
      await page.setViewportSize({ width: 320, height: 640 })
      await page.emulateMedia({ colorScheme: 'light' })
      await page.goto(path)
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible()

      const body = page.locator('body')
      await expect(body).toHaveCSS('background-color', 'rgb(246, 247, 244)')
      await expect(page.locator('header').first()).toHaveCSS('background-color', 'rgb(13, 13, 13)')

      await page.locator('html').evaluate((el) => el.setAttribute('data-theme', 'dark'))
      await expect(body).toHaveCSS('background-color', 'rgb(17, 20, 18)')

      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      )
      expect(overflow).toBe(0)
    })
  }
})

test.describe('Landing: salto e motion', () => {
  test.beforeEach(async ({ page }) => {
    await page.route('**/auth/me', (route) =>
      route.fulfill({ status: 401, json: { message: 'Unauthorized' } }),
    )
  })

  test('a 1280 px a captura do hero tem a caixa reservada antes de o img existir', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 })
    await page.goto('/')
    const picture = page.locator('main section picture').first()
    await expect(picture.locator('img')).toHaveJSProperty('complete', true)
    const title = page.getByRole('heading', { level: 1 })
    const loaded = { picture: await picture.boundingBox(), title: await title.boundingBox() }

    await picture.locator('img').evaluate((img) => img.remove())

    expect(await picture.boundingBox()).toEqual(loaded.picture)
    expect(await title.boundingBox()).toEqual(loaded.title)
  })

  test('a 1280 px o texto do hero já nasce no lugar antes de o picture existir', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 })
    await page.goto('/')
    const picture = page.locator('main section picture').first()
    await expect(picture.locator('img')).toHaveJSProperty('complete', true)
    const title = page.getByRole('heading', { level: 1 })
    const loaded = await title.boundingBox()

    await picture.evaluate((element) => element.remove())

    expect(await title.boundingBox()).toEqual(loaded)
  })

  test('a 1280 px o título não se mexe quando o resto do texto do hero chega', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 })
    await page.goto('/')
    const link = page.getByRole('link', { name: 'Ver como funciona' })
    const title = page.getByRole('heading', { level: 1 })
    await expect(link).toBeVisible()
    const loaded = await title.boundingBox()

    await link.evaluate((element) => element.remove())

    expect(await title.boundingBox()).toEqual(loaded)
  })

  test('os links do topo fazem o mesmo fade de cor do botão Entrar', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 })
    await page.goto('/')
    const link = page.locator('header').getByRole('link', { name: 'Recursos' })
    await expect(link).toHaveCSS('transition-property', 'color, transform')
    await expect(link).toHaveCSS('transition-duration', '0.15s, 0.16s')
  })

  for (const { reducedMotion, offset } of [
    { reducedMotion: 'no-preference', offset: -4 },
    { reducedMotion: 'reduce', offset: 0 },
  ] as const) {
    test(`a resposta do FAQ entra com reveal (prefers-reduced-motion: ${reducedMotion})`, async ({
      page,
    }) => {
      await page.emulateMedia({ reducedMotion })
      await page.goto('/')
      await page.evaluate(() =>
        document.addEventListener(
          'animationstart',
          (event) => {
            const element = event.target as HTMLElement
            const [animation] = element.getAnimations()
            animation.pause()
            animation.currentTime = 0
            const style = getComputedStyle(element)
            Object.assign(window, {
              faqReveal: {
                duration: style.animationDuration,
                easing: style.animationTimingFunction,
                opacity: style.opacity,
                offset: new DOMMatrix(style.transform).f,
              },
            })
          },
          true,
        ),
      )

      await page.getByText('Preciso instalar algum aplicativo?').click()

      await expect
        .poll(() => page.evaluate(() => (window as unknown as { faqReveal?: unknown }).faqReveal))
        .toEqual({
          duration: '0.2s',
          easing: 'cubic-bezier(0.23, 1, 0.32, 1)',
          opacity: '0',
          offset,
        })
    })
  }
})
