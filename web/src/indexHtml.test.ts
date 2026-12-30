import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import indexHtml from '../index.html?raw'
import { catalogFaqAnswer } from './pages/LandingPage/competitionCatalog'

const inlineScripts = [...indexHtml.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1])
const [themeScript, headScript, bodyScript] = inlineScripts

const KNOWN_SESSION_KEY = 'palpitae:sessao-conhecida'
const THEME_STORAGE_KEY = 'palpitae:tema'

function visit(path: string) {
  window.history.replaceState(null, '', path)
}

function runHead() {
  new Function(headScript)()
}

function runBody() {
  document.body.innerHTML = '<div id="root" data-prerender="landing"><main>landing</main></div>'
  new Function(bodyScript)()
  return document.getElementById('root')!
}

function currentUrl() {
  return window.location.pathname + window.location.search + window.location.hash
}

describe('index.html JSON-LD', () => {
  it('repete no FAQ o mesmo texto de campeonatos que a landing mostra', () => {
    const blocks = [
      ...indexHtml.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g),
    ].map((m) => JSON.parse(m[1]))
    const faq = blocks.find((b) => b['@type'] === 'FAQPage')
    const answer = faq.mainEntity.find(
      (q: { name: string }) => q.name === 'Quais campeonatos tem no Palpitae?',
    )
    expect(answer.acceptedAnswer.text).toBe(catalogFaqAnswer())
  })
})

describe('index.html root descartado', () => {
  it('tira a caixa do #root para as imagens lazy não serem baixadas', () => {
    expect(indexHtml).toMatch(/\.descartar-prerender #root \{\s*display: none;/)
  })
})

describe('index.html viewport', () => {
  it('cobre a tela do app instalado sem travar o zoom', () => {
    const content = indexHtml.match(/<meta name="viewport" content="([^"]+)"/)?.[1] ?? ''
    expect(content.split(/,\s*/)).toContain('viewport-fit=cover')
    expect(content).not.toMatch(/user-scalable|maximum-scale/)
  })
})

function mockMatchMedia(light: boolean) {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    configurable: true,
    value: (query: string) => ({
      matches: light && query.includes('prefers-color-scheme: light'),
      media: query,
      addEventListener() {},
      removeEventListener() {},
      addListener() {},
      removeListener() {},
      dispatchEvent() {
        return false
      },
    }),
  })
}

function runTheme() {
  new Function(themeScript)()
}

describe('index.html inline scripts', () => {
  beforeEach(() => {
    localStorage.clear()
    sessionStorage.clear()
    document.documentElement.classList.remove('descartar-prerender')
    document.documentElement.removeAttribute('data-theme')
    let meta = document.querySelector('meta[name="theme-color"]')
    if (!meta) {
      meta = document.createElement('meta')
      meta.setAttribute('name', 'theme-color')
      document.head.appendChild(meta)
    }
    meta.setAttribute('content', '#111412')
    mockMatchMedia(false)
  })

  afterEach(() => {
    visit('/')
    document.body.innerHTML = ''
    document.documentElement.removeAttribute('data-theme')
  })

  it('finds the theme, head and body inline scripts', () => {
    expect(inlineScripts).toHaveLength(3)
    expect(themeScript).toContain(THEME_STORAGE_KEY)
    expect(headScript).toContain('descartar-prerender')
    expect(bodyScript).toContain('data-prerender')
  })

  it('applies light from the system without data-theme', () => {
    mockMatchMedia(true)
    runTheme()
    expect(document.documentElement.hasAttribute('data-theme')).toBe(false)
    expect(document.querySelector('meta[name="theme-color"]')?.getAttribute('content')).toBe(
      '#0d0d0d',
    )
  })

  it('honors a saved light preference over a dark system', () => {
    mockMatchMedia(false)
    localStorage.setItem(THEME_STORAGE_KEY, 'light')
    runTheme()
    expect(document.documentElement.getAttribute('data-theme')).toBe('light')
    expect(document.querySelector('meta[name="theme-color"]')?.getAttribute('content')).toBe(
      '#0d0d0d',
    )
  })

  it('honors a saved dark preference over a light system', () => {
    mockMatchMedia(true)
    localStorage.setItem(THEME_STORAGE_KEY, 'dark')
    runTheme()
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark')
    expect(document.querySelector('meta[name="theme-color"]')?.getAttribute('content')).toBe(
      '#111412',
    )
  })

  it('keeps the pre-rendered landing at "/" for a new visitor', () => {
    visit('/')
    runHead()
    const root = runBody()

    expect(root.dataset.prerender).toBe('landing')
    expect(root.textContent).toBe('landing')
  })

  it('mantém o visitante novo em /convite/CODE e descarta a landing', () => {
    visit('/convite/abcd-ef23')
    runHead()

    expect(currentUrl()).toBe('/convite/abcd-ef23')
    const root = runBody()
    expect(root.dataset.prerender).toBeUndefined()
    expect(root.textContent).toBe('')
  })

  it('não pinta a landing na volta do Google com convite aceito', () => {
    sessionStorage.setItem('palpitae:convite-aceito', 'ABCD-EF23')
    visit('/?convite=ABCD-EF23')
    runHead()

    expect(runBody().textContent).toBe('')
  })

  it('ignora marca antiga de convite na home sem o parâmetro convite', () => {
    sessionStorage.setItem('palpitae:convite-aceito', 'ABCD-EF23')
    visit('/')
    runHead()

    expect(runBody().textContent).toBe('landing')
  })

  it('keeps other query params and the hash, and drops a stale convite param', () => {
    localStorage.setItem(KNOWN_SESSION_KEY, '1')
    visit('/convite/ABCD-EF23/?utm_source=whatsapp&convite=OLD1-OLD2#topo')
    runHead()

    expect(currentUrl()).toBe('/?convite=ABCD-EF23&utm_source=whatsapp#topo')
  })

  it('discards the landing on an invite link when the device had a session', () => {
    localStorage.setItem(KNOWN_SESSION_KEY, '1')
    visit('/convite/ABCD-EF23')
    runHead()

    expect(currentUrl()).toBe('/?convite=ABCD-EF23')
    const root = runBody()
    expect(root.dataset.prerender).toBeUndefined()
    expect(root.textContent).toBe('')
  })

  it.each(['/convite/', '/convite/abc%3Cx', '/convite/ABCD-EF23/extra'])(
    'leaves %s alone and discards the landing',
    (path) => {
      localStorage.setItem(KNOWN_SESSION_KEY, '1')
      visit(path)
      const before = currentUrl()
      runHead()

      expect(currentUrl()).toBe(before)
      expect(runBody().dataset.prerender).toBeUndefined()
    },
  )

  it('discards the landing on private routes', () => {
    visit('/grupos/123')
    runHead()

    expect(currentUrl()).toBe('/grupos/123')
    expect(runBody().textContent).toBe('')
  })
})
