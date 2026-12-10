import { expect, test, type Page } from '@playwright/test'
import { mockApi } from './support/mockApi.ts'

const USER = { id: 'user-1', email: 'test@example.com', nickname: 'Ana' }

const REGISTER_OPTIONS = {
  challenge: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
  rp: { name: 'Palpitaê', id: 'localhost' },
  user: {
    id: 'AQIDBA',
    name: USER.email,
    displayName: USER.nickname,
  },
  pubKeyCredParams: [
    { type: 'public-key', alg: -7 },
    { type: 'public-key', alg: -257 },
  ],
  authenticatorSelection: {
    authenticatorAttachment: 'platform',
    residentKey: 'preferred',
    requireResidentKey: false,
    userVerification: 'preferred',
  },
  timeout: 60000,
  attestation: 'none',
  excludeCredentials: [],
}

const LOGIN_OPTIONS = {
  challenge: 'BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB',
  timeout: 60000,
  rpId: 'localhost',
  allowCredentials: [] as [],
  userVerification: 'preferred',
}

async function enableVirtualAuthenticator(page: Page) {
  const client = await page.context().newCDPSession(page)
  await client.send('WebAuthn.enable')
  await client.send('WebAuthn.addVirtualAuthenticator', {
    options: {
      protocol: 'ctap2',
      transport: 'internal',
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  })
}

async function logout(page: Page) {
  await page.getByRole('button', { name: `Menu de ${USER.nickname}` }).click()
  await page.getByRole('menuitem', { name: 'Sair', exact: true }).click()
}

test('cria passkey em Configurações, sai e entra pelo botão em /entrar', async ({ page }) => {
  await mockApi(page, { latencyMs: 0 })
  await enableVirtualAuthenticator(page)

  let signedIn = true
  const passkeys: Array<{
    id: string
    deviceType: string
    backedUp: boolean
    transports: string[]
    createdAt: string
    lastUsedAt: string | null
  }> = []

  await page.route('**/api/auth/me', (route) =>
    route.fulfill({
      json: signedIn ? { user: USER } : { authenticated: false },
    }),
  )
  await page.route('**/api/auth/logout', (route) => {
    signedIn = false
    return route.fulfill({ json: { ok: true } })
  })
  await page.route('**/api/auth/passkeys', async (route) => {
    if (route.request().method() === 'GET') {
      return route.fulfill({ json: { passkeys } })
    }
    return route.fallback()
  })
  await page.route('**/api/auth/passkeys/register/options', (route) =>
    route.fulfill({ json: REGISTER_OPTIONS }),
  )
  await page.route('**/api/auth/passkeys/register/verify', async (route) => {
    const body = route.request().postDataJSON() as { id: string }
    passkeys.push({
      id: body.id,
      deviceType: 'singleDevice',
      backedUp: false,
      transports: ['internal'],
      createdAt: '2026-12-10T12:00:00.000Z',
      lastUsedAt: null,
    })
    return route.fulfill({ json: { ok: true } })
  })
  await page.route('**/api/auth/passkeys/login/options', (route) =>
    route.fulfill({ json: LOGIN_OPTIONS }),
  )
  await page.route('**/api/auth/passkeys/login/verify', (route) => {
    signedIn = true
    return route.fulfill({ json: { ok: true } })
  })
  await page.route('**/api/notifications/preferences**', (route) => {
    if (route.request().method() === 'GET') {
      return route.fulfill({ json: { round_reminders: false } })
    }
    return route.fallback()
  })

  await page.goto('/configuracoes')
  await expect(page.getByRole('heading', { name: 'Passkeys' })).toBeVisible()
  await page.getByRole('button', { name: 'Criar passkey' }).click()
  await expect(page.getByText('Passkey deste aparelho')).toBeVisible()
  expect(passkeys).toHaveLength(1)

  await logout(page)
  await expect(page.getByRole('heading', { name: 'Bem-vindo ao Palpitae' })).toBeVisible()

  const documentPaths: string[] = []
  page.on('request', (request) => {
    if (request.isNavigationRequest()) documentPaths.push(new URL(request.url()).pathname)
  })

  await page.goto('/entrar')
  const passkeyButton = page.getByRole('button', { name: 'Entrar com passkey' })
  await expect(passkeyButton).toBeVisible()
  await expect(passkeyButton).toBeEnabled()

  await passkeyButton.click()
  await expect(page).toHaveURL((url) => url.pathname === '/')
  await expect(
    page.getByText(/Seus grupos|Nenhum grupo ainda|Falta|Faltam|Tudo palpitado/i).first(),
  ).toBeVisible({ timeout: 15000 })
  expect(signedIn).toBe(true)
  expect(documentPaths).toEqual(['/entrar'])
})
