import { expect, test } from '@playwright/test'
import { DEMO, openSignedIn } from './support/mockApi.ts'

test('segue o sistema no primeiro acesso e aplica a paleta clara pelo atributo', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.emulateMedia({ colorScheme: 'dark' })
  await openSignedIn(page, { path: `/grupos/${DEMO.ownerGroupId}` })

  const root = page.locator('html')
  const body = page.locator('body')
  const tab = page.getByRole('link', { name: 'Palpitar' })
  const score = page.locator('input[inputmode="numeric"]').first()

  await expect(root).toHaveCSS('color-scheme', 'dark')
  await expect(body).toHaveCSS('background-color', 'rgb(17, 20, 18)')
  await expect(tab).toHaveCSS('box-shadow', 'rgb(73, 242, 27) 0px -3px 0px 0px inset')

  await page.emulateMedia({ colorScheme: 'light' })
  await page.reload()
  await expect(tab).toBeVisible()
  await expect(root).toHaveCSS('color-scheme', 'light')
  await expect(body).toHaveCSS('background-color', 'rgb(246, 247, 244)')
  await expect(tab).toHaveCSS('box-shadow', 'rgb(17, 22, 18) 0px -3px 0px 0px inset')
  await expect(score).toHaveCSS('border-bottom-color', 'rgb(112, 123, 115)')

  await root.evaluate((element) => element.setAttribute('data-theme', 'dark'))
  await expect(root).toHaveCSS('color-scheme', 'dark')
  await expect(body).toHaveCSS('background-color', 'rgb(17, 20, 18)')
})
