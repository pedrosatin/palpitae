import { expect, test, type Page } from '@playwright/test'
import { DEMO, mockApi } from './support/mockApi.ts'

async function hold(page: Page, pattern: RegExp) {
  let release!: () => void
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  const requested = page.waitForRequest(pattern)
  await page.route(pattern, async (route) => {
    await gate
    await route.fallback()
  })
  return { requested, release }
}

for (const width of [390, 1280]) {
  test.describe(`prévia a ${width}px`, () => {
    test.use({ viewport: { width, height: 844 } })
    for (const group of [false, true]) {
      for (const sessionFirst of [false, true]) {
        test(`${group ? 'grupo' : 'painel'} com ${sessionFirst ? 'sessão' : 'código'} primeiro`, async ({
          page,
        }) => {
          await mockApi(page)
          await page.addInitScript(() => localStorage.setItem('palpitae:sessao-conhecida', '1'))
          const session = await hold(page, /\/api\/auth\/me(?:\?|$)/)
          const skeleton = await hold(
            page,
            group
              ? /\/components\/GroupRouteSkeleton\.tsx/
              : /\/components\/DashboardRouteSkeleton\.tsx/,
          )
          const code = await hold(
            page,
            group ? /\/pages\/GroupDetailPage\/index\.ts/ : /\/pages\/DashboardPage\/index\.ts/,
          )
          await page.goto(group ? `/grupos/${DEMO.ownerGroupId}` : '/', {
            waitUntil: 'domcontentloaded',
          })
          await Promise.all([session.requested, skeleton.requested, code.requested])
          const codeUrl = (await code.requested).url()
          const logo = page.locator('header img').first()
          await expect(logo).toBeVisible()
          const before = await logo.boundingBox()
          await expect(page.getByRole('status')).toHaveCount(0)
          if (sessionFirst) {
            const response = page.waitForResponse(/\/api\/auth\/me/)
            session.release()
            await response
            await expect(logo).toBeVisible()
          } else {
            const response = page.waitForResponse((r) => r.url() === codeUrl)
            code.release()
            await response
          }
          skeleton.release()
          await expect(
            page.getByText(group ? 'Carregando grupo...' : 'Carregando...', { exact: true }),
          ).toBeAttached()
          await expect(page.getByRole('status')).toHaveCount(1)
          const after = await logo.boundingBox()
          console.log('barra', before, after)
          for (const key of ['x', 'y', 'width', 'height'] as const)
            expect(Math.abs(before![key] - after![key])).toBeLessThanOrEqual(2)
          session.release()
          code.release()
          await expect(
            page.getByRole('heading', { name: group ? 'Resenha da Rodada' : 'Seus grupos' }),
          ).toBeVisible()
        })
      }
    }
  })
}
