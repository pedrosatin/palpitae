import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'
import { createServer, runnerImport } from 'vite'

const root = fileURLToPath(new URL('..', import.meta.url))
const port = Number(process.env.GUIDE_SHOTS_PORT || 5180)
const local = `http://localhost:${port}`
const site = 'https://palpitae.com.br'
const width = 360
const padding = 16

process.env.VITE_API_URL = `${site}/api`
process.env.VITE_TBBC_SITE_KEY = 'e2e'
process.env.VITE_GA_MEASUREMENT_ID = ''

const load = async (path) =>
  (await runnerImport(join(root, path), { root, configFile: false })).module
const { guides } = await load('build/guides.ts')
const { openSignedIn } = await load('tests/e2e/support/mockApi.ts')
const { demoData } = await load('tests/e2e/support/demoData.ts')

const figure = (name) => {
  const found = guides
    .flatMap((guide) => guide.sections)
    .map((section) => section.figure)
    .find((candidate) => candidate?.src.endsWith(`/${name}.png`))
  if (!found) throw new Error(`figura ${name} não está em build/guides.ts`)
  return found
}

const server = await createServer({ root, server: { port, strictPort: true, hmr: false } })
await server.listen()
let browser
try {
  browser = await chromium.launch()
  const context = await browser.newContext({
    viewport: { width, height: 1300 },
    deviceScaleFactor: 2,
    colorScheme: 'dark',
    reducedMotion: 'reduce',
    locale: 'pt-BR',
  })
  await context.route('**/*', async (route) => {
    const url = route.request().url()
    if (url.startsWith('data:')) return route.continue()
    if (!url.startsWith(`${site}/`)) return route.abort()
    const response = await route.fetch({ url: local + url.slice(site.length) })
    await route.fulfill({ response })
  })
  const page = await context.newPage()
  await openSignedIn(page, { baseUrl: site, latencyMs: 0 })
  await page.route('**/api/competitions', (route) =>
    route.fulfill({
      json: {
        competitions: [
          {
            ...demoData().competition,
            name: 'Brasileirão Série A',
            season: '2027',
            status: 'upcoming',
            preseason: true,
            has_penalty_phases: false,
          },
        ],
      },
    }),
  )

  const dialog = page.getByRole('dialog', { name: 'Criar grupo' })
  const hidePageBehind = () => page.addStyleTag({ content: '#root{visibility:hidden}' })

  async function capture(name) {
    const { src, webp, width: shotWidth, height } = figure(name)
    if (shotWidth !== width - 2 * padding) throw new Error(`${name}: largura ${shotWidth}`)
    await page.mouse.move(0, 0)
    await page.evaluate(async () => {
      document.activeElement?.blur()
      await document.fonts.ready
      await Promise.all(document.getAnimations().map((animation) => animation.finished))
    })
    const box = await dialog.boundingBox()
    if (Math.round(box.width) !== shotWidth || Math.abs(box.height - height) > 2)
      throw new Error(
        `${name}: o modal mede ${box.width}x${box.height} e build/guides.ts declara ${shotWidth}x${height}`,
      )
    await dialog.evaluate((element, value) => (element.style.height = `${value}px`), height)
    const shot = await dialog.screenshot({ animations: 'disabled' })
    await dialog.evaluate((element) => element.style.removeProperty('height'))
    const pngPath = join(root, 'public', src)
    execFileSync('magick', ['png:-', '-strip', '-colors', '256', `PNG8:${pngPath}`], {
      input: shot,
    })
    execFileSync('magick', [pngPath, '-define', 'webp:lossless=true', join(root, 'public', webp)])
    console.log(`${src} ${shot.readUInt32BE(16)}x${shot.readUInt32BE(20)}`)
  }

  await page.getByRole('button', { name: 'Criar grupo', exact: true }).first().click()
  await hidePageBehind()
  await dialog.getByLabel('Nome do grupo').fill('Resenha de Domingo')
  await dialog
    .getByLabel('Competição')
    .getByText('Brasileirão Série A 2027')
    .waitFor({ state: 'attached' })
  await dialog.getByRole('button', { name: /^Regras do grupo/ }).click()
  await dialog.getByText('Visibilidade dos palpites').waitFor()
  await capture('criar-grupo-pontuacao')

  await dialog.getByRole('button', { name: 'Criar grupo', exact: true }).click()
  await dialog.getByRole('heading', { name: 'Grupo criado!' }).waitFor()
  await capture('whatsapp-convite')
} finally {
  await browser?.close()
  await server.close()
}
