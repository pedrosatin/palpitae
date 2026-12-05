import { test, expect, type Locator } from '@playwright/test'

type Look = {
  width: number
  height: number
  borderWidth: string
  background: string
  color: string
  fontWeight: string
  textContrast: number
}

async function look(button: Locator, banner: Locator): Promise<Look> {
  const bannerBg = await banner.evaluate((el) => getComputedStyle(el).backgroundColor)
  return button.evaluate((el, bg) => {
    const luminance = (rgb: string) => {
      const [r, g, b] = rgb.match(/\d+(\.\d+)?/g)!.slice(0, 3).map(Number)
      const channel = (v: number) => {
        const c = v / 255
        return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
      }
      return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b)
    }
    const contrast = (a: string, b: string) => {
      const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
      return (hi + 0.05) / (lo + 0.05)
    }
    const style = getComputedStyle(el)
    const box = el.getBoundingClientRect()
    return {
      width: Math.round(box.width),
      height: Math.round(box.height),
      borderWidth: style.borderTopWidth,
      background: style.backgroundColor,
      color: style.color,
      fontWeight: style.fontWeight,
      textContrast: contrast(style.color, bg),
    }
  }, bannerBg)
}

for (const width of [390, 1440]) {
  for (const path of ['/', '/guias/bolao-do-brasileirao/']) {
    test(`Recusar e Aceitar com o mesmo peso em ${path} com ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 844 })
      await page.route('https://www.googletagmanager.com/**', (r) => r.fulfill({ body: '' }))
      await page.route('**/api/**', (r) => r.fulfill({ json: {} }))
      await page.goto(path)
      const banner = page.getByRole('dialog', { name: 'Aviso de cookies' })
      await expect(banner).toBeVisible()
      if (width === 390) {
        expect((await banner.boundingBox())!.height).toBeLessThanOrEqual(96)
      }
      const reject = banner.getByRole('button', { name: 'Recusar' })
      const accept = banner.getByRole('button', { name: 'Aceitar' })

      const rejectLook = await look(reject, banner)
      const acceptLook = await look(accept, banner)
      expect(rejectLook).toEqual(acceptLook)
      expect(rejectLook.height).toBeGreaterThanOrEqual(44)
      expect(rejectLook.width).toBeGreaterThanOrEqual(44)
      expect(rejectLook.borderWidth).toBe('0px')
      expect(rejectLook.background).not.toBe(
        await banner.evaluate((el) => getComputedStyle(el).backgroundColor),
      )
      await expect(banner).toHaveCSS('padding', width === 390 ? '8px 16px' : '12px 16px')
      expect(rejectLook.textContrast).toBeGreaterThanOrEqual(7)

      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
        ),
      ).toBe(true)

      await reject.focus()
      await page.keyboard.press('Tab')
      await expect(accept).toBeFocused()
      expect(await accept.evaluate((el) => getComputedStyle(el).outlineStyle)).not.toBe('none')
      await page.keyboard.press('Shift+Tab')
      await expect(reject).toBeFocused()
      expect(await reject.evaluate((el) => getComputedStyle(el).outlineStyle)).not.toBe('none')

      await page.keyboard.press('Enter')
      await expect(banner).toBeHidden()
      expect(await page.evaluate(() => localStorage.getItem('palpitae:analytics-consent'))).toMatch(
        /^denied:\d+$/,
      )
    })
  }
}
