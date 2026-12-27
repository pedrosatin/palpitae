import { test, expect, type Page } from '@playwright/test'

const API_URL = process.env.PROD_API_URL ?? 'https://api.palpitae.com.br'
const EXPECTED_VERSION = process.env.EXPECTED_VERSION

const ANALYTICS_HOSTS = [
  'googletagmanager.com',
  'google-analytics.com',
  'analytics.google.com',
  'cloudflareinsights.com',
]

type Problems = { console: string[]; responses: string[] }

function watch(page: Page, origin: string): Problems {
  const problems: Problems = { console: [], responses: [] }
  const apiOrigin = new URL(API_URL).origin
  page.on('console', (msg) => {
    if (msg.type() !== 'error') return
    if (msg.text().startsWith('Failed to load resource')) return
    problems.console.push(msg.text())
  })
  page.on('pageerror', (error) => problems.console.push(error.message))
  page.on('requestfailed', (request) => {
    const url = new URL(request.url())
    if (url.origin !== origin && url.origin !== apiOrigin) return
    if (url.pathname.startsWith('/cdn-cgi/rum')) return
    problems.responses.push(`${request.failure()?.errorText ?? 'falha'} ${request.url()}`)
  })
  page.on('response', (response) => {
    const url = new URL(response.url())
    if (url.origin !== origin && url.origin !== apiOrigin) return
    if (response.status() < 400) return
    problems.responses.push(`${response.status()} ${response.url()}`)
  })
  return problems
}

async function cspViolations(page: Page): Promise<string[]> {
  return page.evaluate(() => (window as unknown as { __csp: string[] }).__csp)
}

test.beforeEach(async ({ context }) => {
  await context.route('**/*', (route) => {
    const request = route.request()
    const { hostname, pathname } = new URL(request.url())
    const analytics =
      ANALYTICS_HOSTS.some((host) => hostname === host || hostname.endsWith(`.${host}`)) ||
      pathname.startsWith('/cdn-cgi/rum')
    if (analytics || !['GET', 'HEAD'].includes(request.method())) return route.abort()
    return route.continue()
  })
  await context.addInitScript(() => {
    const log: string[] = []
    ;(window as unknown as { __csp: string[] }).__csp = log
    document.addEventListener('securitypolicyviolation', (event) => {
      log.push(`${event.violatedDirective} ${event.blockedURI}`)
    })
  })
})

test('a página inicial inicia o app sem erro, sem violação de CSP e com os cabeçalhos de segurança', async ({
  page,
  baseURL,
}) => {
  const problems = watch(page, new URL(baseURL!).origin)
  const sessionRequests: string[] = []
  page.on('request', (request) => {
    if (new URL(request.url()).pathname === '/api/auth/me') sessionRequests.push(request.url())
  })

  const response = await page.goto('/')
  expect(response?.status()).toBe(200)
  const csp = response?.headers()['content-security-policy'] ?? ''
  expect(csp).toContain("default-src 'self'")
  expect(response?.headers()['permissions-policy']).toBeTruthy()
  if (EXPECTED_VERSION) {
    await expect(page.locator('meta[name="palpitae-version"]')).toHaveAttribute('content', EXPECTED_VERSION)
  }

  await expect(page.getByRole('dialog', { name: 'Aviso de cookies' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Entrar com Google' }).first()).toBeVisible()

  expect(sessionRequests).toEqual([])
  expect(problems.console).toEqual([])
  expect(problems.responses).toEqual([])
  expect(await cspViolations(page)).toEqual([])
})

test('marcador sem sessão mantém o login com Google disponível', async ({ page, baseURL }) => {
  await page.context().addCookies([{ name: 'has_session', value: '1', url: baseURL! }])
  const session = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/auth/me')
  await page.goto('/entrar')
  const me = await session
  expect(me.status()).toBe(200)
  expect(await me.json()).toEqual({ authenticated: false })
  await expect(page.getByRole('heading', { name: 'Bem-vindo ao Palpitae' })).toBeVisible()
  await expect(page.getByRole('button', { name: /Entrar com Google/i })).toBeVisible()
})

test('uma rota desconhecida mostra a página 404 do site', async ({ page }) => {
  const response = await page.goto('/rota-inexistente-do-smoke')
  expect(response?.status()).toBe(404)
  await expect(page.getByRole('heading', { level: 1, name: 'Página não encontrada' })).toBeVisible()
})

for (const path of ['/guias/', '/guias/bolao-do-brasileirao/', '/privacidade']) {
  test(`${path} responde com conteúdo`, async ({ page, baseURL }) => {
    const problems = watch(page, new URL(baseURL!).origin)
    const response = await page.goto(path)
    expect(response?.status()).toBe(200)
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    expect(problems.responses).toEqual([])
    expect(await cspViolations(page)).toEqual([])
  })
}

test('o sitemap é publicado', async ({ request }) => {
  const response = await request.get('/sitemap.xml')
  expect(response.status()).toBe(200)
  expect(await response.text()).toContain('<urlset')
})

test('a API responde no health', async ({ request }) => {
  const response = await request.get(`${API_URL}/health`)
  expect(response.status()).toBe(200)
  expect(await response.json()).toEqual({ status: 'ok' })
})

test('a página inicial não rola para o lado com o aviso de cookies aberto', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'celular', 'medida só no celular')
  await page.goto('/')
  await expect(page.getByRole('dialog', { name: 'Aviso de cookies' })).toBeVisible()
  const { scrollWidth, innerWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }))
  expect(scrollWidth).toBeLessThanOrEqual(innerWidth)
})
