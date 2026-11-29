import { test, expect, type Page } from '@playwright/test'

const PATHS = ['/', '/guias/', '/guias/bolao-de-empresa/', '/privacidade']
const CONTACT = 'privacidade@palpitae.com.br'

async function openFooter(page: Page, path: string) {
  await page.route('**/auth/me', (route) =>
    route.fulfill({ status: 401, json: { message: 'Unauthorized' } }),
  )
  await page.goto(path)
  const footer = page.locator('footer').last()
  await footer.scrollIntoViewIfNeeded()
  await expect(footer).toBeVisible()
  return footer
}

test.describe('Rodapé com responsável e contato a 390 px', () => {
  test.use({ viewport: { width: 390, height: 844 } })

  for (const path of PATHS) {
    test(`${path}: nome, site, contato, sem overflow e foco visível`, async ({ page }) => {
      const footer = await openFooter(page, path)

      const author = footer.getByRole('link', { name: 'Feito por Pedro Satin', exact: true })
      await expect(author).toHaveAttribute('href', 'https://pedrosatin.com')
      await expect(author).toHaveAttribute('target', '_blank')
      await expect(author).toHaveAttribute('rel', 'noreferrer')

      const contact = footer.getByRole('link', { name: CONTACT, exact: true })
      await expect(contact).toHaveAttribute('href', `mailto:${CONTACT}`)
      await expect(footer).toContainText(`Contato: ${CONTACT}`)
      expect(await contact.evaluate((el) => getComputedStyle(el).userSelect)).not.toBe('none')

      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      )
      expect(overflow).toBe(0)

      for (const link of await footer.getByRole('link').all()) {
        const box = (await link.boundingBox())!
        expect(box.x).toBeGreaterThanOrEqual(0)
        expect(box.x + box.width).toBeLessThanOrEqual(390)

        await link.focus()
        await page.keyboard.press('Shift+Tab')
        await page.keyboard.press('Tab')
        await expect(link).toBeFocused()
        const outline = await link.evaluate((el) => {
          const s = getComputedStyle(el)
          return { style: s.outlineStyle, width: s.outlineWidth }
        })
        expect(outline).toEqual({ style: 'solid', width: '2px' })
      }
    })
  }
})
