import { expect, test } from '@playwright/test'
import { demoData } from './support/demoData.ts'
import { DEMO, mockApi } from './support/mockApi.ts'

const { inviteGroup } = demoData()

for (const { title, path, destination, origem, context } of [
  {
    title: 'página de login',
    path: '/entrar?from=guia_planilha-de-bolao',
    destination: '/?from=guia_planilha-de-bolao',
    origem: 'guia_planilha-de-bolao',
    context: 'signin',
  },
  {
    title: 'convite',
    path: `/?convite=${DEMO.inviteCode}`,
    destination: `/grupos/${inviteGroup.id}`,
    origem: 'convite',
    context: 'use',
  },
]) {
  test(`One Tap no Chrome entra sem recarregar pela tela de ${title}`, async ({ page }) => {
    await mockApi(page, { latencyMs: 0 })
    let signedIn = false
    await page.route('**/api/auth/me', (route) =>
      signedIn ? route.fallback() : route.fulfill({ json: { authenticated: false } }),
    )
    await page.route('**/api/auth/google/one-tap', (route) => {
      if (route.request().method() === 'GET') {
        return route.fulfill({ json: { clientId: 'mock-gis', nonce: 'mock-nonce' } })
      }
      signedIn = true
      return route.fulfill({ json: { ok: true } })
    })
    await page.route(`**/api/public/invites/${DEMO.inviteCode}`, (route) =>
      route.fulfill({ json: { invite: { group_name: inviteGroup.name, member_count: 4 } } }),
    )
    await page.route('https://accounts.google.com/gsi/client', (route) =>
      route.fulfill({
        contentType: 'application/javascript',
        body: `
          window.google = { accounts: { id: {
            initialize(options) { window.oneTapOptions = options; },
            prompt() { window.oneTapOptions.callback({ credential: 'mock-credential' }); },
            cancel() {},
          } } };
        `,
      }),
    )

    const documentPaths: string[] = []
    page.on('request', (request) => {
      if (request.isNavigationRequest()) documentPaths.push(new URL(request.url()).pathname)
    })
    const submitted = page.waitForRequest(
      (request) => request.method() === 'POST' && request.url().endsWith('/auth/google/one-tap'),
    )

    await page.goto(path)
    expect((await submitted).postDataJSON()).toEqual({ credential: 'mock-credential', origem })
    await expect(page).toHaveURL((url) => url.pathname + url.search === destination)
    expect(await page.evaluate(() => Reflect.get(window, 'oneTapOptions')?.context)).toBe(context)
    expect(documentPaths).toEqual([new URL(path, 'http://localhost').pathname])
  })
}
