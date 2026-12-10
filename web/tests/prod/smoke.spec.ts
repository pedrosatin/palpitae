import { test, expect, type Page } from '@playwright/test'

const API_URL = process.env.PROD_API_URL ?? 'https://api.palpitae.com.br'

type Problems = { console: string[]; responses: string[]; csp: string[] }

function watch(page: Page, origin: string): Problems {
  const problems: Problems = { console: [], responses: [], csp: [] }
  const apiOrigin = new URL(API_URL).origin
  page.on('console', (msg) => {
    if (msg.type() !== 'error') return
    if (msg.text().startsWith('Failed to load resource')) return
    problems.console.push(msg.text())
  })
  page.on('pageerror', (error) => problems.console.push(error.message))
  page.on('response', (response) => {
    const url = new URL(response.url())
    if (url.origin !== origin && url.origin !== apiOrigin) return
    if (response.status() < 400) return
    if (url.origin === apiOrigin && url.pathname === '/auth/me' && response.status() === 401) return
    problems.responses.push(`${response.status()} ${response.url()}`)
  })
  return problems
}

async function cspViolations(page: Page): Promise<string[]> {
  return page.evaluate(() => (window as unknown as { __csp: string[] }).__csp)
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    const log: string[] = []
    ;(window as unknown as { __csp: string[] }).__csp = log
    document.addEventListener('securitypolicyviolation', (event) => {
      log.push(`${event.violatedDirective} ${event.blockedURI}`)
    })
  })
})

test('a página inicial carrega sem erro, sem violação de CSP e com os cabeçalhos de segurança', async ({
  page,
  baseURL,
}) => {
  const problems = watch(page, new URL(baseURL!).origin)

  const response = await page.goto('/')
  expect(response?.status()).toBe(200)
  const csp = response?.headers()['content-security-policy'] ?? ''
  expect(csp).toContain("default-src 'self'")
  expect(response?.headers()['permissions-policy']).toBeTruthy()

  await expect(page.getByRole('button', { name: 'Entrar com Google' }).first()).toBeVisible()
  await page.waitForLoadState('networkidle')

  expect(problems.console).toEqual([])
  expect(problems.responses).toEqual([])
  expect(await cspViolations(page)).toEqual([])
})

test('a tela de entrar mostra o login com Google', async ({ page }) => {
  await page.goto('/entrar')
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

test('a página inicial não rola para o lado', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'celular', 'medida só no celular')
  await page.goto('/')
  await expect(page.getByRole('button', { name: 'Entrar com Google' }).first()).toBeVisible()
  const { scrollWidth, innerWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }))
  expect(scrollWidth).toBeLessThanOrEqual(innerWidth)
})
