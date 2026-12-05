import { test, expect, type Locator, type Page } from '@playwright/test'

const STATIC_PATHS = ['/guias/', '/guias/bolao-de-empresa/', '/privacidade']
const STYLE_PROPS = ['backgroundColor', 'fontSize', 'fontWeight', 'borderTopLeftRadius'] as const

function buttonStyle(link: Locator) {
  return link.evaluate(
    (el, props) => {
      const style = getComputedStyle(el)
      return Object.fromEntries(props.map((p) => [p, style[p]]))
    },
    STYLE_PROPS as unknown as string[],
  )
}

async function spaEntrarStyle(page: Page) {
  await page.route('**/auth/me', (route) =>
    route.fulfill({ status: 401, json: { message: 'Unauthorized' } }),
  )
  await page.goto('/')
  const link = page.locator('header').getByRole('link', { name: 'Entrar', exact: true })
  await expect(link).toBeVisible()
  await expect(link).toHaveCSS('color', 'rgb(10, 18, 8)')
  return buttonStyle(link)
}

test.describe('Cabeçalho das páginas estáticas a 390 px', () => {
  test.use({ viewport: { width: 390, height: 844 } })

  for (const path of STATIC_PATHS) {
    test(`${path}: botão “Entrar” com a mesma tipografia da SPA, alvo de 44 px e foco visível`, async ({
      page,
    }) => {
      const spa = await spaEntrarStyle(page)

      await page.goto(path)
      const header = page.locator('header.site')
      const cta = header.getByRole('link', { name: 'Entrar', exact: true })
      await expect(cta).toBeVisible()
      expect(await buttonStyle(cta)).toEqual(spa)
      await expect(cta).toHaveCSS('color', 'rgb(10, 18, 8)')

      const box = (await cta.boundingBox())!
      expect(box.height).toBeGreaterThanOrEqual(44)
      expect(box.x + box.width).toBeLessThanOrEqual(390)

      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      )
      expect(overflow).toBe(0)

      await expect(page.locator('main')).toHaveCount(1)
      const crumbs = page.getByRole('navigation', { name: 'Trilha de navegação' })
      await expect(crumbs.locator('[aria-current="page"]')).toHaveCount(1)

      await cta.focus()
      await page.keyboard.press('Shift+Tab')
      await page.keyboard.press('Tab')
      await expect(cta).toBeFocused()
      const outline = await cta.evaluate((el) => {
        const s = getComputedStyle(el)
        return { style: s.outlineStyle, width: s.outlineWidth, color: s.outlineColor }
      })
      expect(outline).toEqual({ style: 'solid', width: '2px', color: 'rgb(73, 242, 27)' })
    })
  }
})
