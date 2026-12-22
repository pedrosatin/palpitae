import { test, expect } from '@playwright/test'

const corsHeaders = {
  'Access-Control-Allow-Origin': 'http://localhost:5173',
  'Access-Control-Allow-Credentials': 'true',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
}

test.beforeEach(async ({ page }) => {
  await page.route('**/auth/me', (route) =>
    route.fulfill({ status: 401, headers: corsHeaders, json: { message: 'Unauthorized' } }),
  )
})

test('primeiro Tab na landing mostra o skip link e Enter foca o conteúdo', async ({ page }) => {
  await page.goto('/')

  const skip = page.getByRole('link', { name: 'Ir para o conteúdo' })
  await expect(skip).toBeAttached()
  await expect(page.locator('main#conteudo')).toBeAttached()
  await expect.poll(async () => (await skip.boundingBox())?.y ?? 0).toBeLessThan(0)

  await page.keyboard.press('Tab')
  await expect(skip).toBeFocused()
  await expect.poll(async () => (await skip.boundingBox())?.y ?? -1).toBeGreaterThanOrEqual(0)

  await page.keyboard.press('Enter')
  const main = page.locator('main#conteudo')
  await expect(main).toBeFocused()
})
