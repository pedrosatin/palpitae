import { expect, test } from '@playwright/test'
import { DEMO, openSignedIn } from './support/mockApi.ts'

for (const width of [320, 390, 900, 1280]) {
  test.describe(`carga do cabeçalho a ${width} px`, () => {
    test.use({ viewport: { width, height: 844 }, isMobile: width < 900, hasTouch: width < 900 })

    test('mantém a posição vertical do conteúdo enquanto o grupo carrega', async ({
      page,
      baseURL,
    }) => {
      await openSignedIn(page, { baseUrl: baseURL })
      await page.route(`**/api/groups/${DEMO.ownerGroupId}`, async (route) => {
        await new Promise((resolve) => setTimeout(resolve, 1200))
        await route.fallback()
      })

      const main = page.getByRole('main')
      await page.goto(`/grupos/${DEMO.ownerGroupId}?tab=group-picks`)
      const measured = await page.waitForFunction(() => {
        const loadingMain = document.querySelector('main')
        if (!loadingMain?.textContent?.includes('Carregando grupo...')) return null
        return { y: loadingMain.getBoundingClientRect().y }
      })
      const loadingY = (await measured.jsonValue())?.y

      await expect(page.getByRole('navigation', { name: 'Abas do grupo' })).toBeVisible()
      const loadedY = (await main.boundingBox())?.y
      expect(loadingY).toBe(loadedY)
      expect(loadedY).toBe(width < 900 ? 104 : 60)
    })
  })
}

test.describe('grupo inexistente a 390 px', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })

  test('mostra o cabeçalho geral sem o esqueleto do grupo', async ({ page, baseURL }) => {
    await openSignedIn(page, { baseUrl: baseURL })
    await page.route(`**/api/groups/${DEMO.ownerGroupId}`, (route) =>
      route.fulfill({ status: 404, json: { error: 'Grupo não encontrado' } }),
    )

    await page.goto(`/grupos/${DEMO.ownerGroupId}`)
    await expect(page.getByText('Grupo não encontrado')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Entrar com código' })).toBeVisible()
    await expect(page.locator('header[aria-busy="true"]')).toHaveCount(0)
    await expect(page.getByRole('navigation', { name: 'Abas do grupo' })).toHaveCount(0)
  })
})
