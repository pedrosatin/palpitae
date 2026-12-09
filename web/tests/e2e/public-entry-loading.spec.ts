import { expect, test, type Page } from '@playwright/test'

const PUBLIC_ID = '0123456789abcdef0123456789abcdef'
const INVITE_CODE = 'ABCD-EF23'
const GROUP_NAME = 'Bolão da Firma'

async function gatePublicApis(page: Page) {
  let release!: () => void
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route('**/api/**', async (route) => {
    const { pathname } = new URL(route.request().url())
    if (pathname.endsWith('/auth/me')) {
      await route.fulfill({ status: 401, json: {} })
      return
    }
    await gate
    if (pathname.includes('/public/invites/')) {
      await route.fulfill({
        json: {
          invite: {
            group_name: GROUP_NAME,
            competition_name: 'Brasileirão Série A 2026',
            member_count: 12,
            admin_name: 'Marina',
            points_exact: 3,
            points_winner: 1,
          },
        },
      })
      return
    }
    if (pathname.includes('/public/groups/')) {
      await route.fulfill({
        json: {
          group: {
            group_name: GROUP_NAME,
            competition_name: 'Brasileirão Série A 2026',
            member_count: 12,
            join_requests_enabled: true,
          },
        },
      })
      return
    }
    await route.fulfill({ status: 404, json: {} })
  })
  return () => release()
}

async function yOf(page: Page, selector: string) {
  const box = await page.locator(selector).first().boundingBox()
  expect(box).not.toBeNull()
  return Math.round(box!.y)
}

for (const width of [360, 1440] as const) {
  test.describe(`fichas públicas a ${width} px`, { tag: '@smoke' }, () => {
    test.use({ viewport: { width, height: 800 }, isMobile: width < 800, hasTouch: width < 800 })

    test('link público: CTA e retorno ficam no mesmo y após a prévia', async ({ page }) => {
      const release = await gatePublicApis(page)
      await page.goto(`/grupo/${PUBLIC_ID}`)
      await expect(page.getByRole('status', { name: 'Carregando grupo' })).toBeVisible()
      const ctaBefore = await yOf(page, 'button:has-text("Google")')
      const linkBefore = await yOf(page, 'a:has-text("Conhecer o Palpitae")')

      release()
      await expect(page.getByRole('heading', { name: GROUP_NAME })).toBeVisible()
      expect(await yOf(page, 'button:has-text("Google")')).toBe(ctaBefore)
      expect(await yOf(page, 'a:has-text("Conhecer o Palpitae")')).toBe(linkBefore)
    })

    test('convite: região de ação e retorno ficam no mesmo y após a prévia', async ({ page }) => {
      const release = await gatePublicApis(page)
      await page.goto(`/convite/${INVITE_CODE}`)
      await expect(page.getByRole('status', { name: 'Carregando grupo' })).toBeVisible()
      const ctaBefore = await yOf(page, 'button:has-text("Google")')
      const linkBefore = await yOf(page, 'a:has-text("Conhecer o Palpitae")')

      release()
      await expect(page.getByRole('heading', { name: GROUP_NAME })).toBeVisible()
      expect(await yOf(page, 'button:has-text("Google")')).toBe(ctaBefore)
      expect(await yOf(page, 'a:has-text("Conhecer o Palpitae")')).toBe(linkBefore)
      await expect(page.getByText('Depois do login, você já entra no grupo.')).toBeVisible()
    })
  })
}

test.describe('erro das fichas públicas', () => {
  test.use({ viewport: { width: 360, height: 800 }, isMobile: true, hasTouch: true })

  test('ID inválido no link público continua com a mensagem de hoje', async ({ page }) => {
    await page.route('**/api/**', async (route) => {
      const { pathname } = new URL(route.request().url())
      if (pathname.endsWith('/auth/me')) {
        await route.fulfill({ status: 401, json: {} })
        return
      }
      await route.fulfill({ status: 404, json: {} })
    })

    await page.goto('/grupo/zzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzz')
    await expect(page.getByRole('heading', { name: 'Este link não vale mais' })).toBeVisible()
    await expect(page.getByRole('link', { name: 'Conhecer o Palpitae' })).toBeVisible()
    await expect(page.getByRole('status', { name: 'Carregando grupo' })).toHaveCount(0)
  })

  test('grupo público inexistente (404) mostra a mesma saída', async ({ page }) => {
    await page.route('**/api/**', async (route) => {
      const { pathname } = new URL(route.request().url())
      if (pathname.endsWith('/auth/me')) {
        await route.fulfill({ status: 401, json: {} })
        return
      }
      if (pathname.includes('/public/groups/')) {
        await route.fulfill({ status: 404, json: { error: 'not found' } })
        return
      }
      await route.fulfill({ status: 404, json: {} })
    })

    await page.goto(`/grupo/${PUBLIC_ID}`)
    await expect(page.getByRole('heading', { name: 'Este link não vale mais' })).toBeVisible()
    await expect(page.getByRole('link', { name: 'Conhecer o Palpitae' })).toBeVisible()
    await expect(page.getByRole('status', { name: 'Carregando grupo' })).toHaveCount(0)
  })
})
